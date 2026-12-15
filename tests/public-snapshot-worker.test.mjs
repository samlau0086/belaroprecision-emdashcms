import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { unstable_dev } from 'wrangler';
import { parseHTML } from 'linkedom';
import { createHash } from 'node:crypto';
import { sitemapUrl } from '../scripts/public-sitemap.mjs';

const manifestPath = new URL('../dist/client/__public-snapshots/manifest.json', import.meta.url);

test('生产 Worker 的真实快照、静态资源与动态分流', { skip: !existsSync(manifestPath) }, async t => {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const worker = await unstable_dev(fileURLToPath(new URL('../dist/server/entry.mjs', import.meta.url)), {
    config: fileURLToPath(new URL('../dist/server/wrangler.json', import.meta.url)),
    local: true, port: 0, inspect: false, logLevel: 'error',
    experimental: { disableExperimentalWarning: true, watch: false },
  });
  try {
    await t.test('站点地图由静态资源返回，与快照清单和 canonical 一致', async () => {
      const url = `${manifest.site}/sitemap.xml`;
      const response = await worker.fetch(url);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /application\/xml/);
      assert.equal(response.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
      assert.equal(response.headers.has('set-cookie'), false);
      const xml = await response.text();
      assert.equal(xml, readFileSync(new URL('../dist/client/sitemap.xml', import.meta.url), 'utf8'));
      assert.equal(createHash('sha256').update(xml).digest('hex'), manifest.sitemap.sha256);
      const urls = [...parseHTML(xml).document.querySelectorAll('loc')].map(element => element.textContent);
      assert.equal(urls.length, manifest.sitemap.urlCount);
      const expected = [];
      for (const { path } of manifest.pages) {
        const relative = path === '/' ? 'index.html' : `${path.slice(1, -1)}.html`;
        const html = readFileSync(new URL(`../dist/client/__public-snapshots/${relative}`, import.meta.url), 'utf8');
        const canonical = sitemapUrl(parseHTML(html).document, new Response(''), path, manifest.site);
        if (canonical) expected.push(canonical);
      }
      assert.deepEqual(urls, [...new Set(expected)].sort());
      const head = await worker.fetch(url, { method: 'HEAD' });
      assert.equal(head.status, 200);
      assert.equal(await head.text(), '');
      const etag = response.headers.get('etag');
      assert.ok(etag);
      assert.equal((await worker.fetch(url, { headers: { 'If-None-Match': etag } })).status, 304);
      assert.equal(await (await worker.fetch(url, { headers: { Cookie: 'astro-session=invalid-test-session' } })).text(), xml);
    });
    await t.test('清单内所有公开页面都直接返回快照', async () => {
      assert.ok(manifest.pages.length >= 44);
      for (const { path } of manifest.pages) {
        const response = await worker.fetch(new URL(path, manifest.site).href);
        assert.equal(response.status, 200, path);
        assert.equal(response.headers.get('x-belaro-render'), 'snapshot', path);
        assert.equal(response.headers.has('set-cookie'), false, path);
        assert.ok(parseHTML(await response.text()).document.querySelector('main'), path);
      }
    });
    await t.test('HEAD 和广告参数继续读取快照', async () => {
      const response = await worker.fetch(`${manifest.site}/?utm_source=google&gclid=test`, { method: 'HEAD' });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('x-belaro-render'), 'snapshot');
      assert.equal(await response.text(), '');
    });
    await t.test('原始快照与生成清单不能绕过入口直接读取', async () => {
      for (const path of ['index.html', 'manifest.json']) {
        const response = await worker.fetch(`${manifest.site}/__public-snapshots/${path}`);
        assert.equal(response.status, 404);
      }
    });
    await t.test('会话请求交回 EmDash，禁止公开缓存', async () => {
      const response = await worker.fetch(`${manifest.site}/`, { headers: { Cookie: 'astro-session=invalid-test-session' } });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('x-belaro-render'), 'dynamic');
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
    });
    await t.test('页面引用的脚本和样式可以正常读取', async () => {
      const html = await (await worker.fetch(`${manifest.site}/`)).text();
      const { document } = parseHTML(html);
      const assets = [...document.querySelectorAll('script[src],link[rel="stylesheet"][href]')]
        .map(element => element.getAttribute('src') || element.getAttribute('href'))
        .filter(path => path.startsWith('/_astro/'));
      assert.ok(assets.length > 0);
      for (const path of assets) assert.equal((await worker.fetch(new URL(path, manifest.site).href)).status, 200, path);
    });
  } finally {
    await worker.stop();
  }
});
