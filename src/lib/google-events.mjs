import { adsConsent, attributionKey, captureAttribution, consentKey, setAdsConsent } from './ad-attribution.mjs';

export function syncGoogleAttribution(browser, storage, configured) {
  if (!configured || staffBrowser(browser)) {
    try {
      storage?.removeItem(attributionKey);
      storage?.removeItem(consentKey);
    } catch { /* 浏览器限制存储时不影响询盘。 */ }
    return {};
  }
  const consent = browser.cookieConsent;
  // 不把初始化等待当作拒绝，否则返回访客每次换页都会丢失此前的点击归因。
  if (!consent) return {};
  const allowed = consent.marketing === true;
  return adsConsent(storage) !== allowed
    ? setAdsConsent(storage, allowed, allowed ? browser.location.search : '')
    : captureAttribution(storage, allowed ? browser.location.search : '');
}

export function staffBrowser(browser) {
  try {
    return browser.document.cookie.split(';').some(value => value.trim() === 'emdash-edit-mode=true')
      || Boolean(browser.localStorage.getItem('emdash-editor'))
      || Boolean(browser.document.getElementById('emdash-toolbar'))
      || new URLSearchParams(browser.location.search).has('_preview')
      || new URLSearchParams(browser.location.search).has('cookie_preview');
  } catch { return true; }
}

// 只允许固定事件字段；不接收表单内容、邮箱、电话或页面查询参数。
export function reportGoogleLead(browser, tools = {}, destination = '') {
  if (staffBrowser(browser)) return false;
  const consent = browser.cookieConsent;
  if (!consent) return false;
  if (tools.gtm && (consent.analytics || consent.marketing)) {
    browser.dataLayer?.push({ event: 'generate_lead', lead_source: 'rfq_form' });
  }
  if (tools.ga4 && consent.analytics && typeof browser.gtag === 'function') {
    browser.gtag('event', 'generate_lead', { send_to: tools.ga4, lead_source: 'rfq_form' });
  }
  if (tools.ads && consent.marketing && destination.startsWith(`${tools.ads}/`)
    && /^AW-\d{6,15}\/[A-Za-z0-9_-]{1,100}$/.test(destination) && typeof browser.gtag === 'function') {
    browser.gtag('event', 'conversion', { send_to: destination });
  }
  return true;
}
