import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createPlugin } from '../src/plugins/analytics.mjs';

test('真实 Google 同意脚本：拒绝、分类授权、RFQ 转化与桌面手机布局', async () => {
  const tools = { ga4: 'G-ABCDE12345', ads: 'AW-123456789', gtm: '' };
  const plugin = createPlugin();
  const fragments = await plugin.hooks['page:fragments'].handler({
    page: { url: 'https://google-browser.test/contact/', path: '/contact/' },
  }, {
    plugin: { id: plugin.id }, site: { url: 'https://google-browser.test' },
    kv: { get: async () => ({ tools, banner: { audience: 'everyone', policyUrl: '/cookie-policy/' } }) },
  });
  const head = fragments.map(item => item.kind === 'inline-script' ? `<script>${item.code}</script>` : item.html || '').join('');
  const attributionSource = (await readFile(new URL('../src/lib/ad-attribution.mjs', import.meta.url), 'utf8'))
    .replaceAll('export function ', 'function ').replaceAll('export const ', 'const ');
  const eventSource = attributionSource + '\n' + (await readFile(new URL('../src/lib/google-events.mjs', import.meta.url), 'utf8'))
    .replace(/^import .*;\r?\n/m, '').replaceAll('export function ', 'function ');
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const googleRequests = [];
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.hostname === 'google-browser.test') {
          if (url.pathname.startsWith('/_emdash/')) return route.fulfill({ json: { success: true, data: {} } });
          return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><head>${head}</head><body><main><h1>RFQ</h1><button id="success">Saved inquiry</button><a href="#cookie-settings">Cookie settings</a></main><script type="module">${eventSource}
          document.getElementById('success').onclick = () => reportGoogleLead(window, ${JSON.stringify(tools)}, 'AW-123456789/AbCd');
          </script></body></html>` });
        }
        if (url.hostname === 'www.googletagmanager.com') {
          googleRequests.push(route.request().url());
          return route.fulfill({ contentType: 'application/javascript', body: '' });
        }
        return route.abort();
      });
      const page = await context.newPage();
      await page.goto('https://google-browser.test/contact/?gclid=test');
      const banner = page.locator('#cookie-consent');
      await banner.locator('[data-k="r"]').first().waitFor({ state: 'visible' });
      assert.equal(googleRequests.length, 0, '同意前不请求 Google');
      await page.locator('#success').click();
      assert.equal(await page.evaluate(() => dataLayer.filter(x => x[0] === 'event' || x.event === 'generate_lead').length), 0);
      await banner.locator('[data-k="r"]').first().click();
      await page.locator('#success').click();
      assert.equal(googleRequests.length, 0, '拒绝后不请求 Google');
      await page.locator('a[href="#cookie-settings"]').click();
      await banner.locator('input[name="a"]').check();
      await banner.locator('[data-k="s"]').click();
      await page.waitForFunction(() => cookieConsent?.analytics === true && cookieConsent?.marketing === false);
      await page.waitForFunction(() => [...document.scripts].some(s => s.src.includes('gtag/js')));
      await page.locator('#success').click();
      const analyticsEvents = await page.evaluate(() => dataLayer.filter(x => x[0] === 'event').map(x => [...x]));
      assert.deepEqual(analyticsEvents, [['event', 'generate_lead', { send_to: tools.ga4, lead_source: 'rfq_form' }]]);
      await page.locator('a[href="#cookie-settings"]').click();
      await banner.locator('input[name="m"]').check();
      await banner.locator('[data-k="s"]').click();
      await page.waitForFunction(() => cookieConsent?.marketing === true);
      await page.locator('#success').click();
      const conversions = await page.evaluate(() => dataLayer.filter(x => x[0] === 'event' && x[1] === 'conversion').map(x => [...x]));
      assert.deepEqual(conversions, [['event', 'conversion', { send_to: 'AW-123456789/AbCd' }]]);
      await page.locator('a[href="#cookie-settings"]').click();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      const dialog = await banner.locator('dialog').boundingBox();
      assert.ok(dialog.x >= 0 && dialog.x + dialog.width <= width, '手机对话框不得越界');
      await mkdir('data/test-artifacts', { recursive: true });
      await page.screenshot({ path: `data/test-artifacts/google-consent-${width}.png` });
      await banner.locator('[data-k="r"]').last().click();
      await page.waitForFunction(() => cookieConsent?.analytics === false && cookieConsent?.marketing === false);
      await page.locator('#success').click();
      assert.equal(await page.evaluate(() => dataLayer.filter(x => x[0] === 'event').length), 0, '撤回并刷新后无新转化');
      await context.close();
    }
  } finally { await browser.close(); }
});
