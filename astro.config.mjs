import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import emdash, { local } from 'emdash/astro';
import { sqlite } from 'emdash/db';
import { d1, r2 } from '@emdash-cms/cloudflare';
import resend from 'emdash-resend-email';
import { analyticsPlugin } from '@moorage/plugin-analytics';
import { googleSettingsSchema } from './src/plugins/google-services.mjs';
import { rfqAdmin } from './src/plugins/rfq-admin-config.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { buildMarkdown } from './scripts/agent-markdown.mjs';
import { parseHTML } from 'linkedom';
import siteTranslations from './src/data/site-zh-cn.generated.json' with { type: 'json' };

const site = 'https://belaroprecision.com';
const isCloudflareTarget = process.env.DEPLOY_TARGET === 'cloudflare';

function translateFormattedText(document, element) {
  if (element.querySelector('a,button,input,svg,code')) return false;
  const inlineTags = new Set(['EM', 'STRONG', 'B', 'I', 'U']);
  const pieces = [];
  let emphasisIndex = 0;
  const emphasis = new Map();
  const collect = node => {
    if (node.nodeType === 3) {
      pieces.push(node.data);
      return;
    }
    if (node.nodeType !== 1) return;
    if (inlineTags.has(node.tagName)) {
      const index = emphasisIndex++;
      emphasis.set(index, node.tagName.toLowerCase());
      pieces.push(`[[${node.tagName.toLowerCase()}_${index}]]`);
      for (const child of [...node.childNodes]) collect(child);
      pieces.push(`[[/${node.tagName.toLowerCase()}_${index}]]`);
      return;
    }
    for (const child of [...node.childNodes]) collect(child);
  };
  for (const child of [...element.childNodes]) collect(child);
  const source = pieces.join('').trim();
  if (!source || emphasis.size === 0) return false;
  const translated = siteTranslations[source];
  if (!translated) return false;

  const fragment = document.createDocumentFragment();
  const stack = [fragment];
  const tokenPattern = /\[\[\/?(?:em|strong|b|i|u)_\d+\]\]/g;
  let cursor = 0;
  for (const match of translated.matchAll(tokenPattern)) {
    if (match.index > cursor) stack.at(-1).appendChild(document.createTextNode(translated.slice(cursor, match.index)));
    const token = match[0];
    const closing = token.startsWith('[[/');
    const [, tag, rawIndex] = token.match(/^\[\[\/?(em|strong|b|i|u)_(\d+)\]\]$/);
    if (!emphasis.has(Number(rawIndex)) || emphasis.get(Number(rawIndex)) !== tag) return false;
    if (closing) {
      if (stack.length < 2) return false;
      stack.pop();
    } else {
      const wrapper = document.createElement(tag);
      stack.at(-1).appendChild(wrapper);
      stack.push(wrapper);
    }
    cursor = match.index + token.length;
  }
  if (stack.length !== 1) return false;
  if (cursor < translated.length) fragment.appendChild(document.createTextNode(translated.slice(cursor)));
  element.replaceChildren(fragment);
  return true;
}

