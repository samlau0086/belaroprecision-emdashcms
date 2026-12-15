import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { localRfqAttachments, r2RfqAttachments } from '../src/lib/rfq-attachments.mjs';
import { fetchRfqAttachment } from '../src/lib/rfq-download.mjs';

test('Node 本地私有附件可保存、下载、删除且不覆盖已有文件', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'belaro-rfq-test-'));
  const previous = process.env.RFQ_PRIVATE_UPLOAD_DIR;
  process.env.RFQ_PRIVATE_UPLOAD_DIR = directory;
  try {
    const store = localRfqAttachments();
    const name = '00000000-0000-0000-0000-000000000000.pdf';
    await store.put(name, new Uint8Array([0, 255, 128]));
    assert.deepEqual(await store.get(name), new Uint8Array([0, 255, 128]));
    await assert.rejects(store.put(name, new Uint8Array([1])), { code: 'EEXIST' });
    await store.delete(name);
    await assert.rejects(store.get(name), { code: 'ENOENT' });
    for (const backend of [store, r2RfqAttachments({})]) {
      await assert.rejects(backend.put('../secret.pdf', new Uint8Array()), /INVALID_ATTACHMENT_NAME|BINDING_MISSING/);
    }
  } finally {
    if (previous === undefined) delete process.env.RFQ_PRIVATE_UPLOAD_DIR;
    else process.env.RFQ_PRIVATE_UPLOAD_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});

test('后台下载携带同源会话和 EmDash 请求头，授权失败时不返回文件', async () => {
  const blob = await fetchRfqAttachment('test-id', async (url, options) => {
    assert.equal(url, '/_emdash/api/plugins/belaro-rfq/attachment?id=test-id');
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.headers['X-EmDash-Request'], '1');
    assert.equal(options.cache, 'no-store');
    return new Response(new Uint8Array([0, 255]));
  });
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), new Uint8Array([0, 255]));
  for (const status of [401, 403, 404, 500]) {
    await assert.rejects(fetchRfqAttachment('test-id', async () => new Response('error', { status })),
      /ATTACHMENT_DOWNLOAD_FAILED/);
  }
});
