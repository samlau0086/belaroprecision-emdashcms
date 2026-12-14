import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const origin = process.env.EMDASH_LOGIN_TEST_URL;
test('后台登录完成 React 加载且无资源错误', { skip: !origin, timeout: 180000 }, async () => {
  assert.ok(['localhost', '127.0.0.1'].includes(new URL(origin).hostname), '只允许本机服务');
  const browser = await chromium.launch();
  try {
    for (let visit = 1; visit <= 2; visit++) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('requestfailed', request => errors.push(`${request.url()}: ${request.failure()?.errorText}`));
      page.on('response', response => {
        if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
      });
      const started = Date.now();
      await page.goto(`${origin}/_emdash/admin/login?redirect=%2F_emdash%2Fadmin`, {
        waitUntil: 'domcontentloaded', timeout: 90000,
      });
      await page.getByRole('button', { name: 'Sign in with Passkey', exact: true }).waitFor({ timeout: 60000 });
      await page.getByRole('button', { name: 'Sign in with email link', exact: true }).waitFor();
      assert.equal(await page.locator('#emdash-boot-loader').isVisible(), false, '加载占位未消失');
      assert.deepEqual(errors, []);
      console.log(`第 ${visit} 次登录页加载：${Date.now() - started}ms`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
