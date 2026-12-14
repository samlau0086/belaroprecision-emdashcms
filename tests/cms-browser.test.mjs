import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const origin = process.env.CMS_TEST_URL || 'http://localhost:4321';
test('EmDash 桌面与手机编辑、图片选择及批注入口', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    context.setDefaultTimeout(20000);
    await context.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
    const auth = await context.request.get(`${origin}/_emdash/api/auth/dev-bypass`);
    assert.equal(auth.status(), 200, '此测试仅对本机开发服务执行');
    await context.addCookies([{ name: 'emdash-edit-mode', value: 'true', url: origin }]);
    const page = await context.newPage();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${origin}/about/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForSelector('#emdash-toolbar');
      const field = page.locator('main h1 em[data-emdash-ref]');
      await field.click();
      await page.waitForFunction(() => document.querySelector('main h1 em')?.hasAttribute('data-emdash-editing'));
      await field.press('Escape');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 1, `${width}px 页面横向溢出 ${overflow}px`);
      await field.hover();
      await page.waitForFunction(() => [...document.querySelectorAll('.emdash-cm-trigger')].some(button => !button.hidden));
      assert.ok(await page.locator('.emdash-cm-trigger').count() > 100, '正文应有原生批注入口');
      await mkdir('data/test-artifacts', { recursive: true });
      await page.screenshot({ path: `data/test-artifacts/cms-about-${width}.png` });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('#our-approach img[data-emdash-ref]').first().click();
    await page.waitForSelector('.emdash-img-popover');
    assert.ok(await page.locator('.emdash-img-popover').isVisible());
    await context.close();
  } finally {
    await browser.close();
  }
});

test('原生编辑保存草稿后访客隔离，并可恢复原内容', { skip: process.env.CMS_TEST_WRITES !== '1' }, async () => {
  assert.ok(['localhost', '127.0.0.1'].includes(new URL(origin).hostname), '写入测试仅允许 localhost');
  const browser = await chromium.launch({ headless: true });
  let context;
  let endpoint;
  let dirty = false;
  let threadUrl;
  try {
    context = await browser.newContext({ reducedMotion: 'reduce' });
    context.setDefaultTimeout(20000);
    await context.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
    assert.equal((await context.request.get(`${origin}/_emdash/api/auth/dev-bypass`)).status(), 200);
    await context.addCookies([{ name: 'emdash-edit-mode', value: 'true', url: origin }]);
    const page = await context.newPage();
    await page.goto(`${origin}/about/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const field = page.locator('main h1 em[data-emdash-ref]');
    const ref = JSON.parse(await field.getAttribute('data-emdash-ref'));
    endpoint = `${origin}/_emdash/api/content/${ref.collection}/${ref.id}`;
    const existing = (await (await context.request.get(endpoint)).json()).data;
    assert.ok(!existing.item.hasDraft && !existing.item.draftRevisionId, '已有草稿时拒绝修改');
    const original = await field.innerText();
    const marker = `CMS verification ${Date.now()}`;
    await field.click();
    await page.waitForFunction(() => document.querySelector('main h1 em')?.hasAttribute('data-emdash-editing'));
    await field.fill(marker);
    const saved = page.waitForResponse(response => response.url() === endpoint && response.request().method() === 'PUT');
    dirty = true;
    await field.press('Enter');
    assert.equal((await saved).status(), 200);
    await page.reload();
    assert.equal(await page.locator('main h1 em').innerText(), marker);
    const publicPage = await browser.newPage();
    await publicPage.goto(`${origin}/about/`);
    assert.equal(await publicPage.locator('main h1 em').innerText(), original);
    assert.equal(await publicPage.locator('[data-emdash-ref]').count(), 0);
    await publicPage.close();
    const headers = { 'X-EmDash-Request': '1', Origin: origin };
    const comment = await context.request.post(`${endpoint}/threads`, {
      headers, data: { anchor: { type: 'field', field: ref.field }, body: '自动验收临时批注，测试后删除。' },
    });
    assert.equal(comment.status(), 201, await comment.text());
    const thread = (await comment.json()).data;
    threadUrl = `${endpoint}/threads/${thread.id}`;
    const list = await (await context.request.get(`${endpoint}/threads`)).json();
    assert.ok(list.data.items.some(item => item.id === thread.id), '原生批注应可以读取');
    assert.equal((await context.request.delete(threadUrl, { headers })).status(), 200);
    threadUrl = undefined;
    const restored = await context.request.post(`${endpoint}/discard-draft`, { headers: { 'X-EmDash-Request': '1', Origin: origin }, data: {} });
    assert.equal(restored.status(), 200, await restored.text());
    dirty = false;
    await page.reload();
    assert.equal(await page.locator('main h1 em').innerText(), original);
  } finally {
    if (threadUrl) await context.request.delete(threadUrl, { headers: { 'X-EmDash-Request': '1', Origin: origin } });
    if (dirty && endpoint) {
      const restored = await context.request.post(`${endpoint}/discard-draft`, { headers: { 'X-EmDash-Request': '1', Origin: origin }, data: {} });
      assert.equal(restored.status(), 200, '测试草稿恢复失败，需要人工检查');
    }
    await browser.close();
  }
});
