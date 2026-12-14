import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseHTML } from 'linkedom';
import { siteBusinessPaths, chinesePath } from '../src/lib/site-paths.mjs';

const origin = process.env.CMS_TEST_URL || 'http://localhost:4321';
const bindings = JSON.parse(await readFile(new URL('../src/data/cms-content-bindings.json', import.meta.url), 'utf8'));
const seed = JSON.parse(await readFile(new URL('../seed/site-content.json', import.meta.url), 'utf8'));
// 只在本机开发服务使用官方开发认证，不修改管理员配置。
const local = ['localhost', '127.0.0.1'].includes(new URL(origin).hostname);
let cookie = '';
if (local && process.env.CMS_TEST_PUBLIC_ONLY !== '1') {
  const auth = await fetch(new URL('/_emdash/api/auth/dev-bypass', origin), { redirect: 'manual' });
  if (auth.ok) cookie = auth.headers.getSetCookie().map(value => value.split(';')[0]).join('; ') + '; emdash-edit-mode=true';
}
let total = 0;
for (const pathname of [...siteBusinessPaths, ...siteBusinessPaths.map(chinesePath)]) {
  const response = await fetch(new URL(pathname, origin));
  assert.equal(response.status, 200, pathname);
  const { document } = parseHTML(await response.text());
  assert.ok(document.querySelector('main h1')?.textContent.trim(), `${pathname} 缺少正文`);
  assert.equal(document.querySelectorAll('[data-emdash-ref]').length, 0, `${pathname} 访客不可带编辑标记`);
  const expected = seed.content.site_sections.filter(entry => entry.data.page_path === pathname)
    .reduce((sum, entry) => sum + Object.keys(entry.data).filter(key => /^text_\d+$/.test(key) || key === 'image')
      .filter(key => bindings[`${entry.slug}.${key}`]).length, 0);
  if (cookie) {
    const edit = await fetch(new URL(pathname, origin), { headers: { cookie } });
    assert.equal(edit.status, 200, `${pathname} 编辑模式`);
    const editDocument = parseHTML(await edit.text()).document;
    assert.ok(editDocument.querySelector('#emdash-toolbar'), `${pathname} 缺少原生工具栏`);
    const refs = [...editDocument.querySelectorAll('[data-cms-page] [data-emdash-ref]')];
    const migrated = refs.filter(element => JSON.parse(element.getAttribute('data-emdash-ref')).collection === 'site_sections');
    assert.equal(migrated.length, expected, `${pathname} 编辑字段缺失`);
    total += migrated.length;
  }
  console.log(`${pathname}：${expected} 个迁移字段通过${cookie ? '，原生编辑标记齐全' : ''}`);
}
console.log(`42 页通过；已验证 ${total} 个原生编辑标记。此命令未修改内容。`);
