import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

test('CNC 综合加工落地页：SEO、询价路径、广告偏好、图片、响应式与无脚本回退', async () => {
  const server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      const file = path.endsWith('/') ? `${path}index.html` : path;
      const body = await readFile(new URL(`../dist${file}`, import.meta.url));
      const types = { js: 'text/javascript', css: 'text/css', webp: 'image/webp', svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon' };
      res.setHeader('Content-Type', types[file.split('.').at(-1)] || 'text/html');
      res.end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = process.env.CNC_MACHINING_BASE_URL ?? `http://127.0.0.1:${server.address().port}`;
  const pathname = '/services/cnc-machining/';
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${base}${pathname}?gclid=Machining_Test_Click`);
    assert.match(await page.title(), /Custom CNC Machining Services.*Belaro Precision/);
    assert.equal(await page.locator('main h1').count(), 1);
    assert.match(await page.locator('main h1').innerText(), /CNC Machining\s+Services/);
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), `https://belaroprecision.com${pathname}`);
    assert.ok((await page.locator('meta[name="description"]').getAttribute('content')).length > 80);
    assert.equal(await page.locator('#rfq-form').count(), 1);
    assert.equal(await page.locator('.machining-parts article').count(), 6);
    assert.equal(await page.locator('.machining-processes article').count(), 3);
    assert.equal(await page.locator('.machining-steps li').count(), 4);
    assert.equal(await page.locator('.machining-faq details').count(), 6);
    assert.equal(await page.locator('.hero-photo').getAttribute('fetchpriority'), 'high');
    assert.equal(await page.locator('main img').count(), 13);
    const imageMapping = [
      ['.machining-hero-media', 'services-cnc-part-families-hero'],
      ['.machining-quality-image', 'quality-critical-dimension-check'],
      ['.machining-packaging-image', 'quality-protective-packaging'],
      ['.machining-rfq-image', 'contact-rfq'],
    ];
    for (const [selector, filename] of imageMapping) {
      const img = page.locator(`${selector} img`);
      assert.equal(await img.count(), 1);
      assert.ok((await img.getAttribute('src')).includes(filename));
      assert.ok(await img.getAttribute('srcset'));
      assert.ok(await img.getAttribute('sizes'));
      assert.ok((await img.getAttribute('alt')).length > 20);
      assert.equal(await img.getAttribute('loading'), selector.includes('hero') ? 'eager' : 'lazy');
    }
    const contactLabels = page.locator('.contact-detail > .contact-label');
    assert.deepEqual(await contactLabels.allTextContents(), ['EMAIL', 'WHATSAPP', 'YOUR MANUFACTURING CONTACT']);
    assert.equal(await contactLabels.locator('svg[aria-hidden="true"][focusable="false"]').count(), 3);

    // 广告访问不应在同意前保存点击标识；页内询价不改变来源参数。
    assert.equal(await page.locator('[name="gclid"]').inputValue(), '');
    assert.equal(await page.evaluate(() => localStorage.getItem('belaro.ad-attribution')), null);
    const configuredAnalytics = await page.locator('#belaro-google-tools').count() > 0;
    if (configuredAnalytics) {
      await page.locator('#cookie-consent [data-k="a"]').first().click();
      await page.waitForFunction(() => document.querySelector('[name="gclid"]').value === 'Machining_Test_Click');
    } else {
      assert.equal(await page.locator('[data-ad-preferences-open]').isHidden(), true);
    }
    await page.locator('.machining-hero a[href="#rfq-form"]').click();
    assert.equal(new URL(page.url()).hash, '#rfq-form');
    assert.equal(new URL(page.url()).searchParams.get('gclid'), 'Machining_Test_Click');
    const formBox = await page.locator('#rfq-form').boundingBox();
    assert.ok(formBox.y >= 86 && formBox.y < 140, '询价表单顶部应避开吸顶导航');
    assert.equal(await page.locator('.rfq-optional').getAttribute('open'), null);
    assert.equal(await page.locator('#drawing-file').getAttribute('required'), null);
    assert.deepEqual(await page.locator('.rfq-form [required][name]').evaluateAll(nodes => nodes.map(node => node.name).sort()), ['company', 'consent', 'country', 'email', 'name']);
    assert.equal(await page.evaluate(() => window.dataLayer.filter(item => item.event === 'generate_lead').length), 0);
    if (configuredAnalytics) {
      await page.locator('[data-ad-preferences-open]').click();
      await page.locator('#cookie-consent dialog [data-k="r"]').click();
    }
    await page.waitForFunction(() => document.querySelector('[name="gclid"]').value === '');
    await page.goto(`${base}${pathname}`);
    // 模拟图片未携带页面作用域标记，仍应等比显示并维持背景层。
    await page.locator('main img').evaluateAll(nodes => nodes.forEach(node => {
      for (const name of node.getAttributeNames()) {
        if (name.startsWith('data-astro-cid-')) node.removeAttribute(name);
      }
    }));

    const screenshots = await mkdtemp(join(tmpdir(), 'belaro-machining-'));
    for (const width of [320, 390, 700, 701, 768, 1024, 1100, 1101, 1440, 1920, 2558]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => window.scrollTo(0, 0));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px 不应横向溢出`);
      for (const label of await contactLabels.all()) {
        const iconBox = await label.locator('svg').boundingBox();
        const labelBox = await label.boundingBox();
        assert.equal(iconBox.width, 18, `${width}px 联系图标宽度保持一致`);
        assert.equal(iconBox.height, 18, `${width}px 联系图标高度保持一致`);
        assert.ok(iconBox.x >= labelBox.x && iconBox.x + iconBox.width <= labelBox.x + labelBox.width, `${width}px 联系图标不应溢出`);
        assert.equal(await label.evaluate(node => node.scrollWidth <= node.clientWidth), true, `${width}px 联系标签不应溢出`);
      }
      const heroCta = await page.locator('.machining-hero .button').boundingBox();
      assert.equal(await page.locator('.machining-hero .button').evaluate(node => getComputedStyle(node).color), 'rgb(255, 255, 255)');
      assert.equal(await page.locator('.machining-hero .button span').evaluate(node => getComputedStyle(node).color), 'rgb(255, 255, 255)');
      assert.ok(heroCta.y > 0 && heroCta.y + heroCta.height < 900, `${width}px 首屏应有报价入口`);
      const band = await page.locator('.offer-band').boundingBox();
      assert.ok(band.y < 900, `${width}px 首屏应露出后续内容`);
      const drawingBand = page.locator('.drawing-quote-band');
      const drawingBandBox = await drawingBand.boundingBox();
      assert.equal(drawingBandBox.x, 0, `${width}px 图纸询价横条应从视口左侧开始`);
      assert.equal(drawingBandBox.width, width, `${width}px 图纸询价横条应通栏显示`);
      assert.equal(await drawingBand.evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(244, 123, 53)');
      assert.equal(await drawingBand.locator('strong').evaluate(node => getComputedStyle(node).color), 'rgb(255, 255, 255)');
      const drawingCta = drawingBand.locator('a');
      assert.equal(await drawingCta.getAttribute('href'), '#rfq-form');
      assert.equal(await drawingCta.evaluate(node => getComputedStyle(node).color), 'rgb(255, 255, 255)');
      const drawingCopyBox = await drawingBand.locator('p').boundingBox();
      const drawingCtaBox = await drawingCta.boundingBox();
      assert.ok(width <= 700 ? drawingCtaBox.y >= drawingCopyBox.y + drawingCopyBox.height : drawingCtaBox.x >= drawingCopyBox.x + drawingCopyBox.width, `${width}px 询价文案与按钮不应重叠`);
      assert.equal(await page.locator('.machining-rfq-image').isVisible(), width > 700, '手机端不在表单之前展示辅助图');
      for (const img of await page.locator('main img').all()) {
        if (!(await img.isVisible())) continue;
        await img.scrollIntoViewIfNeeded();
        await img.evaluate(node => node.decode());
        const metrics = await img.evaluate(node => {
          const rect = node.getBoundingClientRect();
          return { width: rect.width, height: rect.height, ratio: node.naturalWidth / node.naturalHeight, fit: getComputedStyle(node).objectFit };
        });
        assert.ok(metrics.width > 0 && metrics.height > 0);
        if (await img.evaluate(node => node.closest('.machining-hero-media') !== null)) {
          assert.equal(metrics.fit, 'cover');
          const hero = await page.locator('.machining-hero').boundingBox();
          assert.ok(Math.abs(metrics.width - hero.width) < 1 && Math.abs(metrics.height - hero.height) < 1, '背景铺满 Hero');
        } else {
          assert.equal(metrics.fit, 'contain', '正文及零件图片不变形且完整显示');
          if (!(await img.evaluate(node => node.closest('.machining-parts') !== null))) {
            assert.ok(Math.abs(metrics.height - metrics.width / metrics.ratio) < 1, `${width}px 正文图片保持原始比例`);
          }
        }
      }
      const packaging = await page.locator('.machining-packaging-image').boundingBox();
      assert.ok(packaging.width <= 640);
      await page.locator('.rfq-optional summary').click();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px 展开表单不应溢出`);
      await page.locator('.rfq-optional summary').click();
      if ([390, 1440].includes(width)) {
        // 逐段滚动触发原生懒加载，再回到页首生成可人工复核的截图。
        await page.evaluate(async () => {
          for (let y = 0; y < document.body.scrollHeight; y += 650) {
            window.scrollTo(0, y);
            await new Promise(resolve => setTimeout(resolve, 40));
          }
          window.scrollTo(0, 0);
        });
        await page.waitForFunction(() => [...document.querySelectorAll('main img')].filter(img => img.getClientRects().length).every(img => img.complete && img.naturalWidth > 0));
        await page.screenshot({ path: join(screenshots, `machining-${width}.png`), fullPage: true });
        await page.screenshot({ path: join(screenshots, `machining-hero-${width}.png`) });
        await drawingBand.scrollIntoViewIfNeeded();
        await page.screenshot({ path: join(screenshots, `machining-drawing-quote-${width}.png`) });
        await page.locator('#request-quote .rfq-intro').screenshot({ path: join(screenshots, `machining-contact-${width}.png`) });
      }
    }
    await page.locator('.machining-faq summary').first().focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('.machining-faq details').first().getAttribute('open'), '');
    const internalLinks = await page.locator('main a').evaluateAll(nodes => [...new Set(nodes.filter(node => node.origin === location.origin).map(node => node.href))]);
    for (const href of internalLinks) {
      assert.equal((await page.request.get(href)).status(), 200, href);
      const hash = new URL(href).hash;
      if (hash) assert.equal(await page.locator(hash).count(), 1, href);
    }
    for (const source of ['/', '/services/']) {
      await page.goto(`${base}${source}`);
      assert.equal(await page.locator(`.desktop-nav a[href="${pathname}"]`).count(), 1);
      assert.equal(await page.locator(`.mobile-nav a[href="${pathname}"]`).count(), 1);
      assert.equal(await page.locator(`.site-footer a[href="${pathname}"]`).count(), 1);
      if (source === '/services/') await page.getByRole('link', { name: 'Explore CNC Machining', exact: true }).click();
    }
    const noJs = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    await noJs.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    const staticPage = await noJs.newPage();
    await staticPage.goto(`${base}${pathname}`);
    await staticPage.locator('.machining-faq summary').first().click();
    assert.equal(await staticPage.locator('.machining-faq details').first().getAttribute('open'), '');
    assert.match(await staticPage.locator('noscript').innerText(), /enable JavaScript/);
    assert.equal(await staticPage.locator('button[type="submit"]').isDisabled(), true);
    assert.equal(await staticPage.locator('a[href="mailto:sales@belaroprecision.com"]').count() > 0, true);
    await noJs.close();
    assert.deepEqual(errors, []);
    console.log(`CNC Machining 页面截图：${screenshots}`);
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
});