export default defineConfig({
  site,
  output: 'server',
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'zh-cn'],
  },
  adapter: isCloudflareTarget
    ? cloudflare({ remoteBindings: process.env.CLOUDFLARE_REMOTE_BINDINGS !== 'false' })
    : node({ mode: 'standalone' }),
  vite: {
    server: { strictPort: true },
    // 原生正文编辑器与后台共用同一组 ProseMirror 实例，避免开发模式重复插件键。
    optimizeDeps: {
      include: [
        '@emdash-cms/admin/internal/app',
        '@emdash-cms/admin/internal/editorial-editor',
        '@emdash-cms/admin/internal/portable-text',
        '@emdash-cms/admin/internal/user-avatar',
        '@tiptap/core',
        '@tiptap/pm/state',
        '@tiptap/pm/view',
        '@tiptap/react',
        '@tiptap/suggestion',
      ],
    },
    resolve: {
      dedupe: [
        'react',
        'react-dom',
        '@tiptap/core',
        '@tiptap/pm',
        'prosemirror-state',
        'prosemirror-view',
        'prosemirror-model',
      ],
    },
  },
  security: {
    allowedDomains: [
      { hostname: 'belaroprecision.com', protocol: 'https' },
      { hostname: 'www.belaroprecision.com', protocol: 'https' },
    ],
  },
  integrations: [
    // Astro 传入自身排除规则后会覆盖 React 插件默认值，需显式排除依赖目录。
    react({ exclude: /\/node_modules\// }),
    emdash({
      siteUrl: process.env.EMDASH_SITE_URL || undefined,
      database: isCloudflareTarget
        ? d1({ binding: process.env.EMDASH_D1_BINDING || 'DB', session: 'disabled' })
        : sqlite({ url: process.env.EMDASH_DATABASE_URL || 'file:./data/emdash.db' }),
      storage: isCloudflareTarget
        ? r2({
          binding: process.env.EMDASH_R2_BINDING || 'MEDIA',
          publicUrl: process.env.EMDASH_MEDIA_PUBLIC_URL || undefined,
        })
        : local({
          directory: './data/uploads',
          baseUrl: '/_emdash/api/media/file',
        }),
      plugins: [resend, {
        ...analyticsPlugin(),
        entrypoint: fileURLToPath(new URL('./src/plugins/analytics.mjs', import.meta.url)).replaceAll('\\', '/'),
      }, {
        id: 'belaro-google-services',
        displayName: 'Belaro Google 服务',
        description: 'Search Console 站点验证与 RFQ Google Ads 转化配置。',
        version: '1.0.0',
        entrypoint: fileURLToPath(new URL('./src/plugins/google-services.mjs', import.meta.url)).replaceAll('\\', '/'),
        settingsSchema: googleSettingsSchema,
      }, {
        id: 'belaro-rfq',
        displayName: 'Belaro 询价表单',
        description: '接收 RFQ 表单并在 EmDash 中保存询盘及私有附件。',
        version: '1.0.0',
        entrypoint: fileURLToPath(new URL(isCloudflareTarget ? './src/plugins/rfq-cloudflare.mjs' : './src/plugins/rfq.mjs', import.meta.url)).replaceAll('\\', '/'),
        adminEntry: fileURLToPath(new URL(rfqAdmin.entry, import.meta.url)).replaceAll('\\', '/'),
        adminPages: rfqAdmin.pages,
      }],
      fonts: false,
    }),
    {
      name: 'belaro-sitemap',
      hooks: {
        'astro:build:done': async ({ pages, dir }) => {
          // SSR 路由没有静态 HTML；Cloudflare 站点地图由公开快照构建生成，Node 保留 EmDash 运行时路由。
          if (pages.length === 0) return;
        for (const { pathname } of pages) {
          if (!pathname.startsWith('/zh-cn/')) continue;
          const url = new URL(pathname, site);
          const file = new URL(`.${url.pathname.replace(/\/?$/, '/')}index.html`, dir);
          const { document } = parseHTML(await readFile(file, 'utf8'));
          document.documentElement?.setAttribute('lang', 'zh-CN');
          const ignored = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'PATH', 'CODE', 'TEXTAREA', 'OPTION']);
          for (const element of document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,figcaption,blockquote')) {
            translateFormattedText(document, element);
          }
          const walker = document.createTreeWalker(document, 4);
          let node;
          while ((node = walker.nextNode())) {
            if (ignored.has(node.parentElement?.tagName) || node.parentElement?.closest('script,style,code,textarea,select')) continue;
            if (node.parentElement?.closest('h1,h2,h3,h4,h5,h6,p,li,figcaption,blockquote') && node.parentElement.closest('h1,h2,h3,h4,h5,h6,p,li,figcaption,blockquote')?.querySelector('em,strong,b,i,u')) continue;
            const key = node.data.trim();
            if (siteTranslations[key]) node.data = node.data.replace(key, siteTranslations[key]);
          }
          for (const element of document.querySelectorAll('*')) {
            if (ignored.has(element.tagName) || element.closest('script,style,code,textarea,select')) continue;
            for (const attribute of ['title', 'alt', 'aria-label', 'placeholder']) {
              const value = element.getAttribute(attribute);
              if (value && siteTranslations[value.trim()]) element.setAttribute(attribute, siteTranslations[value.trim()]);
            }
            const href = element.getAttribute('href');
            if (href?.startsWith('/') && !href.startsWith('/zh-cn/') && !href.startsWith('/wp-content/') && !element.closest('.language-switcher')) {
              element.setAttribute('href', `/zh-cn${href === '/' ? '/' : href}`);
            }
          }
          const title = document.querySelector('title');
          if (title?.textContent) {
            const originalTitle = title.textContent.trim();
            const parts = originalTitle.split(' | ');
            title.textContent = siteTranslations[originalTitle]
              ?? parts.map(part => siteTranslations[part.trim()] ?? part).join(' | ');
          }
          for (const element of document.querySelectorAll('meta[name="description"],meta[property="og:title"],meta[property="og:description"]')) {
            const value = element.getAttribute('content');
            if (value && siteTranslations[value.trim()]) element.setAttribute('content', siteTranslations[value.trim()]);
          }
          const sourcePath = pathname.replace(/^\/zh-cn(?=\/|$)/, '') || '/';
          const canonical = document.querySelector('link[rel="canonical"]');
          if (canonical) canonical.setAttribute('href', new URL(pathname, site).href);
          const head = document.querySelector('head');
          if (head && !document.querySelector('link[rel="alternate"][hreflang="en-US"]')) {
            for (const [locale, href] of [['en-US', sourcePath], ['zh-CN', pathname], ['x-default', sourcePath]]) {
              const link = document.createElement('link');
              link.setAttribute('rel', 'alternate');
              link.setAttribute('hreflang', locale);
              link.setAttribute('href', new URL(href, site).href);
              head.appendChild(link);
            }
          }
          const ogUrl = document.querySelector('meta[property="og:url"]');
          if (ogUrl) ogUrl.setAttribute('content', new URL(pathname, site).href);
          const ogLocale = document.querySelector('meta[property="og:locale"]');
          if (ogLocale) ogLocale.setAttribute('content', 'zh_CN');
          await writeFile(file, `<!doctype html>\n${document.toString()}`, 'utf8');
        }
        await buildMarkdown(pages, dir, site);
        const indexable = await Promise.all(pages.map(async ({ pathname }) => {
          if (/^\/?(?:blog\/article(?:\/|$)|404(?:\.html|\/|$))/.test(pathname)) return null;
          const url = new URL(pathname, site);
          const html = await readFile(new URL(`.${url.pathname.replace(/\/?$/, '/')}index.html`, dir), 'utf8');
          // 空语言列表使用 noindex，不加入站点地图。
          return /<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html) ? null : url.href;
        }));
        const urls = [...new Set(indexable.filter(Boolean))].sort();
        const entries = urls.map(url => `  <url><loc>${url.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;')}</loc></url>`).join('\n');
        await writeFile(new URL('sitemap.xml', dir), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`);
        },
      },
    },
  ],
});
