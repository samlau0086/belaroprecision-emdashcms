import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseHTML } from 'linkedom';
import { siteBusinessPaths } from '../src/lib/site-paths.mjs';

test('英文原文通过统一中文映射词典翻译', async () => {
  const localeRoot = join(process.cwd(), 'src', 'locales', 'en');
  const commonEn = JSON.parse(await readFile(join(localeRoot, 'common.json'), 'utf8'));
  const translations = JSON.parse(await readFile(join(process.cwd(), 'src', 'data', 'site-zh-cn.generated.json'), 'utf8'));
  const flatten = value => Object.values(value).flatMap(child => child && typeof child === 'object' ? flatten(child) : [child]);
  assert.equal(typeof translations['English'], 'string');
  assert.ok(Object.values(translations).length > 1000);
  assert.ok(flatten(commonEn).some(value => typeof value === 'string' && translations[value]));
  assert.equal(
    translations['Focused on the parts behind[[em_0]]your products.[[/em_0]]'],
    '聚焦于您产品背后的[[em_0]]部件。[[/em_0]]',
  );
  const aboutPage = await readFile(join(process.cwd(), 'src', 'pages', 'about', 'index.astro'), 'utf8');
  assert.match(aboutPage, /formatted\('Focused on the parts behind\[\[em_0\]\]your products\.\[\[\/em_0\]\]'\)/);
  assert.match(aboutPage, /approachHeading\.before\}<em>\{approachHeading\.emphasis/);
  assert.match(aboutPage, /companyHeading\.before\}<br \/>\{companyHeading\.middle/);
  assert.equal(
    translations['The company[[br]]behind [[em_0]]Belaro Precision.[[/em_0]]'],
    'Belaro Precision[[br]]背后的[[em_0]]公司[[/em_0]]',
  );
});

test('页面语言转换使用原文映射，构建时处理静态 HTML', async () => {
  const source = await readFile(join(process.cwd(), 'src', 'lib', 'page-i18n.ts'), 'utf8');
  assert.match(source, /import\.meta\.glob\('\.\.\/locales\/\*\*\/\*\.json'/);
  assert.match(source, /siteTranslations/);
  assert.match(source, /localizeHref/);
  assert.match(source, /Array\.isArray\(value\)/);
  const config = await readFile(join(process.cwd(), 'astro.config.mjs'), 'utf8');
  assert.match(config, /parseHTML/);
  assert.match(config, /siteTranslations\[key\]/);
  assert.match(config, /translateFormattedText/);
  assert.match(config, /replaceChildren\(fragment\)/);
  await assert.rejects(readFile(join(process.cwd(), 'src', 'middleware.ts'), 'utf8'), { code: 'ENOENT' });
  await assert.rejects(readFile(join(process.cwd(), 'src', 'lib', 'site-html-i18n.mjs'), 'utf8'), { code: 'ENOENT' });
});

function verifyPage(html, path) {
  const { document } = parseHTML(html);
  assert.equal(document.documentElement.getAttribute('lang'), 'zh-CN', path);
  assert.match(document.querySelector('main').textContent, /[\u4e00-\u9fff]/, `${path} 中文正文`);
  assert.match(document.querySelector('title').textContent, /[\u4e00-\u9fff]/, `${path} 中文标题`);
  const englishPath = path.replace(/^\/zh-cn/, '') || '/';
  assert.equal(document.querySelector('.language-switcher a[lang="en-US"]').getAttribute('href'), englishPath);
  assert.equal(document.querySelector('.language-switcher a[lang="zh-CN"]').getAttribute('href'), path);
  assert.equal(document.querySelector('.site-header .brand').getAttribute('href'), '/zh-cn/');
  assert.equal(document.querySelector('.site-footer .brand').getAttribute('href'), '/zh-cn/');
  assert.equal(document.querySelector('link[rel="canonical"]').getAttribute('href'), `https://belaroprecision.com${path}`);
  assert.ok(document.querySelector('link[hreflang="en-US"]'));
  assert.equal(document.querySelector('meta[property="og:locale"]').getAttribute('content'), 'zh_CN');
  assert.equal(document.querySelector('.brand-logo').getAttribute('src'), '/belaroprecision-logo.webp');
  for (const a of document.querySelectorAll('a[href]')) {
    if (a.closest('.language-switcher')) continue;
    const href = a.getAttribute('href');
    if (href.startsWith('/')) assert.ok(!siteBusinessPaths.includes(href.split(/[?#]/)[0]), `${path} 遗留英文业务链接 ${href}`);
  }
  return document;
}

const origin = process.env.SITE_TEST_URL;
test('SSR：中文业务路由与桌面手机切换', { skip: !origin, timeout: 180000 }, async () => {
  assert.ok(['localhost', '127.0.0.1'].includes(new URL(origin).hostname), '仅检查本机服务');
  for (const path of siteBusinessPaths) {
    const localized = '/zh-cn' + path;
    const response = await fetch(new URL(localized, origin));
    assert.equal(response.status, 200, localized);
    verifyPage(await response.text(), localized);
  }
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
      await page.goto(origin + '/about/');
      await page.locator('.language-switcher summary').click();
      await page.locator('.language-switcher a[lang="zh-CN"]').click();
      await page.waitForURL(origin + '/zh-cn/about/');
      assert.match(await page.locator('main').innerText(), /[\u4e00-\u9fff]/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.close();
    }
  } finally { await browser.close(); }
});
