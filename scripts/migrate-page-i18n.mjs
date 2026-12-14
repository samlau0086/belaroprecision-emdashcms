import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { parse } from '@astrojs/compiler';

const projectRoot = process.cwd();
const shouldWrite = process.argv.includes('--write');
const chineseDictionary = JSON.parse(
  fs.readFileSync(path.join(projectRoot, 'src/data/site-zh-cn.generated.json'), 'utf8'),
);

const pageTargets = [
  ['src/pages/index.astro', 'home'],
  ['src/pages/about/index.astro', 'about'],
  ['src/pages/contact/index.astro', 'contact'],
  ['src/pages/industries/index.astro', 'industries'],
  ['src/pages/machined-parts/index.astro', 'machined-parts'],
  ['src/pages/quality/index.astro', 'quality'],
  ['src/pages/services/index.astro', 'services/index'],
  ['src/pages/services/cnc-machining/index.astro', 'services/cnc-machining'],
  ['src/pages/services/cnc-milling/index.astro', 'services/cnc-milling'],
  ['src/pages/services/cnc-turning/index.astro', 'services/cnc-turning'],
  ['src/pages/services/secondary-processes/index.astro', 'services/secondary-processes'],
  ['src/pages/services/production/index.astro', 'services/production'],
  ['src/pages/materials/aluminum-cnc-machining/index.astro', 'materials/aluminum-cnc-machining'],
  ['src/pages/materials/stainless-steel-cnc-machining/index.astro', 'materials/stainless-steel-cnc-machining'],
  ['src/pages/materials/brass-cnc-machining/index.astro', 'materials/brass-cnc-machining'],
  ['src/pages/materials/carbon-alloy-steel-cnc-machining/index.astro', 'materials/carbon-alloy-steel-cnc-machining'],
  ['src/pages/privacy-policy/index.astro', 'privacy-policy'],
  ['src/pages/cookie-policy/index.astro', 'cookie-policy'],
  ['src/pages/terms-of-use/index.astro', 'terms-of-use'],
];

const commonTargets = [
  'src/components/Header.astro',
  'src/components/Footer.astro',
  'src/components/HeroSlider.astro',
  'src/components/RfqSection.astro',
  'src/components/RfqForm.astro',
  'src/components/CountrySelect.astro',
  'src/components/PhoneField.astro',
  'src/components/MaterialSelect.astro',
  'src/components/SearchDropdown.astro',
  'src/components/SecondaryProcessSupport.astro',
  'src/components/BackToTop.astro',
  'src/components/WhatsAppFloat.astro',
  'src/components/AdAttribution.astro',
  'src/layouts/LegalLayout.astro',
];

const messages = new Map();
const missingTranslations = new Set();

function slug(value) {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 54) || 'text';
}

function setNested(object, key, value) {
  const segments = key.split('.');
  let target = object;
  for (const segment of segments.slice(0, -1)) {
    target[segment] ??= {};
    target = target[segment];
  }
  target[segments.at(-1)] = value;
}

function decodeHtmlEntities(value) {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&nbsp;', '\u00a0');
}

function register(namespace, key, english) {
  english = decodeHtmlEntities(english);
  const entry = messages.get(namespace) ?? { en: {}, zh: {} };
  messages.set(namespace, entry);
  setNested(entry.en, key, english);
  const translated = chineseDictionary[english];
  if (typeof translated === 'string' && translated.trim()) {
    setNested(entry.zh, key, translated);
  } else {
    setNested(entry.zh, key, english);
    if (/[A-Za-z]{3}/.test(english)) missingTranslations.add(`${namespace}:${key} = ${english}`);
  }
}

function applyReplacements(source, replacements) {
  return [...replacements]
    .sort((a, b) => b.start - a.start)
    .reduce((result, item) => result.slice(0, item.start) + item.value + result.slice(item.end), source);
}

function isVisibleText(value) {
  const text = value.trim();
  return text.length > 1 && /[A-Za-z]/.test(text) && !/^[\w.-]+\.(webp|png|jpg|jpeg|svg|pdf)$/i.test(text);
}

