import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { createPlugin, handleRfqSubmission } from '../src/plugins/rfq.mjs';
import { r2RfqAttachments } from '../src/lib/rfq-attachments.mjs';
import {
  applyRfqLayout,
  isAllowedRfqOption,
  parseRfqLayout,
  parseRfqSettings,
  RFQ_REQUEST_LIMIT,
  validateRfqAttachment,
  validateRfqOptions,
} from '../src/lib/rfq-config.mjs';

const settingsRecord = {
  status: 'published',
  data: {
    language: 'en',
    process_options: '[{"value":"CNC Milling","label":"CNC Milling"}]',
    material_options: '[{"value":"Aluminium 6061","label":"Aluminium 6061"}]',
    quantity_options: '[{"value":"1–19 pieces","label":"1–19 pieces"}]',
    document_options: '[{"value":"FAI report","label":"FAI report"}]',
  },
};

async function submit(fields, { bodyBytes, email, failEmail = false, attachments, failSave = false } = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    for (const item of Array.isArray(value) ? value : [value]) form.append(key, item);
  }
  const encoded = new Request('http://localhost/rfq', { method: 'POST', body: form });
  const bytes = bodyBytes ?? new Uint8Array(await encoded.arrayBuffer());
  const request = new Request('http://localhost/rfq', {
    method: 'POST',
    headers: { 'content-type': encoded.headers.get('content-type') },
  });
  const records = new Map();
  const logMessages = [];
  const result = await handleRfqSubmission({ request, input: bytes,
    content: { list: async () => ({ items: [settingsRecord] }) },
    storage: { submissions: {
      put: async (id, value) => {
        if (failSave) throw new Error('database unavailable');
        records.set(id, value);
      },
      get: async id => records.get(id) || null,
    } },
    email: email ? { send: async message => {
      if (failEmail) throw new Error('transport unavailable');
      email.push(message);
    } } : undefined,
    log: { error: (...args) => logMessages.push(args) },
    url: path => `https://belaroprecision.com${path}`,
  }, attachments);
  return { result, stored: [...records.values()][0], records, logMessages };
}

const validFields = {
  name: 'Test Buyer',
  email: 'buyer@example.com',
  company: 'Example Manufacturing',
  consent: 'on',
  locale: 'en',
  process: 'CNC Milling',
  material: 'Aluminium 6061',
  quantity: '1–19 pieces',
  documents: ['FAI report'],
};

test('RFQ 原生插件同时声明 React 后台入口和侧栏询盘页面', () => {
  const plugin = createPlugin();
  assert.equal(plugin.admin.entry, './src/plugins/rfq-admin.jsx');
  assert.deepEqual(plugin.admin.pages, [{
    path: '/inquiries', label: 'RFQ 询盘', icon: 'inbox', group: 'RFQ',
  }]);
  assert.equal(plugin.routes.submissions.permission, 'plugins:manage');
  assert.equal(plugin.routes.submissions.public, undefined);
});

function bucketFixture() {
  const objects = new Map();
  return {
    objects,
    async put(key, bytes, options) { objects.set(key, { bytes, options }); },
    async get(key) {
      const item = objects.get(key);
      return item ? { arrayBuffer: async () => item.bytes.buffer } : null;
    },
    async delete(key) { objects.delete(key); },
  };
}

test('RFQ 中文附件写入私有 R2，可通过私有下载处理器按原字节读取', async () => {
  const bucket = bucketFixture();
  const attachments = r2RfqAttachments(bucket);
  const bytes = new Uint8Array([0, 255, 128, 37, 80, 68, 70]);
  const file = new File([bytes], 'Obsidian Copilot 教程.pdf', { type: 'application/pdf' });
  const accepted = await submit({ ...validFields, attachment: file }, { attachments });
  assert.equal(accepted.result.status, 201);
  assert.equal(accepted.stored.attachment.storage, 'r2');
  assert.equal(accepted.stored.attachment.originalName, file.name);
  const [key, object] = [...bucket.objects][0];
  assert.match(key, /^rfq\/[0-9a-f-]{36}\.pdf$/);
  assert.equal(object.options.httpMetadata.cacheControl, 'private, no-store');
  assert.deepEqual(object.bytes, bytes);
  const plugin = createPlugin(attachments);
  assert.equal(plugin.routes.attachment.public, undefined);
  assert.equal(plugin.routes.attachment.permission, 'plugins:manage');
  const response = await plugin.routes.attachment.handler({
    request: new Request(`https://example.com/attachment?id=${JSON.parse(accepted.result.body.value).id}`),
    storage: { submissions: { get: async () => accepted.stored } },
  });
  assert.equal(response.status, 200);
  const headers = new Headers(response.headers);
  assert.equal(headers.get('cache-control'), 'private, no-store');
  assert.equal(headers.get('content-type'), 'application/octet-stream');
  assert.match(headers.get('content-disposition'), /%E6%95%99%E7%A8%8B/);
  assert.deepEqual(response.body.value, bytes);
});

