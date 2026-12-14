import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import descriptor from 'emdash-resend-email';
import plugin from 'emdash-resend-email/sandbox';

const message = {
  to: 'sales@example.com',
  cc: ['review@example.com'],
  replyTo: 'buyer@example.com',
  subject: 'RFQ 测试',
  text: '询盘摘要',
  html: '<p>询盘摘要</p>',
};

function fixture(settings = {}, response = Response.json({ id: 'test-message-id' })) {
  const requests = [];
  const logs = [];
  return {
    requests,
    logs,
    context: {
      plugin: { version: descriptor.version },
      settings: { get: async key => settings[key] ?? null },
      http: { fetch: async (url, init) => {
        requests.push({ url, ...init });
        return response;
      } },
      log: { info: (...args) => logs.push(args) },
    },
  };
}

const deliver = context => plugin.hooks['email:deliver'].handler(
  { message, source: 'belaro-rfq' }, context,
);
const settings = { apiKey: 're_test_placeholder', fromEmail: 'rfq@example.com', fromName: 'Belaro Precision' };

test('Resend 注册邮件提供商并将 API Key 声明为 secret', async () => {
  assert.equal(descriptor.id, 'resend');
  assert.deepEqual(descriptor.allowedHosts, ['api.resend.com']);
  assert.deepEqual(descriptor.capabilities, ['network:request', 'hooks.email-transport:register']);
  assert.equal(descriptor.settingsSchema.apiKey.type, 'secret');
  assert.equal(descriptor.hooks[0].exclusive, true);
  const config = await readFile(new URL('../astro.config.mjs', import.meta.url), 'utf8');
  assert.match(config, /plugins:\s*\[resend,/);
});

test('Resend 通过 HTTPS 传递发件人、客户回复地址和完整正文，日志不含凭证或邮件内容', async () => {
  const host = fixture(settings);
  await deliver(host.context);
  assert.equal(host.requests.length, 1);
  const request = host.requests[0];
  assert.equal(request.url, 'https://api.resend.com/emails');
  assert.equal(request.method, 'POST');
  assert.equal(request.headers.Authorization, 'Bearer re_test_placeholder');
  assert.deepEqual(JSON.parse(request.body), {
    from: 'Belaro Precision <rfq@example.com>',
    to: message.to, cc: message.cc, reply_to: message.replyTo,
    subject: message.subject, text: message.text, html: message.html,
  });
  const log = JSON.stringify(host.logs);
  assert.match(log, /test-message-id/);
  for (const secret of [settings.apiKey, message.to, message.replyTo, message.text]) {
    assert.equal(log.includes(secret), false);
  }
});

test('Resend 缺少 Key 或发件地址时拒绝发送', async () => {
  for (const config of [{}, { apiKey: settings.apiKey }, { fromEmail: settings.fromEmail }]) {
    const host = fixture(config);
    await assert.rejects(deliver(host.context), /Resend is not configured/);
    assert.equal(host.requests.length, 0);
  }
});

test('Resend API 拒绝时向 EmDash 返回错误且不记录发送成功', async () => {
  for (const status of [401, 403, 429, 500]) {
    const host = fixture(settings, Response.json(
      { name: 'validation_error', message: '模拟服务端拒绝' }, { status },
    ));
    await assert.rejects(deliver(host.context), new RegExp(`Resend rejected the email \\(${status}`));
    assert.equal(host.logs.length, 0);
    assert.equal(host.requests.length, 1);
  }
});

test('Resend 网络失败向上游传播，不把未知投递结果当成成功', async () => {
  const host = fixture(settings);
  host.context.http.fetch = async () => { throw new Error('模拟网络中断'); };
  await assert.rejects(deliver(host.context), /模拟网络中断/);
  assert.equal(host.logs.length, 0);
});

test('本机 EmDash 后台列出 Resend 提供商和加密设置字段', {
  skip: !process.env.RESEND_TEST_URL,
}, async () => {
  const origin = new URL(process.env.RESEND_TEST_URL);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname), '仅允许本机开发服务');
  const auth = await fetch(new URL('/_emdash/api/auth/dev-bypass', origin), { redirect: 'manual' });
  assert.equal(auth.status, 200);
  const cookie = auth.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  assert.ok(cookie);
  const headers = { cookie };
  const providersResponse = await fetch(new URL('/_emdash/api/settings/email', origin), { headers });
  assert.equal(providersResponse.status, 200);
  const providers = await providersResponse.json();
  assert.ok(providers.data.providers.some(provider => provider.pluginId === 'resend'));
  const settingsResponse = await fetch(new URL('/_emdash/api/admin/plugins/resend/settings', origin), { headers });
  assert.equal(settingsResponse.status, 200);
  const settings = await settingsResponse.json();
  assert.equal(settings.data.schema.apiKey.type, 'secret');
  assert.equal(settings.data.schema.fromEmail.type, 'email');
  assert.equal(settings.data.schema.fromName.type, 'string');
});
