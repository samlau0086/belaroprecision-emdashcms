import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const origin = process.env.WXR_TEST_URL;
test('EmDash 文章的媒体、语言切换及原生编辑在桌面和手机可用', { skip: !origin, timeout: 360000 }, async () => {
  assert.ok(['localhost', '127.0.0.1'].includes(new URL(origin).hostname), '只允许本机隔离服务');
  const seed = JSON.parse(await readFile('migration/verified-wxr-20261214-final/seed.json', 'utf8'));
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const wordpressRequests = [];
    context.on('request', request => {
      if (request.url().includes('wp.belaroprecision.com')) wordpressRequests.push(request.url());
    });
    await context.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
    const page = await context.newPage();
    page.setDefaultNavigationTimeout(90000);
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    const postPath = post => `${post.locale === 'en' ? '' : '/zh-cn'}/post/${encodeURIComponent(post.slug)}/`;
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const locale of ['en', 'zh-cn']) {
        await page.goto(`${origin}${locale === 'en' ? '' : '/zh-cn'}/blog/`);
        assert.equal(await page.locator('[data-blog-card]').count(), locale === 'en' ? 4 : 3);
      }
      for (const post of seed.content.posts) {
        const response = await page.goto(`${origin}${post.locale === 'en' ? '' : '/zh-cn'}/post/${encodeURIComponent(post.slug)}/`);
        assert.equal(response.status(), 200);
        assert.equal(await page.locator('[data-article-title]').textContent(), post.data.title);
        assert.ok((await page.locator('[data-article-content]').textContent()).length > 500);
        assert.equal(await page.locator('main h1').count(), 1, `${post.slug} 应只有文章主标题一个 H1`);
        assert.ok((await page.locator('meta[name="description"]').getAttribute('content'))?.trim().length,
          `${post.slug} 应提供非空的文章描述`);
        const group = post.translationOf ?? post.id;
        const translations = seed.content.posts.filter(item => (item.translationOf ?? item.id) === group);
        for (const translated of translations) {
          const link = page.locator(`.blog-languages a[lang="${translated.locale === 'en' ? 'en-US' : 'zh-CN'}"]`);
          assert.equal(decodeURIComponent(await link.getAttribute('href')), decodeURIComponent(postPath(translated)));
        }
        assert.equal(await page.locator('[data-article-content] img').count(),
          post.data.content.filter(block => block._type === 'image').length, '正文图片数量与导入包不符');
        const media = await page.locator('.article-featured img, [data-article-content] img').evaluateAll(async images =>
          Promise.all(images.map(image => new Promise(resolve => {
            image.loading = 'eager';
            setTimeout(() => resolve(false), 10000);
            if (image.complete) resolve(image.naturalWidth > 0);
            else { image.onload = () => resolve(true); image.onerror = () => resolve(false); }
          }))));
        assert.ok(media.every(Boolean), `${post.slug} 图片加载失败`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${width}px ${post.slug} 横向溢出`);
      }
    }
    // 仅隔离数据库启用本地开发认证，不修改实际管理员配置。
    const auth = await context.request.get(`${origin}/_emdash/api/auth/dev-bypass`);
    assert.equal(auth.status(), 200);
    await context.addCookies([{ name: 'emdash-edit-mode', value: 'true', url: origin }]);
    await mkdir('data/test-artifacts', { recursive: true });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${origin}/post/cnc-machining-design-for-manufacturability-guide/`);
      await page.waitForSelector('#emdash-toolbar');
      const editor = page.locator('[data-article-content] .tiptap[contenteditable="true"]');
      await editor.waitFor({ state: 'visible', timeout: 90000 });
      assert.ok((await editor.innerText()).length > 500, '编辑模式正文为空');
      assert.ok(await editor.locator('img').count() > 0, '编辑模式正文缺少图片');
      await page.waitForSelector('[data-article-toc]:not([hidden])');
      assert.ok(await page.locator('h1[data-emdash-ref]').count());
      assert.ok(await page.locator('[data-article-content][data-emdash-ref]').count());
      assert.ok(await page.locator('.article-featured [data-emdash-ref], .article-featured[data-emdash-ref]').count());
      const title = page.locator('h1[data-emdash-ref]');
      await title.click();
      await page.waitForFunction(() => document.querySelector('[data-article-title]')?.hasAttribute('data-emdash-editing'));
      await title.press('Escape');
      await editor.click();
      await editor.press('Control+Home');
      await editor.press('Shift+End');
      const comment = page.getByRole('button', { name: /Comment on (?:the )?selection/i });
      await comment.waitFor({ state: 'visible' });
      await comment.click();
      await page.locator('.emdash-comments-textarea').waitFor({ state: 'visible' });
      await page.keyboard.press('Escape');
      await page.screenshot({ path: `data/test-artifacts/wxr-article-${width}.png` });
    }
    assert.deepEqual(pageErrors, [], '浏览器存在未处理错误');
    assert.deepEqual(wordpressRequests, []);
  } finally {
    await browser.close();
  }
});
