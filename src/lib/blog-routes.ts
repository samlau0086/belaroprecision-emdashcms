import { getEmDashCollection, getEmDashEntry, getTranslations } from 'emdash';
import { blogIndexPath, blogLocales, localizedBlogPath } from './blog-i18n.mjs';
import { plainText } from './blog-utils.mjs';

type EmDashPost = Awaited<ReturnType<typeof getEmDashCollection>>['entries'][number];

function toBlogPost(entry: EmDashPost, locale: string) {
  const image = entry.data.featured_image as { src?: string; alt?: string } | null;
  const category = typeof entry.data.category === 'string' ? entry.data.category.trim() : '';
  const terms = entry.data.terms?.wp_category;
  const categories = terms?.length ? terms.map(term => ({ name: plainText(term.label), slug: decodeURIComponent(term.slug), databaseId: term.id }))
    : category ? [{ name: category, slug: category.toLowerCase().replace(/\s+/g, '-'), databaseId: category }] : [];
  return {
    ...entry,
    databaseId: entry.data.id,
    slug: entry.id.split('/').at(-1) || entry.id,
    locale,
    title: entry.data.title,
    excerpt: entry.data.excerpt || '',
    content: entry.data.content,
    date: entry.data.source_published_at || entry.data.publishedAt || entry.data.createdAt,
    edit: entry.edit,
    featuredImage: { node: image ? { ...image, sourceUrl: image.src, altText: image.alt || '' } : null },
    categories: { nodes: categories },
    translations: [],
  };
}

export async function blogPageProps(locale: string) {
  const results = await Promise.all(['en', 'zh-cn'].map(language =>
    getEmDashCollection('posts', {
      locale: language,
      status: 'published',
      limit: 100,
      orderBy: { published_at: 'desc' },
    })));
  for (const result of results) if (result.error) throw result.error;
  const entries = results.flatMap(result => result.entries);
  const allPosts = entries.flatMap(entry => {
    const language = entry.data.language === 'zh-cn' ? 'zh-cn' : 'en-us';
    return blogLocales.includes(language) ? [toBlogPost(entry, language)] : [];
  });
  const posts = allPosts.filter(post => post.locale === locale)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  return {
    posts,
    allPosts,
    alternates: blogLocales
      .filter(code => allPosts.some(post => post.locale === code))
      .map(code => ({ locale: code, href: blogIndexPath(code) })),
  };
}

export async function blogPostProps(slug: string, locale: string) {
  const { entry, error } = await getEmDashEntry('posts', slug, { locale: locale === 'zh-cn' ? 'zh-cn' : 'en' });
  if (error) throw error;
  if (!entry || entry.data.language && entry.data.language !== (locale === 'zh-cn' ? 'zh-cn' : 'en')) return { post: null, locale };
  const translated = await getTranslations('posts', entry.data.id);
  if (translated.error) throw translated.error;
  const alternates = translated.translations
    .filter(item => item.status === 'published' && item.slug && ['en', 'zh-cn'].includes(item.locale))
    .map(item => ({
      locale: item.locale === 'en' ? 'en-us' : 'zh-cn',
      href: localizedBlogPath('post', item.slug!, item.locale === 'en' ? 'en-us' : 'zh-cn'),
    }));
  return { post: toBlogPost(entry, locale), locale, alternates };
}

export function categoryPathForBlog(slug: string, locale: string) {
  return localizedBlogPath('category', slug, locale);
}
