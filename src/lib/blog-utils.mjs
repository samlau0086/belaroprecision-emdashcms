import { localizedBlogPath } from './blog-i18n.mjs';

export const articlePath = (slug, locale = 'en-us') => localizedBlogPath('post', slug, locale);
export const categoryPath = (slug, locale = 'en-us') => localizedBlogPath('category', slug, locale);

export function articleBreadcrumbCategory(categories) {
  const sorted = (Array.isArray(categories) ? categories : [])
    .filter(category => typeof category?.name === 'string' && category.name.trim() && typeof category.slug === 'string' && category.slug.trim())
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.slug.localeCompare(b.slug, 'en'));
  const first = sorted[0];
  return first && first.name.trim().toLowerCase() !== 'uncategorized' && first.slug.toLowerCase() !== 'uncategorized' ? first : null;
}

export function blogCategories(posts) {
  return [...new Map(posts.flatMap(post => post.categories?.nodes || []).filter(category => category.slug).map(category => [category.databaseId, category])).values()];
}

export function plainText(value = '') {
  return String(value).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#039;|&apos;/gi, "'").replace(/\s+/g, ' ').trim();
}

function portableTextContent(value) {
  if (typeof value === 'string') return plainText(value);
  if (Array.isArray(value)) return value.map(portableTextContent).filter(Boolean).join(' ');
  if (!value || typeof value !== 'object') return '';
  if (typeof value.text === 'string') return plainText(value.text);
  if (typeof value.content === 'string') return plainText(value.content);
  return Object.entries(value)
    .filter(([key]) => !['_key', '_type', 'marks', 'style', 'level', 'markDefs'].includes(key))
    .map(([, child]) => portableTextContent(child))
    .filter(Boolean)
    .join(' ');
}

export function blogExcerpt(excerpt, content, fallback = '') {
  const text = plainText(excerpt) || portableTextContent(content) || plainText(fallback);
  if (text.length <= 157) return text;
  const shortened = text.slice(0, 157);
  const boundary = shortened.lastIndexOf(' ');
  return `${shortened.slice(0, boundary > 100 ? boundary : 157).trimEnd()}…`;
}

export function blogArticleExcerpt(excerpt, content, title, fallback = '') {
  const titleText = plainText(title);
  let contentText = portableTextContent(content);
  if (titleText && contentText.toLocaleLowerCase().startsWith(titleText.toLocaleLowerCase())) {
    contentText = contentText.slice(titleText.length).replace(/^[\s:：.。!?！？—-]+/, '');
  }
  return blogExcerpt(excerpt, contentText, fallback);
}

export function demoteArticleHeadings(blocks) {
  if (!Array.isArray(blocks)) return blocks;
  return blocks.map(block => block?._type === 'block' && block.style === 'h1'
    ? { ...block, style: 'h2' }
    : block);
}
