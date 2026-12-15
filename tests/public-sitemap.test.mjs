import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser, parseHTML } from 'linkedom';
import { buildSitemap, sitemapUrl } from '../scripts/public-sitemap.mjs';

const site = 'https://belaroprecision.com';
const response = headers => new Response('', { headers });
const page = (canonical = `${site}/about/`, meta = '') => parseHTML(
  `<html><head><link rel="canonical" href="${canonical}">${meta}</head><body><main>正文</main></body></html>`,
).document;

test('站点地图使用真实页面的自引用 canonical，中文路径统一编码', () => {
  assert.equal(sitemapUrl(page(), response(), '/about/', site), `${site}/about/`);
  const path = '/zh-cn/post/中文/';
  assert.equal(sitemapUrl(page(new URL(path, site).href), response(), path, site), new URL(path, site).href);
});

test('noindex、none 与 Googlebot 指令从站点地图排除，不要求删除公开页面', () => {
  for (const [name, content] of [['robots', 'NOINDEX, follow'], ['ROBOTS', 'none'], ['googlebot', 'noindex']]) {
    assert.equal(sitemapUrl(page('', `<meta name="${name}" content="${content}">`), response(), '/about/', site), null);
  }
  assert.equal(sitemapUrl(page(), response({ 'X-Robots-Tag': 'googlebot: noindex, nofollow' }), '/about/', site), null);
  assert.equal(sitemapUrl(page(), response({ 'X-Robots-Tag': 'index, follow' }), '/about/', site), `${site}/about/`);
});

test('拒绝收录外站 canonical、非规范别名、预览、后台、API 与错误地址', () => {
  for (const canonical of [
    'https://other.example/about/', `${site}/contact/`, `${site}/about/?preview=1`,
    `${site}/about/#part`, 'http://belaroprecision.com/about/', `https://user:pass@belaroprecision.com/about/`,
  ]) assert.equal(sitemapUrl(page(canonical), response(), '/about/', site), null);
  for (const path of [
    '/_emdash/admin/', '/api/private/', '/healthz/', '/__public-snapshots/',
    '/__public-snapshots/private/', '/404/', '/zh-cn/404/', '/blog/article/old/',
    '/about/?_preview=1', '/about/#preview', '//other.example/about/',
  ]) assert.equal(sitemapUrl(page(), response(), path, site), null, path);
  assert.equal(sitemapUrl(page(), new Response('', { status: 302 }), '/about/', site), null);
});

test('缺失、重复和非绝对 canonical 会中断构建，避免静默漏页', () => {
  for (const document of [
    parseHTML('<html><head></head></html>').document,
    page(''),
    page('/about/'),
    page('not-a-url'),
  ]) assert.throws(() => sitemapUrl(document, response(), '/about/', site), /canonical/);
  const duplicate = page();
  duplicate.head.appendChild(duplicate.querySelector('link').cloneNode(true));
  assert.throws(() => sitemapUrl(duplicate, response(), '/about/', site), /canonical/);
});

test('XML 去重、排序、正确转义且不伪造更新时间或权重', () => {
  const urls = [`${site}/post/a&b/`, `${site}/`, `${site}/about/`, `${site}/`];
  const { xml, urlCount } = buildSitemap(urls, site);
  assert.equal(urlCount, 3);
  assert.equal(xml, buildSitemap([...urls].reverse(), site).xml);
  assert.match(xml, /a&amp;b/);
  assert.doesNotMatch(xml, /lastmod|priority|changefreq/);
  const document = new DOMParser().parseFromString(xml, 'text/xml');
  assert.equal(document.documentElement.getAttribute('xmlns'), 'http://www.sitemaps.org/schemas/sitemap/0.9');
  assert.deepEqual([...document.querySelectorAll('loc')].map(element => element.textContent), [...new Set(urls)].sort());
});

test('空 sitemap、非法域名、敏感地址与超出单文件协议限制会中断构建', () => {
  assert.throws(() => buildSitemap([], site), /数量/);
  for (const url of [`${site}/_emdash/admin/`, `${site}/about/?x=1`, 'https://other.example/', `${site}/post/${'a'.repeat(2048)}/`]) {
    assert.throws(() => buildSitemap([url], site), /非法/);
  }
  for (const invalid of ['http://belaroprecision.com', `${site}/base/`, `${site}/?test=1`]) {
    assert.throws(() => buildSitemap([`${site}/`], invalid), /HTTPS/);
  }
  assert.throws(() => buildSitemap(Array.from({ length: 50001 }, (_, i) => `${site}/post/${i}/`), site), /数量/);
});
