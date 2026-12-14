import { chinesePath, isBusinessPath } from './site-paths.mjs';
import siteTranslations from '../data/site-zh-cn.generated.json';

export type SiteLocale = 'en' | 'zh-cn';
type Messages = Record<string, unknown>;
type InterpolationValues = Record<string, string | number>;

const localeModules = import.meta.glob('../locales/**/*.json', {
  eager: true,
  import: 'default',
}) as Record<string, Messages>;

function readMessages(locale: SiteLocale, namespace: string): Messages {
  return localeModules[`../locales/${locale}/${namespace}.json`] ?? {};
}

function readValue(messages: Messages, key: string): unknown {
  return key.split('.').reduce<unknown>((value, segment) => {
    if (!value || typeof value !== 'object') return undefined;
    if (Array.isArray(value)) {
      return /^\d+$/.test(segment) ? value[Number(segment)] : undefined;
    }
    return (value as Messages)[segment];
  }, messages);
}

function interpolate(message: string, values: InterpolationValues = {}): string {
  return message.replace(/\{([\w.-]+)\}/g, (placeholder, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : placeholder,
  );
}

export function getSiteLocale(pathname: string): SiteLocale {
  return /^\/zh-cn(?:\/|$)/.test(pathname) ? 'zh-cn' : 'en';
}

export function localizeHref(value: string, locale: SiteLocale): string {
  if (locale !== 'zh-cn' || !value.startsWith('/') || value.startsWith('//')) return value;

  const match = value.match(/^([^?#]*)([?#].*)?$/);
  if (!match) return value;

  const pathname = match[1] || '/';
  const suffix = match[2] ?? '';
  if (/^\/zh-cn(?:\/|$)/.test(pathname)) return value;
  if (pathname === '/blog/' || pathname === '/blog') return `/zh-cn/blog/${suffix}`;
  if (!isBusinessPath(pathname)) return value;
  return `${chinesePath(pathname)}${suffix}`;
}

export function createPageI18n(pathname: string, namespace: string) {
  const locale = getSiteLocale(pathname);
  const englishPage = readMessages('en', namespace);
  const englishCommon = readMessages('en', 'common');

  const t = (key: string, values?: InterpolationValues): string => {
    const fallback = readValue(englishPage, key) ?? readValue(englishCommon, key);
    const source = fallback;
    const message = locale === 'zh-cn' && typeof source === 'string'
      ? (siteTranslations as Record<string, string>)[source] ?? source
      : source;
    if (typeof message !== 'string') {
      throw new Error(`[i18n] Missing string key "${key}" in namespace "${namespace}".`);
    }
    return interpolate(message, values);
  };

  const formatted = (source: string) => {
    const message = locale === 'zh-cn'
      ? (siteTranslations as Record<string, string>)[source] ?? source
      : source;
    const [firstPart, ...rest] = message.split('[[br]]');
    const lineBreak = rest.length > 0;
    const body = lineBreak ? rest.join('[[br]]') : firstPart;
    const match = body.match(/^(.*?)\[\[em_0\]\](.*?)\[\[\/em_0\]\](.*?)$/);
    return match
      ? { before: lineBreak ? firstPart : (locale === 'en' ? `${match[1].trimEnd()} ` : match[1]), lineBreak, middle: lineBreak ? match[1] : '', emphasis: match[2], after: match[3] }
      : { before: message, lineBreak: false, middle: '', emphasis: '', after: '' };
  };

  return {
    locale,
    lang: locale === 'zh-cn' ? 'zh-CN' : 'en',
    t,
    formatted,
    href: (value: string) => localizeHref(value, locale),
  };
}
