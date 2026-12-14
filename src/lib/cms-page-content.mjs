import { createHash } from 'node:crypto';
import { parseHTML } from 'linkedom';

export const CMS_COLLECTION = 'site_sections';
export const TEXTS_PER_SECTION = 30;
const excluded = 'script,style,noscript,svg,code,pre,textarea,select,option,[data-cms-native],[data-emdash-ref],[data-cms-ignore],[data-year]';
const digest = value => createHash('sha256').update(value).digest('hex').slice(0, 16);

export function contentPagePath(pathname) {
  return pathname.replace(/\/?$/, '/');
}

function nodePath(element, root) {
  const parts = [];
  for (let current = element; current && current !== root; current = current.parentElement) {
    const siblings = [...(current.parentElement?.children ?? [])].filter(item => !item.matches('script,style,link,meta'));
    parts.unshift(`${current.localName}:${siblings.indexOf(current)}`);
  }
  return parts.join('/');
}

// 用模板中的节点位置及原文识别字段，模板改动时退回源码，避免把旧译文套到其他位置。
export function inspectPageContent(html, pathname) {
  const { document } = parseHTML(`<html><head></head><body>${html}</body></html>`);
  const root = document.body;
  // Astro 会转义撇号等字符，先统一序列化，保持迁移抓取与 SSR 的文本节点边界一致。
  root.innerHTML = root.innerHTML;
  const pagePath = contentPagePath(pathname);
  const groups = new Map();
  const nodes = [];
  const walker = document.createTreeWalker(root, 4);
  let node;
  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    const text = node.data.trim();
    if (!parent || parent.closest(excluded) || !text || !/[\p{L}\p{N}]/u.test(text)) continue;
    const region = parent.closest('header,footer,main section,main article,main') ?? root;
    const key = nodePath(region, root) || 'page';
    const group = groups.get(key) ?? { region, texts: [] };
    const textSiblings = [...parent.childNodes].filter(child => child.nodeType === 3 && child.data.trim());
    group.texts.push({ node, text, path: `${nodePath(parent, root)}:${textSiblings.indexOf(node)}` });
    groups.set(key, group);
  }
  const sections = [];
  for (const [key, group] of groups) {
    for (let offset = 0; offset < group.texts.length; offset += TEXTS_PER_SECTION) {
      const chunk = group.texts.slice(offset, offset + TEXTS_PER_SECTION);
      const slug = `s-${digest(`${pagePath}|${key}|${offset}`)}`;
      const data = { title: `${pagePath} · ${chunk[0].text.slice(0, 65)}`, page_path: pagePath };
      chunk.forEach((item, index) => {
        const field = `text_${String(index + 1).padStart(2, '0')}`;
        data[field] = item.text;
        nodes.push({ ...item, slug, field, signature: digest(`${item.path}|${item.text}`), kind: 'text' });
      });
      sections.push({ id: slug, slug, status: 'published', data });
    }
  }
  for (const image of root.querySelectorAll('img')) {
    if (image.closest(excluded)) continue;
    const src = image.getAttribute('src');
    if (!src || !/^(?:\/(?!\/)|https:\/\/)/.test(src)) continue;
    const path = nodePath(image, root);
    const slug = `i-${digest(`${pagePath}|${path}`)}`;
    sections.push({
      id: slug, slug, status: 'published',
      data: {
        title: `${pagePath} · 图片 · ${(image.getAttribute('alt') || path).slice(0, 60)}`,
        page_path: pagePath,
        source_image: src,
        image: { $media: { url: src, alt: image.getAttribute('alt') || '' } },
      },
    });
    nodes.push({ node: image, slug, field: 'image', signature: digest(`${path}|${image.getAttribute('alt') || ''}`), kind: 'image', src });
  }
  return { document, root, sections, nodes };
}

export function sectionSchema() {
  return {
    slug: CMS_COLLECTION,
    label: '网站区块',
    labelSingular: '区块',
    supports: ['drafts', 'revisions', 'preview'],
    fields: [
      { slug: 'title', label: '页面与区块标识', type: 'string', required: true },
      { slug: 'page_path', label: '所属页面路径', type: 'string', required: true },
      ...Array.from({ length: TEXTS_PER_SECTION }, (_, index) => ({
        slug: `text_${String(index + 1).padStart(2, '0')}`,
        label: `文案 ${String(index + 1).padStart(2, '0')}（建议在前台点选编辑）`,
        type: 'text',
      })),
      { slug: 'image', label: '图片', type: 'image' },
      { slug: 'source_image', label: '迁移时原图地址（请保留）', type: 'string' },
    ],
  };
}

export function renderCmsContent(inspected, entries, bindings) {
  const bySlug = new Map(entries.map(entry => [entry.data.slug ?? entry.id, entry]));
  for (const target of inspected.nodes) {
    if (bindings[`${target.slug}.${target.field}`] !== target.signature) continue;
    const entry = bySlug.get(target.slug);
    if (!entry) continue;
    const annotation = entry.edit?.[target.field]?.['data-emdash-ref'];
    if (target.kind === 'text') {
      const value = entry.data[target.field];
      if (typeof value !== 'string') continue;
      const whitespace = target.node.data.match(/^(\s*)[\s\S]*?(\s*)$/);
      target.node.data = `${whitespace?.[1] ?? ''}${value}${whitespace?.[2] ?? ''}`;
      if (annotation) {
        const parent = target.node.parentElement;
        const elementChildren = [...parent.children];
        const nonemptyText = [...parent.childNodes].filter(child => child.nodeType === 3 && child.data.trim());
        if (!elementChildren.length && nonemptyText.length === 1) {
          parent.setAttribute('data-emdash-ref', annotation);
        } else {
          const span = inspected.document.createElement('span');
          span.setAttribute('data-emdash-ref', annotation);
          parent.replaceChild(span, target.node);
          span.appendChild(target.node);
        }
      }
    } else {
      const image = entry.data.image;
      const src = image?.src;
      if (typeof src === 'string' && /^(?:\/(?!\/)|https:\/\/)/.test(src)) {
        // 原图未更换时保留 Astro 的响应式图片；更换媒体后移除旧 srcset。
        if (src !== entry.data.source_image) {
          target.node.setAttribute('src', src);
          target.node.removeAttribute('srcset');
          for (const source of target.node.closest('picture')?.querySelectorAll('source') ?? []) source.remove();
        }
        if (typeof image.alt === 'string') target.node.setAttribute('alt', image.alt);
      }
      if (annotation) target.node.setAttribute('data-emdash-ref', annotation);
    }
  }
  return inspected.root.innerHTML;
}
