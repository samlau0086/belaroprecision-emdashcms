import test from 'node:test';
import assert from 'node:assert/strict';
import { canServeSnapshot, publicPath, serveSnapshot } from '../src/lib/public-snapshots.mjs';
import { validateSnapshot, discoverPublicLinks } from '../scripts/build-public-snapshots.mjs';

const request = (path = '/', options) => new Request(`https://belaroprecision.com${path}`, options);
const htmlResponse = () => new Response('<main>公开内容</main>', {
  headers: { 'Content-Type': 'text/html', 'Set-Cookie': 'unexpected=private' },
});

test('公开请求允许广告参数，管理员会话、预览和非 GET 操作继续动态处理', () => {
  assert.equal(canServeSnapshot(request('/?utm_source=google&gclid=123')), true);
  assert.equal(canServeSnapshot(request('/', { headers: { cookie: 'analytics=1; belaro_voter=abc' } })), true);
  for (const cookie of ['astro-session=abc', 'emdash-edit-mode=true', 'emdash_session=abc']) {
    assert.equal(canServeSnapshot(request('/', { headers: { cookie } })), false);
  }
  for (const path of ['/?_preview=token', '/?_edit', '/?cursor=next', '/?q=search', '/_emdash/admin', '/api/blog/comments/id', '/healthz']) {
    assert.equal(canServeSnapshot(request(path)), false);
  }
  assert.equal(canServeSnapshot(request('/', { headers: { authorization: 'Bearer test' } })), false);
  assert.equal(canServeSnapshot(request('/', { method: 'POST', body: 'data' })), false);
});

test('快照路径支持中文，拒绝编码分隔符、双重编码和非法路径', () => {
  assert.equal(publicPath('/post/%E4%B8%AD%E6%96%87/'), '/post/中文/');
  assert.equal(publicPath('/about'), '/about/');
  for (const path of ['/post/a%2fb', '/post/a%5cb', '/%252e%252e/', '/invalid%', '/a.js', '//evil.com', '/a\\b']) {
    assert.equal(publicPath(path), null, path);
  }
});

test('普通页面直接返回资源，移除 Cookie，HEAD 无响应正文', async () => {
  let count = 0;
  const assets = { fetch: async input => {
    count++;
    assert.equal(new URL(input.url).pathname, '/__public-snapshots/about.html');
    return htmlResponse();
  } };
  const response = await serveSnapshot(request('/about/?utm_source=google'), assets);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-belaro-render'), 'snapshot');
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(response.headers.get('cache-control'), 'private, no-cache');
  assert.equal(await response.text(), '<main>公开内容</main>');
  const head = await serveSnapshot(request('/about/', { method: 'HEAD' }), assets);
  assert.equal(await head.text(), '');
  assert.equal(count, 2);
});

test('快照原始文件与清单禁止直接访问，未生成页面交回动态渲染', async () => {
  const assets = { fetch: async () => { throw new Error('不应访问资源'); } };
  for (const path of ['/__public-snapshots/index.html', '/__public-snapshots/manifest.json', '/__public-snapshots']) {
    assert.equal((await serveSnapshot(request(path), assets)).status, 404);
  }
  assert.equal(await serveSnapshot(request('/', { headers: { cookie: 'astro-session=invalid' } }), assets), null);
  assert.equal(await serveSnapshot(request('/new-page/'), {
    fetch: async () => new Response(null, { status: 404 }),
  }), null);
});

test('生成器拒绝会话、旧快照、错误页、开发资源和用户信息', () => {
  const clean = '<html><head><title>公开页面</title></head><body><main>正文</main></body></html>';
  const response = new Response('', { headers: { 'content-type': 'text/html' } });
  assert.ok(validateSnapshot(clean, response, '/'));
  assert.ok(validateSnapshot(clean.replace('</head>', '<meta name="robots" content="noindex"></head>'), response, '/about/'));
  assert.ok(validateSnapshot(clean.replace('</head>', '<meta name="robots" content="noindex"></head>'), response, '/zh-cn/blog/'));
  for (const html of [
    clean.replace('<main>', '<main data-user-email="private@example.com">'),
    clean.replace('<main>', '<main><script src="/@vite/client"></script>'),
    clean.replace('<main>', '<main><img src="http://localhost:8787/a.png">'),
    '<html><title>Error</title></html>',
  ]) assert.throws(() => validateSnapshot(html, response, '/'));
  assert.throws(() => validateSnapshot(clean, htmlResponse(), '/'));
  assert.throws(() => validateSnapshot(clean, new Response(clean, {
    headers: { 'content-type': 'text/html', 'x-belaro-render': 'snapshot' },
  }), '/'));
});

test('发现文章和分类，只允许同站无参数公开路由', () => {
  const html = '<main><a href="/post/one/">文章</a><a href="/zh-cn/category/cnc/">分类</a><a href="https://other.com/post/two/">外链</a><a href="/post/private/?_preview=token">预览</a></main><title>公开</title>';
  const doc = validateSnapshot(html, new Response('', { headers: { 'content-type': 'text/html' } }), '/');
  assert.deepEqual([...discoverPublicLinks(doc, 'https://belaroprecision.com')], ['/post/one/', '/zh-cn/category/cnc/']);
});
