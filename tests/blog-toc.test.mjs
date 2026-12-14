import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { collectArticleHeadings, refreshArticleToc } from '../src/lib/blog-toc.mjs';
import { sanitizeBlogHtml } from '../src/lib/blog-html.mjs';

const render = html => parseHTML(`<html><body>${html}</body></html>`).document;

test('目录按正文顺序提取 H2/H3，保留中文、重复标题和内联文字，忽略空标题与其他层级', () => {
  const content = render('<h2>材料 <em>&amp; 工艺</em></h2><h3>公差</h3><h2>公差</h2><h3> </h3><h4>不收录</h4><h2>CNC DFM Guide<span>Design for manufacturing</span></h2>').body;
  const entries = collectArticleHeadings(content);
  assert.deepEqual(entries, [
    { id: 'article-section-1', text: '材料 & 工艺', level: 2 },
    { id: 'article-section-2', text: '公差', level: 3 },
    { id: 'article-section-3', text: '公差', level: 2 },
    { id: 'article-section-5', text: 'CNC DFM Guide Design for manufacturing', level: 2 },
  ]);
  assert.deepEqual(collectArticleHeadings(content), entries, '重复调用不改变锚点');
});

test('目录避让已有锚点，保留有效标题 ID，重复 ID 会重新生成', () => {
  const content = render('<div id="article-section-1"></div><h2>First</h2><h3 id="custom">Second</h3><h2 id="custom">Third</h2>').body;
  assert.deepEqual(collectArticleHeadings(content).map(entry => entry.id), ['article-section-1-2', 'custom', 'article-section-3']);
});

test('浏览器回退生成安全目录且无标题时隐藏，不收录评论标题', () => {
  const document = render('<article><details data-article-toc><ol></ol></details><div data-article-content></div></article><h2>Comments</h2>');
  const article = document.querySelector('article');
  const content = document.querySelector('[data-article-content]');
  refreshArticleToc(article);
  assert.equal(document.querySelector('details').hidden, true);
  content.innerHTML = sanitizeBlogHtml('<h2>&lt;img onerror=alert(1)&gt;</h2><h3>尺寸检查</h3>');
  refreshArticleToc(article);
  assert.equal(document.querySelector('details').hidden, false);
  assert.equal(document.querySelectorAll('ol a').length, 2);
  assert.equal(document.querySelector('ol a').textContent, '<img onerror=alert(1)>');
  assert.equal(document.querySelector('ol img'), null);
  assert.equal(document.querySelector('ol a').getAttribute('href'), '#article-section-1');
  assert.equal(document.querySelector('ol li:last-child').dataset.level, '3');
});

test('浏览器回退同步完整目录与前三项预览，长目录启用渐隐提示', () => {
  const document = render(`
    <article>
      <div data-article-toc hidden>
        <details><nav data-toc-full><ol></ol></nav></details>
        <nav data-toc-preview><ol></ol></nav>
        <aside data-toc-floating><nav><ol></ol></nav></aside>
      </div>
      <div data-article-content>
        <h2>第一节</h2><h3>第二节</h3><h2>第三节</h2><h2>第四节</h2>
      </div>
    </article>
  `);
  const article = document.querySelector('article');
  refreshArticleToc(article);

  assert.equal(document.querySelector('[data-article-toc]').hidden, false);
  assert.deepEqual(
    [...document.querySelectorAll('[data-toc-full] a')].map(link => link.textContent),
    ['第一节', '第二节', '第三节', '第四节'],
  );
  assert.deepEqual(
    [...document.querySelectorAll('[data-toc-preview] a')].map(link => link.textContent),
    ['第一节', '第二节', '第三节'],
  );
  assert.equal(document.querySelector('[data-toc-preview]').classList.contains('has-more'), true);
  assert.deepEqual(
    [...document.querySelectorAll('[data-toc-floating] a')].map(link => link.textContent),
    ['第一节', '第二节', '第三节', '第四节'],
    '浏览器回退同步浮动目录中的全部标题',
  );

  document.querySelector('[data-article-content] h2:last-child').remove();
  refreshArticleToc(article);
  assert.equal(document.querySelector('[data-toc-preview]').classList.contains('has-more'), false);
  assert.equal(document.querySelectorAll('[data-toc-floating] a').length, 3);
});
