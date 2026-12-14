import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const base = JSON.parse(await readFile(new URL('../seed/seed.json', import.meta.url), 'utf8'));
const sections = JSON.parse(await readFile(new URL('../seed/site-content.json', import.meta.url), 'utf8'));
assert.ok(!base.collections.some(collection => collection.slug === 'site_sections'), '基础种子已包含网站区块，请先检查重复定义');
const combined = {
  ...base,
  collections: [...base.collections, ...sections.collections],
  content: { ...base.content, ...sections.content },
};
await writeFile(new URL('../seed/site.json', import.meta.url), JSON.stringify(combined) + '\n');
const rfq = {
  version: base.version,
  collections: base.collections.filter(collection => collection.slug === 'rfq_settings'),
  content: { rfq_settings: base.content.rfq_settings },
};
await writeFile(new URL('../seed/rfq.json', import.meta.url), JSON.stringify(rfq) + '\n');
console.log('已生成完整 EmDash 种子 seed/site.json；未修改数据库。');
