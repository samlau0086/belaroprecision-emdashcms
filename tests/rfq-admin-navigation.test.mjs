import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { request } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));

async function freePort() {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('隔离后台 manifest 提供 RFQ 侧栏导航元数据', { timeout: 120000 }, async () => {
  const dataDirectory = path.join(root, 'data');
  await mkdir(dataDirectory, { recursive: true });
  const temporary = await mkdtemp(path.join(dataDirectory, '.rfq-nav-test-'));
  const origin = `http://127.0.0.1:${await freePort()}`;
  let logs = '';
  let context;
  const child = spawn(process.execPath, [
    path.join(root, 'node_modules/astro/bin/astro.mjs'), 'dev',
    '--host', '127.0.0.1', '--port', new URL(origin).port,
  ], {
    cwd: root,
    env: {
      ...process.env,
      DEPLOY_TARGET: 'node',
      EMDASH_DATABASE_URL: `file:${path.join(temporary, 'emdash.db').replaceAll('\\', '/')}`,
      EMDASH_SITE_URL: origin,
      BELARO_RFQ_NOTIFICATION_TO: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const exited = new Promise(resolve => child.once('exit', resolve));
  const append = chunk => { logs = (logs + chunk.toString()).slice(-10000); };
  child.stdout.on('data', append);
  child.stderr.on('data', append);
  try {
    let ready = false;
    const deadline = Date.now() + 90000;
    while (Date.now() < deadline && child.exitCode === null) {
      try {
        await fetch(`${origin}/healthz`, { signal: AbortSignal.timeout(5000) });
        ready = true;
        break;
      } catch { await delay(500); }
    }
    assert.ok(ready, `隔离开发服务未启动：${logs}`);
    context = await request.newContext({ timeout: 15000 });
    // 仅初始化本次新建的本机空库，不读取或修改实际站点数据库，不申请 API Token。
    const setup = await context.get(`${origin}/_emdash/api/setup/dev-bypass?content=0`);
    assert.equal(setup.status(), 200, await setup.text());
    const response = await context.get(`${origin}/_emdash/api/manifest`, {
      headers: { 'X-EmDash-Request': '1' },
    });
    assert.equal(response.status(), 200, await response.text());
    const payload = await response.json();
    const manifest = payload.data ?? payload;
    const plugin = manifest.plugins['belaro-rfq'];
    assert.equal(plugin.enabled, true);
    assert.equal(plugin.adminMode, 'react');
    assert.deepEqual(plugin.adminPages, [{
      path: '/inquiries', label: 'RFQ 询盘', icon: 'inbox', group: 'RFQ',
    }]);
  } finally {
    await context?.dispose();
    if (child.exitCode === null) child.kill();
    await exited;
    if (path.dirname(temporary) === dataDirectory && path.basename(temporary).startsWith('.rfq-nav-test-')) {
      await rm(temporary, { recursive: true, force: true });
    }
  }
});
