import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { sanitizeBlogHtml } from '../src/lib/blog-html.mjs';
import { formatBlogChecklists } from '../src/lib/blog-checklist.mjs';
import { pageMarkdown } from '../scripts/agent-markdown.mjs';

test('Markdown 导出保留清单的两种状态', () => {
  const html = sanitizeBlogHtml('<ul><li>[ ] Pending</li><li>[x] Ready</li></ul>');
  const markdown = pageMarkdown(`<main>${html}</main>`, 'https://belaroprecision.com/post/test/');
  assert.match(markdown, /\[ \] Pending/);
  assert.match(markdown, /\[x\] Ready/);
});

const render = source => parseHTML(`<html><body>${sanitizeBlogHtml(source)}</body></html>`).document;

test('清单支持空框、大小写勾选及 Unicode 状态，普通列表不变', () => {
  const document = render('<ul><li>[ ] Pending</li><li>[x] Done</li><li>[X] Reviewed</li><li>☐ Waiting</li><li>☑ Ready</li><li>☒ Confirmed</li><li>Ordinary [x] text</li><li>[x]not a marker</li></ul>');
  assert.deepEqual([...document.querySelectorAll('.blog-checklist-item')].map(item => item.getAttribute('data-checked')), ['false', 'true', 'true', 'false', 'true', 'true']);
  assert.equal(document.querySelector('[data-checked="false"] > span').getAttribute('aria-label'), 'Unchecked');
  assert.equal(document.querySelector('[data-checked="true"] > span').getAttribute('aria-label'), 'Checked');
  assert.equal(document.querySelectorAll('li:not(.blog-checklist-item)').length, 2);
});

test('段落、跨行内节点、中文和嵌套列表保留内容及链接', () => {
  const document = render('<ul><li><p> [<strong>x</strong>]&nbsp;检查 <a href="/quality/">质量</a></p><ul><li>[ ] 子项</li><li>普通子项</li></ul></li><li><em>[ ]</em> 未完成</li></ul>');
  assert.equal(document.querySelectorAll('.blog-checklist-item').length, 3);
  assert.equal(document.querySelector('a').getAttribute('href'), '/quality/');
  assert.match(document.body.textContent, /检查 质量/);
  assert.match(document.body.textContent, /普通子项/);
  const html = document.body.innerHTML;
  formatBlogChecklists(document.body);
  assert.equal(document.body.innerHTML, html, '重复处理不新增方框或丢失内容');
});

test('不识别代码、普通段落或嵌套列表中借用的标记，保留安全边界', () => {
  const document = render('<p>[ ] Paragraph</p><ul><li><code>[x] Code</code></li><li><ul><li>[x] Nested</li></ul></li><li class="blog-checklist-item" data-checked="true"><input checked type="checkbox"><span onclick="bad()">[ ] Safe</span><script>bad()</script></li></ul>');
  assert.equal(document.querySelectorAll('.blog-checklist-item').length, 2);
  assert.equal(document.querySelector('body > ul > li:last-child').getAttribute('data-checked'), 'false');
  assert.equal(document.querySelectorAll('script,input,[onclick]').length, 0);
  assert.equal(document.querySelector('code').textContent, '[x] Code');
});