function findSectionLabel(ancestors) {
  const section = [...ancestors].reverse().find(node => node.type === 'element' && node.name === 'section');
  if (!section) return 'page';
  const id = section.attributes?.find(attribute => attribute.name === 'id' && attribute.kind === 'quoted')?.value;
  if (id) return slug(id);
  const classes = section.attributes?.find(attribute => attribute.name === 'class' && attribute.kind === 'quoted')?.value;
  return slug(classes?.split(/\s+/).find(value => !['section', 'section-soft'].includes(value)) ?? 'section');
}

function uniqueKey(base, counters) {
  const count = (counters.get(base) ?? 0) + 1;
  counters.set(base, count);
  return `${base}_${count}`;
}

function collectTemplateChanges(ast, source, namespace, prefix, replacements) {
  const counters = new Map();
  const lineStarts = [0];
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === '\n') lineStarts.push(index + 1);
  }
  const positionOffset = position => lineStarts[position.line - 1] + position.column - 1;
  const translatableAttributes = new Set([
    'title', 'description', 'alt', 'aria-label', 'placeholder', 'eyebrow', 'text', 'label', 'imageAlt',
  ]);

  function walk(node, ancestors = []) {
    if (!node || typeof node !== 'object') return;
    const insideExcluded = ancestors.some(parent =>
      parent.type === 'element' && ['style', 'script', 'svg', 'code', 'pre', 'textarea'].includes(parent.name),
    );
    const hidden = ancestors.some(parent =>
      parent.attributes?.some(attribute => attribute.name === 'aria-hidden' && attribute.value === 'true'),
    );
    const section = findSectionLabel(ancestors);

    if (node.type === 'text' && !insideExcluded && !hidden && isVisibleText(node.value)) {
      const start = node.position?.start ? positionOffset(node.position.start) : undefined;
      const end = node.position?.end ? positionOffset(node.position.end) : undefined;
      if (Number.isInteger(start) && Number.isInteger(end) && source[start - 1] !== '{') {
        const raw = source.slice(start, end);
        if (raw === node.value) {
          const english = node.value.trim();
          const parent = ancestors.at(-1);
          const tag = slug(parent?.name ?? 'text');
          const key = uniqueKey(`${prefix}content.${section}.${tag}`, counters);
          register(namespace, key, english);
          const leading = node.value.match(/^\s*/)?.[0] ?? '';
          const trailing = node.value.match(/\s*$/)?.[0] ?? '';
          replacements.push({ start, end, value: `${leading}{t('${key}')}${trailing}` });
        }
      }
    }

    if ((node.type === 'element' || node.type === 'component') && !insideExcluded) {
      for (const attribute of node.attributes ?? []) {
        const start = attribute.position?.start ? positionOffset(attribute.position.start) : undefined;
        if (!Number.isInteger(start) || attribute.kind !== 'quoted') continue;
        const marker = `${attribute.name}=`;
        const fullStart = source.lastIndexOf(marker, start);
        if (fullStart < 0 || start - fullStart > attribute.name.length + 2) continue;
        const fullEnd = fullStart + marker.length + attribute.raw.length;
        if (translatableAttributes.has(attribute.name) && isVisibleText(attribute.value)) {
          const owner = slug(node.name ?? 'element');
          const key = uniqueKey(`${prefix}content.${section}.${owner}.${slug(attribute.name)}`, counters);
          register(namespace, key, attribute.value);
          replacements.push({ start: fullStart, end: fullEnd, value: `${attribute.name}={t('${key}')}` });
        } else if (attribute.name === 'href' && attribute.value.startsWith('/')) {
          replacements.push({ start: fullStart, end: fullEnd, value: `href={pageHref('${attribute.value}')}` });
        }
      }
    }

    for (const child of node.children ?? []) walk(child, [...ancestors, node]);
  }

  walk(ast);
}

