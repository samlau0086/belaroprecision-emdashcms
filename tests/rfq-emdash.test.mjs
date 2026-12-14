import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { handleRfqSubmission } from '../src/plugins/rfq.mjs';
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

async function submit(fields, { bodyBytes, email, failEmail = false } = {}) {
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
      put: async (id, value) => { records.set(id, value); },
      get: async id => records.get(id) || null,
    } },
    email: email ? { send: async message => {
      if (failEmail) throw new Error('transport unavailable');
      email.push(message);
    } } : undefined,
    log: { error: (...args) => logMessages.push(args) },
    url: path => `https://belaroprecision.com${path}`,
  });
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
