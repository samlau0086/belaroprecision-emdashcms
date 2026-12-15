import { publicPath, snapshotPrefix } from '../src/lib/public-snapshots.mjs';

const noindex = /(?:^|[\s,:])(?:noindex|none)(?=$|[\s,;])/i;

function siteOrigin(site) {
  const url = new URL(site);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('站点地图必须使用正式 HTTPS 根域名');
  }
  return url.origin;
}

function isPublicUrl(url, origin) {
  const path = publicPath(url.pathname);
  return url.origin === origin && !url.username && !url.password && !url.search && !url.hash &&
    path !== null && new URL(path, origin).href === url.href &&
    path !== `${snapshotPrefix}/` && !path.startsWith(`${snapshotPrefix}/`) &&
    !/^\/(?:zh-cn\/)?(?:404\/|blog\/article(?:\/|$))/.test(path);
}

export function sitemapUrl(document, response, path, site) {
  const origin = siteOrigin(site);
  const page = new URL(path, origin);
  if (response.status !== 200 || !isPublicUrl(page, origin)) return null;
  const directives = [response.headers.get('x-robots-tag') || ''];
  for (const meta of document.querySelectorAll('meta[name]')) {
    if (['robots', 'googlebot'].includes(meta.getAttribute('name').toLowerCase())) {
      directives.push(meta.getAttribute('content') || '');
    }
  }
  if (directives.some(value => noindex.test(value))) return null;
  const canonicals = [...document.querySelectorAll('link[rel]')]
    .filter(link => link.getAttribute('rel').toLowerCase().split(/\s+/).includes('canonical'));
  if (canonicals.length !== 1 || !canonicals[0].getAttribute('href')?.trim()) {
    throw new Error(`${path} 必须有且只有一个有效 canonical`);
  }
  let canonical;
  try { canonical = new URL(canonicals[0].getAttribute('href')); } catch {
    throw new Error(`${path} 的 canonical 必须是绝对 URL`);
  }
  // 非规范页可以保留供访客访问，但不能把别名或外站 URL 放进本站地图。
  return isPublicUrl(canonical, origin) && canonical.href === page.href ? canonical.href : null;
}

export function buildSitemap(urls, site) {
  const origin = siteOrigin(site);
  const locations = [...new Set(urls.map(value => {
    const url = new URL(value);
    if (!isPublicUrl(url, origin) || url.href.length >= 2048) throw new Error('站点地图包含非法公开 URL');
    return url.href;
  }))].sort();
  if (locations.length === 0 || locations.length > 50000) throw new Error('站点地图 URL 数量必须在 1 到 50000 之间');
  const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${
    locations.map(url => `  <url><loc>${escape(url)}</loc></url>`).join('\n')
  }\n</urlset>\n`;
  if (Buffer.byteLength(xml, 'utf8') > 50 * 1024 * 1024) throw new Error('站点地图超过 50 MiB，需拆分为索引');
  return { xml, urlCount: locations.length };
}