function collectFrontmatterChanges(source, namespace, prefix, replacements) {
  const openingEnd = source.indexOf('\n', 3) + 1;
  const closingStart = source.indexOf('\n---', openingEnd);
  if (openingEnd <= 0 || closingStart < 0) return { insertOffset: null };
  const frontmatter = source.slice(openingEnd, closingStart);
  const syntax = ts.createSourceFile('page.ts', frontmatter, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const counters = new Map();
  let lastImportEnd = 0;

  for (const statement of syntax.statements) {
    if (ts.isImportDeclaration(statement)) lastImportEnd = statement.end;
  }

  function visit(node, pathSegments = []) {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const parent = node.parent;
      const propertyName = ts.isPropertyAssignment(parent) && parent.initializer === node
        ? parent.name.getText(syntax).replace(/^['"]|['"]$/g, '')
        : '';
      const excludedProperties = new Set(['href', 'id', 'slug', 'name', 'image', 'imageName', 'position', 'code', 'value', 'process']);
      if (!excludedProperties.has(propertyName) && isVisibleText(node.text) && chineseDictionary[node.text]) {
        const base = `${prefix}data.${pathSegments.map(slug).filter(Boolean).join('.') || 'copy'}.${slug(propertyName || 'text')}`;
        const key = uniqueKey(base, counters);
        register(namespace, key, node.text);
        replacements.push({
          start: openingEnd + node.getStart(syntax),
          end: openingEnd + node.end,
          value: `t('${key}')`,
        });
      }
      return;
    }

    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      ts.forEachChild(node, child => visit(child, [...pathSegments, node.name.text]));
      return;
    }
    if (ts.isArrayLiteralExpression(node)) {
      node.elements.forEach((child, index) => visit(child, [...pathSegments, String(index)]));
      return;
    }
    if (ts.isPropertyAssignment(node)) {
      visit(node.initializer, [...pathSegments, node.name.getText(syntax).replace(/^['"]|['"]$/g, '')]);
      return;
    }
    ts.forEachChild(node, child => visit(child, pathSegments));
  }

  syntax.statements.forEach(statement => visit(statement));
  return { insertOffset: openingEnd + lastImportEnd };
}

async function migrateFile(relativeFile, namespace, prefix = '') {
  const file = path.join(projectRoot, relativeFile);
  let source = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  if (source.includes("createPageI18n(Astro.url.pathname")) return;
  const replacements = [];
  const { ast } = await parse(source, { position: true });
  const { insertOffset } = collectFrontmatterChanges(source, namespace, prefix, replacements);
  collectTemplateChanges(ast, source, namespace, prefix, replacements);

  const importPath = path
    .relative(path.dirname(file), path.join(projectRoot, 'src/lib/page-i18n'))
    .replaceAll('\\', '/')
    .replace(/^(?!\.)/, './');
  const setup = `\nimport { createPageI18n } from '${importPath}';\nconst { t, href: pageHref } = createPageI18n(Astro.url.pathname, '${namespace}');`;
  if (insertOffset === null) {
    replacements.push({ start: 0, end: 0, value: `---${setup}\n---\n` });
  } else {
    replacements.push({ start: insertOffset, end: insertOffset, value: setup });
  }
  source = applyReplacements(source, replacements);

  if (shouldWrite) fs.writeFileSync(file, source);
  console.log(`${shouldWrite ? 'updated' : 'preview'} ${relativeFile}: ${replacements.length - 1} replacements`);
}

for (const [file, namespace] of pageTargets) await migrateFile(file, namespace);
for (const file of commonTargets) {
  const prefix = `${slug(path.basename(file, path.extname(file)))}.`;
  await migrateFile(file, 'common', prefix);
}

for (const [namespace, entry] of messages) {
  for (const locale of ['en', 'zh']) {
    const localeFolder = locale === 'zh' ? 'zh-cn' : 'en';
    const file = path.join(projectRoot, 'src/locales', localeFolder, `${namespace}.json`);
    if (shouldWrite) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `${JSON.stringify(entry[locale], null, 2)}\n`);
    }
  }
}

console.log(`missing translations: ${missingTranslations.size}`);
for (const value of [...missingTranslations].slice(0, 100)) console.log(`  ${value}`);
if (missingTranslations.size > 100) console.log(`  ... ${missingTranslations.size - 100} more`);