test('RFQ R2 缺少绑定或写入失败时不保存询盘、不暴露错误细节', async () => {
  for (const bucket of [undefined, {
    ...bucketFixture(), put: async () => { throw new Error('private sensitive error'); },
  }]) {
    const result = await submit({
      ...validFields, attachment: new File(['drawing'], 'part.step'),
    }, { attachments: r2RfqAttachments(bucket) });
    assert.equal(result.result.status, 500);
    assert.equal(JSON.parse(result.result.body.value).error, 'ATTACHMENT_SAVE_FAILED');
    assert.equal(result.records.size, 0);
    assert.equal(result.logMessages.length, 1);
    assert.doesNotMatch(JSON.stringify(result), /private sensitive error/);
  }
});

test('RFQ 询盘保存失败时删除刚上传的 R2 附件，清理失败留下可追踪日志', async () => {
  for (const failDelete of [false, true]) {
    const bucket = bucketFixture();
    if (failDelete) bucket.delete = async () => { throw new Error('delete unavailable'); };
    const result = await submit({
      ...validFields, attachment: new File(['drawing'], 'part.step'),
    }, { attachments: r2RfqAttachments(bucket), failSave: true });
    assert.equal(result.result.status, 500);
    assert.match(result.result.body.value, /SUBMISSION_SAVE_FAILED/);
    assert.equal(result.records.size, 0);
    assert.equal(bucket.objects.size, failDelete ? 1 : 0);
    assert.equal(result.logMessages.length, failDelete ? 1 : 0);
  }
});

test('RFQ 私有下载拒绝不存在、跨存储和路径穿越附件', async () => {
  const bucket = bucketFixture();
  const plugin = createPlugin(r2RfqAttachments(bucket));
  for (const attachment of [
    undefined,
    { storedName: '../secret.pdf', storage: 'r2' },
    { storedName: '00000000-0000-0000-0000-000000000000.pdf' },
    { storedName: '00000000-0000-0000-0000-000000000000.pdf', storage: 'r2' },
  ]) {
    const result = await plugin.routes.attachment.handler({
      request: new Request('https://example.com/attachment?id=00000000-0000-0000-0000-000000000000'),
      storage: { submissions: { get: async () => ({ attachment }) } },
    });
    assert.equal(result.status, 404);
  }
});

test('RFQ 只限制完整请求体为 8 MiB，附件仅校验扩展名', () => {
  assert.equal(RFQ_REQUEST_LIMIT, 8 * 1024 * 1024);
  assert.equal(validateRfqAttachment({ name: 'part.step', size: 8 * 1024 * 1024 }).ok, true);
  assert.equal(validateRfqAttachment({ name: 'part.exe', size: 10 }).error, 'UNSUPPORTED_FILE');
});

test('RFQ 选项只接受已发布 EmDash 配置中的值', () => {
  const parsed = parseRfqSettings([settingsRecord], 'en');
  assert.equal(isAllowedRfqOption('CNC Milling', parsed.processOptions), true);
  assert.deepEqual(validateRfqOptions(validFields, parsed), { ok: true });
  assert.equal(validateRfqOptions({ ...validFields, process: 'Forged process' }, parsed).error, 'INVALID_OPTION');
  assert.equal(validateRfqOptions({ ...validFields, documents: ['Forged document'] }, parsed).error, 'INVALID_OPTION');
  assert.deepEqual(parseRfqLayout('{"main":["name","bad-name",4],"optional":["details"]}'), {
    main: ['name'],
    optional: ['details'],
  });
});

test('RFQ 布局可跨分组排序完整控件且保留字段状态', () => {
  const { document } = parseHTML(`
    <form>
      <div class="form-grid">
        <label><span>姓名</span><input name="name" required value="已填写"></label>
        <div class="phone-field"><label>区号<input name="phoneCountryCode" value="+86"></label><label>电话<input name="phone"></label></div>
      </div>
      <details><div class="form-grid optional-fields">
        <label><span>公司</span><input name="company"></label>
        <fieldset><legend>文件</legend><label><input name="documents" type="checkbox" value="FAI"></label></fieldset>
      </div></details>
    </form>
  `);
  const form = document.querySelector('form');
  applyRfqLayout(form, { main: ['company', 'phoneCountryCode', 'phone'], optional: ['name', 'documents'] });

  const main = form.querySelector('.form-grid');
  const optional = form.querySelector('.optional-fields');
  assert.deepEqual([...main.children].map(field => field.className || field.querySelector('input')?.name), [
    'company', 'phone-field', 'name',
  ]);
  assert.deepEqual([...optional.children].map(field => field.tagName.toLowerCase()), ['fieldset']);
  assert.equal(form.querySelector('[name="name"]').hasAttribute('required'), true);
  assert.equal(form.querySelector('[name="name"]').getAttribute('value'), '已填写');
  assert.equal(form.querySelector('[name="phoneCountryCode"]').getAttribute('value'), '+86');
  assert.equal(form.querySelector('[name="documents"]').getAttribute('value'), 'FAI');
});

