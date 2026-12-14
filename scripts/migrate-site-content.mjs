import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { inspectPageContent, sectionSchema, CMS_COLLECTION } from '../src/lib/cms-page-content.mjs';
import { siteBusinessPaths, chinesePath } from '../src/lib/site-paths.mjs';
import { parseHTML } from 'linkedom';

const origin = process.env.CMS_MIGRATION_URL || 'http://localhost:4321';
const target = resolve('seed/site-content.json');
const bindingTarget = resolve('seed/site-content-bindings.json');
try {
  await access(target);
  throw new Error('迁移包已存在。请使用原包重复执行 EmDash seed，不要从已编辑页面重新生成迁移包。');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const entries = [];
const bindings = {};
for (const pathname of [...siteBusinessPaths, ...siteBusinessPaths.map(chinesePath)]) {
  const response = await fetch(new URL(pathname, origin));
  if (!response.ok) throw new Error(`${pathname}: HTTP ${response.status}，已停止，尚未写入迁移包`);
  const html = await response.text();
  const { document } = parseHTML(html);
  const inspected = inspectPageContent((document.querySelector('[data-cms-page]') ?? document.body).innerHTML, pathname);
  if (!document.querySelector('main h1') || inspected.nodes.length < 20) {
    throw new Error(`${pathname}: 页面为空或缺少主标题，已停止，尚未写入迁移包`);
  }
  entries.push(...inspected.sections);
  for (const node of inspected.nodes) bindings[`${node.slug}.${node.field}`] = node.signature;
  console.log(`${pathname}: ${inspected.sections.length} 个区块，${inspected.nodes.length} 个字段`);
}
await mkdir(resolve('seed'), { recursive: true });
await writeFile(target, JSON.stringify({
  version: '1',
  meta: { name: 'Belaro Precision 全站内容', description: '按页面区块保存的中英文文案与图片' },
  collections: [sectionSchema()],
  content: { [CMS_COLLECTION]: entries },
}, null, 2) + '\n');
await writeFile(bindingTarget, JSON.stringify(bindings, null, 2) + '\n');
console.log(`已生成 ${entries.length} 条区块记录。此命令未修改数据库；下一步执行 emdash seed --validate。`);
