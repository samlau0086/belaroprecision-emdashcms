import test from 'node:test';
import assert from 'node:assert/strict';
import { articlePath, blogArticleExcerpt, blogExcerpt, categoryPath, articleBreadcrumbCategory, blogCategories, demoteArticleHeadings, plainText } from '../src/lib/blog-utils.mjs';
import { normalizeBlogLocale, normalizeBlogSlug } from '../src/lib/blog-i18n.mjs';

test('文章与分类保持中英文路由，拒绝非法 slug', () => {
  assert.equal(articlePath('cnc-guide'), '/post/cnc-guide/');
  assert.equal(categoryPath('材料', 'zh-cn'), '/zh-cn/category/%E6%9D%90%E6%96%99/');
  assert.equal(normalizeBlogLocale('en'), 'en-us');
  assert.equal(normalizeBlogLocale('zh-cn'), 'zh-cn');
  assert.equal(normalizeBlogLocale('fr'), null);
  for (const slug of ['../secret', '%2fadmin', '%zz', '']) assert.throws(() => normalizeBlogSlug(slug));
});

test('分类去重且面包屑选择稳定，不修改原数组', () => {
  const categories = [{ databaseId: 'b', name: 'Tools', slug: 'tools' }, { databaseId: 'a', name: 'Materials', slug: 'materials' }];
  assert.equal(articleBreadcrumbCategory(categories), categories[1]);
  assert.equal(categories[0].slug, 'tools');
  assert.equal(articleBreadcrumbCategory([{ name: 'Uncategorized', slug: 'uncategorized' }]), null);
  assert.deepEqual(blogCategories([{ categories: { nodes: categories } }, { categories: { nodes: categories.slice(1) } }, {}]), categories);
});

test('列表摘要移除 HTML 并规范实体和空白', () => {
  assert.equal(plainText('<p>A&nbsp;&amp; B</p>  <b>Guide</b>'), 'A & B Guide');
});

test('文章元描述从可移植正文生成、限制长度并保留显式摘要优先级', () => {
  const content = [{ _type: 'block', children: [{ _type: 'span', text: 'Drawing-based CNC milling' }] }];
  assert.equal(blogExcerpt('', content), 'Drawing-based CNC milling');
  assert.equal(blogExcerpt('<p>Chosen excerpt</p>', content), 'Chosen excerpt');
  assert.ok(blogExcerpt('', [{ _type: 'block', children: [{ text: 'CNC '.repeat(80) }] }]).length <= 158);
});

test('文章元描述跳过正文中重复的文章标题', () => {
  const title = 'CNC Machining Guide';
  const content = [{ _type: 'block', children: [{ text: `${title}: Review tool access and geometry.` }] }];
  assert.equal(blogArticleExcerpt('', content, title), 'Review tool access and geometry.');
});

test('文章正文中的 H1 块降为 H2，保留文章主标题唯一性', () => {
  const blocks = [
    { _type: 'block', style: 'h1', children: [{ text: 'Article title' }] },
    { _type: 'block', style: 'h2', children: [{ text: 'Section title' }] },
  ];
  assert.deepEqual(demoteArticleHeadings(blocks).map(block => block.style), ['h2', 'h2']);
  assert.equal(blocks[0].style, 'h1', '不修改 CMS 原始数据');
});