test('RFQ EmDash 插件拒绝超过 8 MiB 的请求体', async () => {
  const { result, stored } = await submit(validFields, {
    bodyBytes: new Uint8Array(RFQ_REQUEST_LIMIT + 1),
  });
  assert.equal(result.status, 413);
  assert.match(result.body.value, /REQUEST_TOO_LARGE/);
  assert.equal(stored, undefined);
});

test('RFQ 配置 Turnstile 后必须提交匹配 action 与 hostname 的有效令牌', async () => {
  const previousSecret = process.env.BELARO_TURNSTILE_SECRET_KEY;
  const previousHostname = process.env.BELARO_TURNSTILE_HOSTNAME;
  const previousFetch = globalThis.fetch;
  process.env.BELARO_TURNSTILE_SECRET_KEY = 'test-secret';
  process.env.BELARO_TURNSTILE_HOSTNAME = 'belaroprecision.com';
  globalThis.fetch = async (_url, options) => {
    const body = new URLSearchParams(options.body);
    assert.equal(body.get('secret'), 'test-secret');
    assert.equal(body.get('response'), 'valid-token');
    return Response.json({
      success: true,
      action: 'rfq',
      hostname: 'belaroprecision.com',
    });
  };
  try {
    const missing = await submit(validFields);
    assert.equal(missing.result.status, 400);
    assert.match(missing.result.body.value, /VERIFICATION_FAILED/);

    const accepted = await submit({ ...validFields, turnstileToken: 'valid-token' });
    assert.equal(accepted.result.status, 201);

    globalThis.fetch = async () => Response.json({
      success: true,
      action: 'comment',
      hostname: 'belaroprecision.com',
    });
    const wrongAction = await submit({ ...validFields, turnstileToken: 'valid-token' });
    assert.equal(wrongAction.result.status, 400);
    assert.match(wrongAction.result.body.value, /VERIFICATION_FAILED/);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousSecret === undefined) delete process.env.BELARO_TURNSTILE_SECRET_KEY;
    else process.env.BELARO_TURNSTILE_SECRET_KEY = previousSecret;
    if (previousHostname === undefined) delete process.env.BELARO_TURNSTILE_HOSTNAME;
    else process.env.BELARO_TURNSTILE_HOSTNAME = previousHostname;
  }
});

test('RFQ EmDash 插件保存合法询盘并拒绝缺失必填和伪造选项', async () => {
  const accepted = await submit(validFields);
  assert.equal(accepted.result.status, 201);
  assert.equal(accepted.stored.process, 'CNC Milling');
  assert.deepEqual(accepted.stored.documents, ['FAI report']);

  const missing = await submit({ ...validFields, company: '' });
  assert.equal(missing.result.status, 400);
  assert.match(missing.result.body.value, /REQUIRED_FIELDS_MISSING/);

  const forged = await submit({ ...validFields, material: 'Forged alloy' });
  assert.equal(forged.result.status, 400);
  assert.match(forged.result.body.value, /INVALID_OPTION/);
});

test('RFQ 保存后通过 EmDash 邮件能力发送通知并设置回复地址', async () => {
  const previousRecipient = process.env.BELARO_RFQ_NOTIFICATION_TO;
  process.env.BELARO_RFQ_NOTIFICATION_TO = 'rfq-notify@example.com';
  try {
    const messages = [];
    const accepted = await submit(validFields, { email: messages });
    assert.equal(accepted.result.status, 201);
    assert.equal(messages.length, 1);
    assert.equal(messages[0].to, 'rfq-notify@example.com');
    assert.equal(messages[0].replyTo, validFields.email);
    assert.match(messages[0].text, /Example Manufacturing/);
    assert.equal(accepted.stored.notificationStatus, 'sent');
  } finally {
    if (previousRecipient === undefined) delete process.env.BELARO_RFQ_NOTIFICATION_TO;
    else process.env.BELARO_RFQ_NOTIFICATION_TO = previousRecipient;
  }
});

test('RFQ 邮件发送失败仍保留已保存询盘并记录失败状态', async () => {
  const previousRecipient = process.env.BELARO_RFQ_NOTIFICATION_TO;
  process.env.BELARO_RFQ_NOTIFICATION_TO = 'rfq-notify@example.com';
  try {
    const accepted = await submit(validFields, { email: [], failEmail: true });
    assert.equal(accepted.result.status, 201);
    assert.equal(accepted.records.size, 1);
    assert.equal(accepted.stored.notificationStatus, 'failed');
    assert.equal(accepted.logMessages.length, 1);
  } finally {
    if (previousRecipient === undefined) delete process.env.BELARO_RFQ_NOTIFICATION_TO;
    else process.env.BELARO_RFQ_NOTIFICATION_TO = previousRecipient;
  }
});
