import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { inspectPageContent, renderCmsContent } from '../src/lib/cms-page-content.mjs';

const source = '<header><a href="/">Home</a></header><main><section><h1>Made <em>precisely</em>.</h1><p>Safe text</p><picture><source srcset="/old.webp 2x"><img src="/old.webp" srcset="/old.webp 2x" alt="Part"></picture><form><label>Name<input name="name" placeholder="Your name"></label><select name="service"><option value="milling">Milling</option></select></form><script>window.example = "unchanged";</script></section></main>';
function fixture(html = source) {
  const inspected = inspectPageContent(html, '/about/');
  const bindings = Object.fromEntries(inspected.nodes.map(node => [`${node.slug}.${node.field}`, node.signature]));
  const entries = inspected.sections.map(section => ({
    id: section.slug,
    data: { ...section.data, slug: section.slug, image: section.data.image ? { src: '/old.webp', alt: 'Part' } : undefined },
    edit: new Proxy({}, { get: (_, field) => ({ 'data-emdash-ref': JSON.stringify({ collection: 'site_sections', id: section.slug, field }) }) }),
  }));
  return { inspected, bindings, entries };
}

test('区块绑定保留混合标题、链接、表单值和脚本，文案按纯文本输出', () => {
  const { inspected, bindings, entries } = fixture();
  const target = inspected.nodes.find(node => node.text === 'Safe text');
  entries.find(entry => entry.id === target.slug).data[target.field] = '<img src=x onerror=alert(1)>';
  const { document } = parseHTML(renderCmsContent(inspected, entries, bindings));
  assert.equal(document.querySelector('h1').textContent, 'Made precisely.');
  assert.equal(document.querySelector('h1 em').textContent, 'precisely');
  assert.ok(document.querySelector('h1 em[data-emdash-ref]'));
  assert.equal(document.querySelector('p').textContent, '<img src=x onerror=alert(1)>');
  assert.equal(document.querySelectorAll('img').length, 1);
  assert.equal(document.querySelector('a').getAttribute('href'), '/');
  assert.equal(document.querySelector('option').getAttribute('value'), 'milling');
  assert.equal(document.querySelector('script').textContent, 'window.example = "unchanged";');
});

test('模板内容变动时拒绝错配，无编辑权限时不生成额外 span', () => {
  const { bindings, entries } = fixture();
  entries.forEach(entry => { entry.edit = undefined; });
  const html = renderCmsContent(inspectPageContent(source, '/about/'), entries, bindings);
  assert.doesNotMatch(html, /data-emdash-ref|<span/);
  const changed = inspectPageContent(source.replace('Safe text', 'New template text'), '/about/');
  const target = changed.nodes.find(node => node.text === 'New template text');
  entries.find(entry => entry.id === target.slug).data[target.field] = 'Stale content';
  assert.match(renderCmsContent(changed, entries, bindings), /New template text/);
  assert.equal(renderCmsContent(inspectPageContent(source, '/about/'), entries, {}), source);
});

test('原图保留响应式资源，更换图片后清除旧 srcset 和 source', () => {
  const { inspected, bindings, entries } = fixture();
  const original = parseHTML(renderCmsContent(inspected, entries, bindings)).document;
  assert.ok(original.querySelector('source'));
  assert.equal(original.querySelector('img').getAttribute('srcset'), '/old.webp 2x');
  const next = fixture();
  const imageEntry = next.entries.find(entry => entry.data.image);
  imageEntry.data.image = { src: '/new.webp', alt: 'New part' };
  const updated = parseHTML(renderCmsContent(next.inspected, next.entries, next.bindings)).document;
  assert.equal(updated.querySelector('source'), null);
  assert.equal(updated.querySelector('img').getAttribute('src'), '/new.webp');
  assert.equal(updated.querySelector('img').getAttribute('alt'), 'New part');
  assert.equal(updated.querySelector('img').hasAttribute('srcset'), false);
});

test('忽略开发期元数据节点，原生 CMS 字段不会被重复迁移', () => {
  const a = inspectPageContent(source, '/about/');
  const b = inspectPageContent(source.replace('<main>', '<style>.x{}</style><main>'), '/about/');
  assert.deepEqual(a.nodes.map(node => [node.slug, node.field, node.signature]), b.nodes.map(node => [node.slug, node.field, node.signature]));
  const native = inspectPageContent('<main><h1 data-cms-native>Native</h1><p data-year>2026</p><p>Editable</p></main>', '/');
  assert.deepEqual(native.nodes.map(node => node.text), ['Editable']);
});

test('Astro 转义字符和抓取后的 HTML 使用相同字段位置', () => {
  const template = '<main><section><p>Bao&#39;an &amp; Shenzhen</p><p>Next field</p></section></main>';
  const serialized = parseHTML(template).document.toString();
  const a = inspectPageContent(template, '/about/');
  const b = inspectPageContent(serialized, '/about/');
  assert.deepEqual(a.nodes.map(node => [node.field, node.signature]), b.nodes.map(node => [node.field, node.signature]));
  const migration = inspectPageContent('<html><body><main>Text</main></body></html>', '/');
  assert.ok(migration.nodes.length);
});
