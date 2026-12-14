import test from 'node:test';
import assert from 'node:assert/strict';
import { adClickFields, adsConsent, attributionKey, attributionLifetime, captureAttribution, clickIdsFromSearch, consentKey, consentLifetime, savedAttribution, setAdsConsent } from '../src/lib/ad-attribution.mjs';
import { safeRfqSubmission } from '../src/lib/rfq-config.mjs';

const storage = () => {
  const data = new Map();
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
};
const now = 1_800_000_000_000;

test('只读取三个点击标识，保留大小写，忽略重复、空白、控制字符及过长参数', () => {
  assert.deepEqual(clickIdsFromSearch('?gclid=AbC_123-xyz&gbraid=BraID&wbraid=WebID&utm_source=google'), { gclid:'AbC_123-xyz', gbraid:'BraID', wbraid:'WebID' });
  for (const value of ['', 'a%20b', '%0Aabc', 'a'.repeat(1025)]) assert.deepEqual(clickIdsFromSearch(`?gclid=${value}`), {});
  assert.deepEqual(clickIdsFromSearch('?gclid=first&gclid=second&GCLID=third'), {});
});

test('未经同意或明确拒绝时不保存归因，正常页面不创建存储', () => {
  const store = storage();
  assert.equal(adsConsent(store, now), null);
  assert.deepEqual(captureAttribution(store, '?gclid=first', now), {});
  assert.equal(store.getItem(attributionKey), null);
  assert.equal(store.getItem(consentKey), null);
  setAdsConsent(store, false, '?gclid=first', now);
  assert.equal(adsConsent(store, now), false);
  assert.deepEqual(captureAttribution(store, '?wbraid=next', now), {});
});

test('同意后整组保存最近点击，普通访问保留旧记录且不延长有效期', () => {
  const store = storage();
  assert.deepEqual(setAdsConsent(store, true, '?gclid=first&wbraid=firstWeb', now), { gclid:'first', wbraid:'firstWeb' });
  assert.deepEqual(captureAttribution(store, '', now + 1000), { gclid:'first', wbraid:'firstWeb' });
  assert.equal(JSON.parse(store.getItem(attributionKey)).savedAt, now);
  assert.deepEqual(setAdsConsent(store, true, '', now + 1500), { gclid:'first', wbraid:'firstWeb' });
  assert.equal(JSON.parse(store.getItem(attributionKey)).savedAt, now);
  assert.deepEqual(captureAttribution(store, '?gbraid=second', now + 2000), { gbraid:'second' });
  assert.deepEqual(savedAttribution(store, now + 3000), { gbraid:'second' });
  assert.deepEqual(savedAttribution(store, now + 2000 + attributionLifetime), {});
  assert.equal(store.getItem(attributionKey), null);
});

test('撤回、同意过期、损坏存储、未来时间和存储禁用均安全降级', () => {
  const store = storage();
  setAdsConsent(store, true, '?gclid=first', now);
  setAdsConsent(store, false, '?gclid=first', now + 1);
  assert.deepEqual(savedAttribution(store, now + 1), {});
  assert.equal(store.getItem(attributionKey), null);
  setAdsConsent(store, true, '?gclid=first', now);
  assert.deepEqual(savedAttribution(store, now + consentLifetime), {});
  assert.equal(store.getItem(consentKey), null);
  setAdsConsent(store, true, '?gclid=first', now);
  assert.deepEqual(savedAttribution(store, now - 1), {});
  store.setItem(consentKey, '{broken');
  assert.equal(adsConsent(store, now), null);
  setAdsConsent(store, true, '', now);
  store.setItem(attributionKey, 'null');
  assert.deepEqual(savedAttribution(store, now), {});
  const blocked = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); }, removeItem() { throw Error('blocked'); } };
  for (const unavailable of [blocked, undefined]) {
    assert.deepEqual(setAdsConsent(unavailable, true, '?gclid=first', now), {});
    assert.deepEqual(captureAttribution(unavailable, '?gclid=first', now), {});
    assert.deepEqual(savedAttribution(unavailable, now), {});
  }
});

test('EmDash 询盘保留三个归因标识，忽略未允许字段', () => {
  const form = new FormData();
  for (const field of adClickFields) form.set(field, field + '_Test');
  form.set('unknown', 'private');
  assert.deepEqual(safeRfqSubmission(form), { gclid: 'gclid_Test', gbraid: 'gbraid_Test', wbraid: 'wbraid_Test' });
});
