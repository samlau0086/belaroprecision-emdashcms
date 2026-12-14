import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { chromium } from 'playwright';

test('公共内容容器 PC 端最大 1400px，移动端宽度保持不变', async () => {
  const css = await readFile(new URL('../src/styles/global.css', import.meta.url), 'utf8');
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(`<style>${css}</style><main class="container">内容宽度回归检查</main>`);
    for (const width of [320, 390, 700, 701, 1024, 1400, 1448, 1600, 1920, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      const bounds = await page.locator('main').boundingBox();
      const expected = width <= 700 ? Math.min(width - 36, 560) : Math.min(1400, width - 48);
      assert.equal(bounds.width, expected, `${width}px 下容器宽度不正确`);
      assert.equal(bounds.x, (width - expected) / 2, `${width}px 下容器未居中`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${width}px 下出现横向溢出`);
    }
  } finally {
    await browser.close();
  }
});

test('Blog 源码样式的列表、正文、评论、标题及全宽 Hero 容器宽度', async () => {
  const styles = await Promise.all([
    '../src/styles/global.css', '../src/styles/blog-heading.css',
    '../src/components/BlogListing.astro', '../src/components/BlogArticle.astro', '../src/components/BlogHero.astro',
  ].map(async path => {
    const source = await readFile(new URL(path, import.meta.url), 'utf8');
    return path.endsWith('.astro') ? source.match(/<style>([\s\S]*?)<\/style>/)[1] : source;
  }));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(`<style>${styles.join('\n')}</style>
      <section class="blog-content"><div data-width>列表</div></section>
      <main class="article-page">
        <header class="blog-heading"><div class="heading-inner" data-width>标题</div></header>
        <div class="article-shell"><div class="article-content" data-width>正文</div></div>
        <div class="article-shell"><section data-width>评论</section></div>
        <div class="article-shell"><section class="blog-hero blog-hero--full-width"><div class="blog-hero__inner" data-width>Hero</div></section></div>
      </main>`);
    for (const width of [320, 390, 700, 701, 1024, 1400, 1448, 1600, 1920, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      const bounds = await page.locator('[data-width]').evaluateAll(elements => elements.map(element => {
        const rect = element.getBoundingClientRect();
        return { x: rect.x, width: rect.width };
      }));
      const expected = Math.min(1400, width - 48);
      for (const rect of bounds) {
        assert.ok(Math.abs(rect.width - expected) < 1, `${width}px 内容宽度 ${rect.width}，预期 ${expected}`);
        assert.ok(Math.abs(rect.x - (width - expected) / 2) < 1, `${width}px 内容居中`);
      }
    }
  } finally {
    await browser.close();
  }
});

test('构建后的 Blog 列表、分类及详情容器保持 1400px 上限与移动端边距', async () => {
  const dist = new URL('../dist/', import.meta.url);
  const pages = [];
  for (const file of await readdir(dist, { recursive: true })) {
    if (!file.endsWith('.html')) continue;
    const path = file.replaceAll('\\', '/');
    const html = await readFile(new URL(path, dist), 'utf8');
    if (html.includes('data-blog-root') || (html.includes('data-article-root') && html.includes('data-prerendered="true"'))) {
      pages.push(path);
    }
  }
  assert.ok(pages.includes('blog/index.html'), '构建必须包含英文列表');
  assert.ok(pages.includes('zh-cn/blog/index.html'), '构建必须包含中文列表');
  assert.ok(pages.some(path => path.includes('/category/')), '构建必须包含分类页');
  assert.ok(pages.some(path => path.includes('/post/')), '构建必须包含详情页');
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    // 只读取本地构建产物，避免评论接口及外部资源影响宽度测试。
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'http://content-width.test' || !['document', 'stylesheet'].includes(route.request().resourceType())) {
        return route.abort();
      }
      try {
        const body = await readFile(new URL(url.pathname.slice(1), dist));
        await route.fulfill({ body, contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/html' });
      } catch {
        await route.fulfill({ status: 404, body: '' });
      }
    });
    for (const path of pages) {
      await page.goto(`http://content-width.test/${path}`);
      for (const width of [320, 390, 700, 701, 1024, 1400, 1448, 1600, 1920, 2560]) {
        await page.setViewportSize({ width, height: 900 });
        const containers = await page.locator('.blog-content, .article-shell, .heading-inner, .blog-hero--full-width .blog-hero__inner').evaluateAll(elements => elements.map(element => {
          const bounds = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          const left = Number.parseFloat(style.paddingLeft);
          const right = Number.parseFloat(style.paddingRight);
          return { name: element.className, x: bounds.x + left, width: bounds.width - left - right };
        }));
        assert.ok(containers.length > 0, `${path} 必须有内容容器`);
        const expected = Math.min(1400, width - 48);
        for (const container of containers) {
          assert.ok(Math.abs(container.width - expected) < 1, `${path} ${width}px ${container.name} 内容宽度 ${container.width}，预期 ${expected}`);
          assert.ok(Math.abs(container.x - (width - expected) / 2) < 1, `${path} ${width}px ${container.name} 居中`);
        }
      }
    }
  } finally {
    await browser.close();
  }
});
