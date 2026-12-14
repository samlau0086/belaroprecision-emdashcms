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
