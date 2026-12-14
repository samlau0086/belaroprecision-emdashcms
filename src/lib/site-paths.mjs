// 只为实际生成的业务页面提供语言对应关系，博客按 EmDash 原生翻译组处理。
export const siteBusinessPaths = [
  '/', '/about/', '/contact/', '/industries/', '/machined-parts/', '/quality/',
  '/services/', '/services/cnc-machining/', '/services/cnc-milling/',
  '/services/cnc-turning/', '/services/secondary-processes/', '/services/production/',
  '/materials/aluminum-cnc-machining/', '/materials/stainless-steel-cnc-machining/',
  '/materials/brass-cnc-machining/', '/materials/carbon-alloy-steel-cnc-machining/',
  '/materials/titanium-cnc-machining/', '/materials/engineering-plastics-cnc-machining/',
  '/privacy-policy/', '/cookie-policy/', '/terms-of-use/',
];
const businessPathSet = new Set(siteBusinessPaths);
export function stripChinesePrefix(pathname) {
  return pathname.replace(/^\/zh-cn(?=\/|$)/, '') || '/';
}
export function chinesePath(pathname) {
  return `/zh-cn${stripChinesePrefix(pathname)}`;
}
export function isBusinessPath(pathname) {
  return businessPathSet.has(stripChinesePrefix(pathname).replace(/\/?$/, '/'));
}
export function siteAlternates(pathname) {
  const source = stripChinesePrefix(pathname).replace(/\/?$/, '/');
  return isBusinessPath(source) ? [
    { locale: 'en-us', href: source },
    { locale: 'zh-cn', href: chinesePath(source) },
  ] : [];
}
