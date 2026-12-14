import test from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';

const baseUrl = process.env.RFQ_TEST_URL;
const enabled = (() => {
  if (!baseUrl) return false;
  const url = new URL(baseUrl);
  return ['127.0.0.1', 'localhost', '::1'].includes(url.hostname);
})();

if (baseUrl && !enabled) throw new Error('RFQ_TEST_URL 仅允许指向本机隔离服务');

function postBytes(path, size, { chunked = false } = {}) {
  const url = new URL(path, baseUrl);
  return new Promise((resolve, reject) => {
    const req = httpRequest(url, {
      method: 'POST',
      headers: {
        'content-type': 'multipart/form-data; boundary=test',
        ...(chunked ? {} : { 'content-length': size }),
      },
    }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({
        status: response.statusCode,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('error', reject);
    const chunkSize = 64 * 1024;
    for (let sent = 0; sent < size; sent += chunkSize) {
      req.write(Buffer.alloc(Math.min(chunkSize, size - sent)));
    }
    req.end();
  });
}

function get(path) {
  return new Promise((resolve, reject) => {
    httpRequest(new URL(path, baseUrl), response => {
      response.resume();
      response.on('end', () => resolve(response.statusCode));
    }).on('error', reject).end();
  });
}

test('隔离 EmDash HTTP 路由执行 RFQ 8 MiB 边界', { skip: !enabled }, async () => {
  const exactLimit = await postBytes('/_emdash/api/plugins/belaro-rfq/submit', 8 * 1024 * 1024);
  assert.equal(exactLimit.status, 400, exactLimit.body);
  assert.match(exactLimit.body, /INVALID_FORM_DATA/);

  const oversized = await postBytes('/_emdash/api/plugins/belaro-rfq/submit', 8 * 1024 * 1024 + 1);
  assert.equal(oversized.status, 413, oversized.body);
  assert.match(oversized.body, /exceeds 8388608 bytes/);
});

test('隔离 EmDash HTTP 路由限制 chunked 请求且保护私有接口', { skip: !enabled }, async () => {
  const chunked = await postBytes('/_emdash/api/plugins/belaro-rfq/submit', 8 * 1024 * 1024 + 1, { chunked: true });
  assert.equal(chunked.status, 413, chunked.body);

  assert.equal(await get('/_emdash/api/plugins/belaro-rfq/submit'), 405);
  assert.ok([401, 403].includes(await get('/_emdash/api/plugins/belaro-rfq/submissions')));
});
