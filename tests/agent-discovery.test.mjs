import test from 'node:test';
import assert from 'node:assert/strict';

const origin = process.env.AGENT_BASE_URL;
test('SSR sitemap 提供公开规范地址', { skip: !origin }, async () => {
  assert.ok(['localhost', '127.0.0.1'].includes(new URL(origin).hostname), '仅检查本机服务');
  const response = await fetch(new URL('/sitemap.xml', origin));
  assert.equal(response.status, 200);
  const sitemap = await response.text();
  assert.match(sitemap, /<urlset[^>]+xmlns=/);
  assert.doesNotMatch(sitemap, /\/_emdash\/admin/);
  const urls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
  assert.ok(urls.length > 0);
  assert.equal(new Set(urls).size, urls.length);
});
