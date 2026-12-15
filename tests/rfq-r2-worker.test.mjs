import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { unstable_dev } from 'wrangler';

test('真实 workerd 中私有 R2 适配器保存和读取二进制附件', async () => {
  const worker = await unstable_dev(fileURLToPath(new URL('./fixtures/rfq-r2-worker.mjs', import.meta.url)), {
    config: fileURLToPath(new URL('./fixtures/rfq-r2.wrangler.json', import.meta.url)),
    local: true, port: 0, inspect: false, logLevel: 'error',
    experimental: { disableExperimentalWarning: true, watch: false },
  });
  try {
    const form = new FormData();
    for (const [key, value] of Object.entries({
      name: 'Test Buyer', email: 'buyer@example.com', company: 'Test Company',
      consent: 'on', locale: 'en',
    })) form.set(key, value);
    const bytes = [37, 80, 68, 70, 0, 255, 128];
    form.set('attachment', new File([new Uint8Array(bytes)], '中文图纸.pdf', { type: 'application/pdf' }));
    const encoded = new Request('http://example.test/', { method: 'POST', body: form });
    const response = await worker.fetch('http://example.test/', {
      method: 'POST',
      headers: { 'content-type': encoded.headers.get('content-type') },
      body: new Uint8Array(await encoded.arrayBuffer()),
    });
    const text = await response.text();
    assert.equal(response.status, 200, text);
    const result = JSON.parse(text);
    assert.equal(result.storage, 'r2');
    assert.equal(result.originalName, '中文图纸.pdf');
    assert.deepEqual(result.bytes, bytes);
    assert.equal(result.cacheControl, 'private, no-store');
  } finally {
    await worker.stop();
  }
});
