import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { parseHTML } from 'linkedom';

const sourceRoot = process.argv[2] || '.tmp-i18n-build';
const outputFile = process.argv[3] || 'src/data/site-zh-cn.generated.json';
const businessPaths = [
  '', 'about', 'contact', 'industries', 'machined-parts', 'quality', 'services',
  'services/cnc-machining', 'services/cnc-milling', 'services/cnc-turning',
  'services/secondary-processes', 'services/production',
  'materials/aluminum-cnc-machining', 'materials/stainless-steel-cnc-machining',
  'materials/brass-cnc-machining', 'materials/carbon-alloy-steel-cnc-machining',
  'materials/titanium-cnc-machining', 'materials/engineering-plastics-cnc-machining',
  'privacy-policy', 'cookie-policy', 'terms-of-use',
];
const translatedAttributes = ['title', 'alt', 'aria-label', 'placeholder'];
const ignoredTags = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'PATH', 'CODE']);
const ignoredExact = new Set(['BELARO', 'PRECISION', 'Belaro Precision', 'sales@belaroprecision.com']);

function isTranslatable(value) {
  const text = value.trim();
  return text.length > 1 && /[A-Za-z]/.test(text) && !ignoredExact.has(text) && !/^https?:|^\+?\d[\d\s-]*$/.test(text);
}

function collect(document, values) {
  document.normalize();
  const walker = document.createTreeWalker(document, 4);
  let node;
  while ((node = walker.nextNode())) {
    if (!ignoredTags.has(node.parentElement?.tagName) && isTranslatable(node.data)) values.add(node.data.trim());
  }
  for (const element of document.querySelectorAll('*')) {
    if (ignoredTags.has(element.tagName)) continue;
    for (const attribute of translatedAttributes) {
      const value = element.getAttribute(attribute);
      if (value && isTranslatable(value)) values.add(value.trim());
    }
  }
  const title = document.querySelector('title')?.textContent;
  if (title && isTranslatable(title)) values.add(title.trim());
  for (const selector of ['meta[name="description"]', 'meta[property="og:title"]', 'meta[property="og:description"]']) {
    const value = document.querySelector(selector)?.getAttribute('content');
    if (value && isTranslatable(value)) values.add(value.trim());
  }
}

function escapeHtml(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function runPowerShell(markupChunks) {
  return new Promise((resolve, reject) => {
    const child = spawn('pwsh', ['-NoProfile', '-File', 'scripts/translate-site-zh.ps1'], { cwd: process.cwd() });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', data => { stdout += data; });
    child.stderr.on('data', data => { stderr += data; });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve(JSON.parse(stdout)) : reject(new Error(stderr || `PowerShell 退出码 ${code}`)));
    child.stdin.end(JSON.stringify(markupChunks));
  });
}

function parseTranslatedChunk(entries, translated) {
  const { document } = parseHTML(`<body>${translated}</body>`);
  return entries.map(([index, source]) => {
    const target = document.querySelector(`[data-i="${index}"]`)?.textContent?.trim();
    if (!target) throw new Error(`缺少翻译结果：${source}`);
    return [source, target];
  });
}

const values = new Set();
for (const route of businessPaths) {
  const html = await readFile(join(sourceRoot, route, 'index.html'), 'utf8');
  collect(parseHTML(html).document, values);
}

const entries = [...values].sort((a, b) => a.localeCompare(b));
const chunks = [];
let chunk = [];
let length = 0;
for (const [index, value] of entries.entries()) {
  const nextLength = value.length + 40;
  if (chunk.length && length + nextLength > 900) { chunks.push(chunk); chunk = []; length = 0; }
  chunk.push([index, value]);
  length += nextLength;
}
if (chunk.length) chunks.push(chunk);

const dictionary = {};
const markupChunks = chunks.map(entries => entries.map(([index, value]) => `<p data-i="${index}">${escapeHtml(value)}</p>`).join(''));
const translatedChunks = await runPowerShell(markupChunks);
for (let index = 0; index < chunks.length; index += 1) {
  const pairs = parseTranslatedChunk(chunks[index], translatedChunks[index]);
  for (const [source, target] of pairs) dictionary[source] = target;
  process.stdout.write(`已翻译 ${index + 1}/${chunks.length} 批\n`);
}

await writeFile(outputFile, `${JSON.stringify(dictionary, null, 2)}\n`, 'utf8');
console.log(`已写入 ${outputFile}，共 ${entries.length} 条。`);
