import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlugin, verificationToken, conversionDestination, scriptJson } from '../src/plugins/google-services.mjs';
import { createPlugin as createAnalytics } from '../src/plugins/analytics.mjs';
import { reportGoogleLead, syncGoogleAttribution } from '../src/lib/google-events.mjs';
import { attributionKey, consentKey, setAdsConsent } from '../src/lib/ad-attribution.mjs';

test('验证 Token、Ads 目标与脚本 JSON 拒绝注入', () => {
  assert.equal(verificationToken(' abcdEFGH_0123456789- '), 'abcdEFGH_0123456789-');
  for (const value of ['<meta content="evil">', 'x" onload="alert(1)', '', null]) assert.equal(verificationToken(value), '');
  assert.equal(conversionDestination('AW-123456789/AbCd_01-'), 'AW-123456789/AbCd_01-');
  assert.equal(conversionDestination('AW-123456789/evil"><script>'), '');
  assert.equal(scriptJson('</script>\u2028').includes('<'), false);
});

test('Search Console 从插件设置输出单条验证 meta，未设置时不输出', async () => {
  const hook = createPlugin().hooks['page:metadata'].handler;
  assert.deepEqual(await hook({}, { settings: { get: async () => null } }), []);
  assert.deepEqual(await hook({}, { settings: { get: async () => 'abcdEFGH_0123456789-' } }), [
    { kind: 'meta', name: 'google-site-verification', content: 'abcdEFGH_0123456789-' },
  ]);
});

function browser(consent, staff = false) {
  const events = [];
  return {
    events, cookieConsent: consent,
    document: { cookie: staff ? 'emdash-edit-mode=true' : '', getElementById: () => null },
    localStorage: { getItem: () => null }, location: { search: '?gclid=abc&email=private@example.com' },
    dataLayer: { push: event => events.push(event) },
    gtag: (...event) => events.push(event),
  };
}
const tools = { ga4: 'G-ABCDE12345', gtm: 'GTM-ABCDE12', ads: 'AW-123456789' };
test('返回访客等待面板初始化时保留归因；恢复授权后续用，撤回才清除', () => {
  const data = new Map();
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
  const page = browser(undefined);
  page.location.search = '';
  setAdsConsent(storage, true, '?gclid=earlier-click');
  assert.deepEqual(syncGoogleAttribution(page, storage, true), {});
  assert.ok(storage.getItem(attributionKey));
  page.cookieConsent = { analytics: false, marketing: true };
  assert.deepEqual(syncGoogleAttribution(page, storage, true), { gclid: 'earlier-click' });
  page.cookieConsent = { analytics: false, marketing: false };
  assert.deepEqual(syncGoogleAttribution(page, storage, true), {});
  assert.equal(storage.getItem(attributionKey), null);
  syncGoogleAttribution(page, storage, false);
  assert.equal(storage.getItem(consentKey), null, '未启用工具时不保留无用偏好');
});
test('未决定、拒绝、编辑模式均不产生 RFQ Google 事件', () => {
  for (const [consent, staff] of [[undefined, false], [{ analytics: false, marketing: false }, false], [{ analytics: true, marketing: true }, true]]) {
    const page = browser(consent, staff);
    reportGoogleLead(page, tools, 'AW-123456789/AbCd');
    assert.deepEqual(page.events, []);
  }
});
test('Analytics 和 Marketing 分别控制 GA4 与 Ads，载荷不含询盘和 URL 数据', () => {
  const page = browser({ analytics: true, marketing: false });
  reportGoogleLead(page, { ...tools, gtm: '' }, 'AW-123456789/AbCd');
  assert.deepEqual(page.events, [['event', 'generate_lead', { send_to: 'G-ABCDE12345', lead_source: 'rfq_form' }]]);
  const ads = browser({ analytics: false, marketing: true });
  reportGoogleLead(ads, { ...tools, ga4: '', gtm: '' }, 'AW-123456789/AbCd');
  assert.deepEqual(ads.events, [['event', 'conversion', { send_to: 'AW-123456789/AbCd' }]]);
  reportGoogleLead(ads, { ads: 'AW-999999999' }, 'AW-123456789/AbCd');
  assert.equal(ads.events.length, 1, '不发送到与配置 Ads ID 不同的转化目标');
});
test('GTM 路径仅生成一个成功事件，未配置时不生成 Google 事件', () => {
  const page = browser({ analytics: true, marketing: true });
  reportGoogleLead(page, { gtm: tools.gtm });
  assert.deepEqual(page.events, [{ event: 'generate_lead', lead_source: 'rfq_form' }]);
  const blank = browser({ analytics: true, marketing: true });
  reportGoogleLead(blank);
  assert.deepEqual(blank.events, []);
});

export async function analyticsFragments(config, host = 'analytics.test') {
  const plugin = createAnalytics();
  const ctx = {
    plugin: { id: plugin.id },
    site: { url: `https://${host}` },
    kv: { get: async key => key === 'config' ? config : null },
  };
  const page = { url: `https://${host}/contact/`, path: '/contact/', kind: 'custom' };
  return plugin.hooks['page:fragments'].handler({ page }, ctx);
}
test('真实 Analytics 插件默认无标签，配置后输出同意脚本及受限工具标识', async () => {
  assert.equal(await analyticsFragments(null, 'empty.test'), null);
  const fragments = await analyticsFragments({ tools, banner: { audience: 'everyone' } });
  const html = fragments.map(item => item.code || item.html || '').join('');
  assert.match(html, /cookie_consent/);
  assert.match(html, /belaro-google-tools/);
  assert.match(html, /analytics_storage/);
  const plugin = createAnalytics();
  const context = { plugin: { id: plugin.id }, site: { url: 'https://preview.test' }, kv: { get: async () => ({ tools }) } };
  assert.equal(await plugin.hooks['page:fragments'].handler({
    page: { url: 'https://preview.test/?_preview=token', path: '/' },
  }, context), null);
});
