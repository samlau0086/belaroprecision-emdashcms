import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import yaml from 'js-yaml';

const read = name => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const compose = yaml.load(read('compose.yaml'));
const dockerfile = read('Dockerfile');
const lockPackages = JSON.parse(read('package-lock.json')).packages;

test('Cloudflare 适配完成前移除旧自动发布入口及专用脚本', () => {
  for (const name of ['.github/workflows/deploy.yml', 'deploy/deploy.sh', 'deploy/runtime.env.example']) {
    assert.equal(existsSync(new URL(`../${name}`, import.meta.url)), false, `${name} 不应继续存在`);
  }
  const { scripts } = JSON.parse(read('package.json'));
  assert.equal(scripts.deploy, undefined);
  assert.equal(scripts.publish, undefined);
});

test('手动 Node 容器构建与运行共用持久化数据库，包含 SSR 外部依赖', () => {
  const configured = dockerfile.indexOf('EMDASH_DATABASE_URL=file:/app/data/emdash.db');
  assert.ok(configured >= 0 && configured < dockerfile.indexOf('&& npm run build'));
  assert.equal(compose.services.web.environment.EMDASH_DATABASE_URL, 'file:/app/data/emdash.db');
  assert.equal(compose.services.web.environment.RFQ_PRIVATE_UPLOAD_DIR, '/app/data/private-rfq');
  assert.ok(compose.services.web.volumes.includes('emdash-data:/app/data'));
  assert.match(dockerfile, /COPY --from=build \/app\/node_modules \.\/node_modules/);
  assert.deepEqual(compose.services.web.ports, ['${HTTP_BIND_ADDRESS:-127.0.0.1}:${HTTP_PORT:-8080}:3000']);
});

test('CMS 读取失败时健康端点返回 503，并隐藏内部错误', async () => {
  const source = read('src/pages/healthz.ts');
  for (const unavailable of [false, true]) {
    const fixture = source.replace("import { getSiteSettings } from 'emdash';",
      `const getSiteSettings = async () => { ${unavailable ? 'throw new Error("private database detail")' : 'return {}'} };`);
    const { GET } = await import(`data:text/javascript;base64,${Buffer.from(fixture).toString('base64')}`);
    const response = await GET();
    assert.equal(response.status, unavailable ? 503 : 200);
    assert.equal(await response.text(), unavailable ? 'unavailable' : 'ok');
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});

test('手动容器保留公开客服构建参数，Google 标签继续在 EmDash 管理', () => {
  for (const name of ['PUBLIC_LIVECHAT_ENABLED', 'PUBLIC_LIVECHAT_SCRIPT_URL', 'PUBLIC_LIVECHAT_CHANNEL_ID']) {
    assert.ok(dockerfile.includes(`ARG ${name}\n`));
    assert.ok(dockerfile.includes(`${name}=$${name}`));
  }
  assert.doesNotMatch(dockerfile, /PUBLIC_GTM_ID/);
  for (const name of ['EMDASH_ENCRYPTION_KEY', 'BELARO_RFQ_NOTIFICATION_TO', 'BELARO_TURNSTILE_SECRET_KEY', 'EMDASH_TURNSTILE_SECRET_KEY']) {
    assert.ok(name in compose.services.web.environment);
    assert.ok(!dockerfile.includes(`ARG ${name}`), '私密配置不能作为构建参数');
  }
});

test('Linux x64 与 ARM64 原生依赖和 Sharp libvips 完整锁定', () => {
  const required = [
    ['node_modules/rollup', '@rollup/rollup-linux-x64-musl'],
    ['node_modules/rollup', '@rollup/rollup-linux-arm64-musl'],
    ['node_modules/esbuild', '@esbuild/linux-x64'],
    ['node_modules/esbuild', '@esbuild/linux-arm64'],
    ...['linux-x64', 'linux-arm64', 'linuxmusl-x64', 'linuxmusl-arm64'].flatMap(target => [
      ['node_modules/sharp', `@img/sharp-${target}`],
      ['node_modules/sharp', `@img/sharp-libvips-${target}`],
    ]),
  ];
  for (const [parent, name] of required) {
    const version = lockPackages[parent].optionalDependencies[name];
    const entry = [lockPackages[`${parent}/node_modules/${name}`], lockPackages[`node_modules/${name}`]]
      .find(candidate => candidate?.version === version);
    assert.ok(entry?.optional, `${parent} 缺少 ${name}@${version} 的可选依赖记录`);
    assert.match(entry.integrity, /^sha512-/);
  }
});
