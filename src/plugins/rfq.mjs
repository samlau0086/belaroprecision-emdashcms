import { randomUUID } from 'node:crypto';
import { definePlugin, pluginResponse } from 'emdash';
import { parseRfqSettings, RFQ_REQUEST_LIMIT, safeRfqSubmission, validateRfqAttachment, validateRfqOptions } from '../lib/rfq-config.mjs';
import { localRfqAttachments } from '../lib/rfq-attachments.mjs';
import { rfqAdmin } from './rfq-admin-config.mjs';

const submissionStatuses = new Set(['new', 'in_progress', 'quoted', 'closed']);
const json = (status, value) => pluginResponse({
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  body: { kind: 'text', value: JSON.stringify(value) },
});

async function updateNotificationStatus(ctx, id, status) {
  try {
    const record = await ctx.storage.submissions.get(id);
    if (record) {
      await ctx.storage.submissions.put(id, {
        ...record,
        notificationStatus: status,
        notificationUpdatedAt: new Date().toISOString(),
      });
    }
  } catch {
    ctx.log?.error?.('RFQ notification status could not be saved', { submissionId: id });
  }
}

async function sendRfqNotification(ctx, id, data, attachment) {
  const recipient = process.env.BELARO_RFQ_NOTIFICATION_TO?.trim();
  if (!recipient || !ctx.email) {
    await updateNotificationStatus(ctx, id, 'not_configured');
    return;
  }

  const locale = data.locale === 'zh-cn' ? 'zh-cn' : 'en';
  const adminUrl = ctx.url('/_emdash/admin/plugins/belaro-rfq/inquiries');
  const lines = [
    locale === 'zh-cn' ? '收到新的 RFQ 询盘。' : 'A new RFQ inquiry has been received.',
    '',
    `Name: ${data.name}`,
    `Email: ${data.email}`,
    `Company: ${data.company}`,
    `Country/Region: ${data.country || '-'}`,
    `Phone: ${[data.phoneCountryCode, data.phone].filter(Boolean).join(' ') || '-'}`,
    `Process: ${data.process || '-'}`,
    `Material: ${data.material || '-'}`,
    `Quantity: ${data.quantity || '-'}`,
    `Tolerance / requirements: ${data.tolerance || '-'}`,
    `Requested documents: ${(data.documents || []).join(', ') || '-'}`,
    `Project details: ${data.details || '-'}`,
    `Drawing attached: ${attachment ? 'Yes' : 'No'}`,
    '',
    `Manage inquiries: ${adminUrl}`,
  ];

  try {
    await ctx.email.send({
      to: recipient,
      replyTo: data.email,
      subject: locale === 'zh-cn'
        ? `新 RFQ 询盘：${data.company}`
        : `New RFQ inquiry: ${data.company}`,
      text: lines.join('\n'),
    });
    await updateNotificationStatus(ctx, id, 'sent');
  } catch (error) {
    ctx.log?.error?.('RFQ notification delivery failed', {
      submissionId: id,
      reason: error instanceof Error ? error.name : 'UnknownError',
    });
    await updateNotificationStatus(ctx, id, 'failed');
  }
}

async function readRequestJson(route) {
  try {
    return JSON.parse(new TextDecoder().decode(route.input));
  } catch {
    return null;
  }
}

async function verifyTurnstile(form, route) {
  const secret = process.env.BELARO_TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return true;
  const hostname = process.env.BELARO_TURNSTILE_HOSTNAME?.trim();
  if (!hostname) return false;
  const token = form.get('turnstileToken');
  if (typeof token !== 'string' || !token) return false;
  const body = new URLSearchParams({ secret, response: token });
  const ip = route.requestMeta?.ip;
  if (ip) body.set('remoteip', ip);
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(5000),
    });
    const result = await response.json();
    return response.ok && result.success === true && result.action === 'rfq'
      && result.hostname === hostname;
  } catch {
    return false;
  }
}

export async function handleRfqSubmission(route, attachmentStorage = localRfqAttachments()) {
  const ctx = route;
  if (route.request.method !== 'POST') return json(405, { ok: false, error: 'METHOD_NOT_ALLOWED' });
  const bytes = route.input instanceof Uint8Array ? route.input : new Uint8Array();
  if (bytes.byteLength > RFQ_REQUEST_LIMIT) return json(413, { ok: false, error: 'REQUEST_TOO_LARGE' });
  const contentType = route.request.headers.get('content-type') || '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data;')) return json(415, { ok: false, error: 'UNSUPPORTED_MEDIA_TYPE' });

  let form;
  try {
    const request = new Request('http://emdash.local/rfq', { method: 'POST', headers: { 'Content-Type': contentType }, body: bytes });
    form = await request.formData();
  } catch {
    return json(400, { ok: false, error: 'INVALID_FORM_DATA' });
  }
  if (!await verifyTurnstile(form, route)) return json(400, { ok: false, error: 'VERIFICATION_FAILED' });

  const data = safeRfqSubmission(form);
  if (!data.name || !data.email || !data.company || !['on', '1', 'true'].includes(data.consent)) return json(400, { ok: false, error: 'REQUIRED_FIELDS_MISSING' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email) || data.email.length > 254) return json(400, { ok: false, error: 'INVALID_EMAIL' });
  if (form.getAll('attachment').filter(value => value instanceof File && value.name).length > 1) return json(400, { ok: false, error: 'ONE_FILE_ONLY' });

  let settings = {};
  try {
    const result = await ctx.content.list('rfq_settings', { limit: 100, where: { status: 'published' } });
    settings = parseRfqSettings(result.items ?? [], data.locale === 'zh-cn' ? 'zh-cn' : 'en');
    if (![settings.processOptions, settings.materialOptions, settings.quantityOptions, settings.documentOptions]
      .every(options => Array.isArray(options) && options.length > 0)) {
      return json(503, { ok: false, error: 'CONFIGURATION_UNAVAILABLE' });
    }
  } catch {
    return json(503, { ok: false, error: 'CONFIGURATION_UNAVAILABLE' });
  }
  const optionValidation = validateRfqOptions(data, settings);
  if (!optionValidation.ok) return json(400, { ok: false, error: optionValidation.error });

  const file = form.get('attachment');
  let attachment;
  if (file instanceof File && file.name) {
    const attachmentValidation = validateRfqAttachment(file);
    if (!attachmentValidation.ok) return json(400, { ok: false, error: attachmentValidation.error });
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    const id = randomUUID();
    const storedName = `${id}.${extension}`;
    try {
      await attachmentStorage.put(storedName, new Uint8Array(await file.arrayBuffer()));
    } catch (error) {
      ctx.log?.error?.('RFQ attachment save failed', {
        storage: attachmentStorage.kind,
        reason: error instanceof Error ? error.name : 'UnknownError',
      });
      return json(500, { ok: false, error: 'ATTACHMENT_SAVE_FAILED' });
    }
    attachment = { id, storedName, storage: attachmentStorage.kind, originalName: file.name.slice(0, 255), mimeType: 'application/octet-stream', size: file.size };
  }

  const id = randomUUID();
  try {
    await ctx.storage.submissions.put(id, {
      ...data,
      status: 'new',
      createdAt: new Date().toISOString(),
      notificationStatus: 'pending',
      ...(attachment ? { attachment } : {}),
    });
  } catch {
    if (attachment) {
      await attachmentStorage.delete(attachment.storedName).catch(() => {
        ctx.log?.error?.('RFQ orphan attachment cleanup failed', { attachmentId: attachment.id });
      });
    }
    return json(500, { ok: false, error: 'SUBMISSION_SAVE_FAILED' });
  }
  await sendRfqNotification(ctx, id, data, attachment);
  return json(201, { ok: true, id });
}

export function createPlugin(attachmentStorage = localRfqAttachments()) {
  return definePlugin({
  id: 'belaro-rfq',
  displayName: 'Belaro 询价表单',
  description: '接收 RFQ 表单并在 EmDash 中保存询盘及私有附件。',
  version: '1.0.0',
  capabilities: ['content:read', 'email:send'],
  admin: rfqAdmin,
  storage: {
    submissions: { indexes: ['status', 'createdAt', ['status', 'createdAt']] },
  },
  routes: {
    submit: {
      public: true,
      methods: ['POST'],
      request: { body: 'bytes', maxBytes: RFQ_REQUEST_LIMIT, headers: ['content-type'] },
      response: 'raw',
      handler: route => handleRfqSubmission(route, attachmentStorage),
    },
    submissions: {
      permission: 'plugins:manage',
      methods: ['GET'],
      request: { body: 'none' },
      response: 'raw',
      handler: async ctx => {
        const url = new URL(ctx.request.url);
        const status = url.searchParams.get('status') || '';
        const cursor = url.searchParams.get('cursor') || undefined;
        if (status && !submissionStatuses.has(status)) return json(400, { ok: false, error: 'INVALID_STATUS' });
        const result = await ctx.storage.submissions.query({
          ...(status ? { where: { status } } : {}),
          ...(cursor ? { cursor } : {}),
          orderBy: { createdAt: 'desc' },
          limit: 50,
        });
        return json(200, { ok: true, ...result });
      },
    },
    updateSubmission: {
      permission: 'plugins:manage',
      methods: ['PATCH'],
      request: { body: 'bytes', maxBytes: 4096, headers: ['content-type'] },
      response: 'raw',
      handler: async route => {
        const id = new URL(route.request.url).searchParams.get('id') || '';
        if (!/^[0-9a-f-]{36}$/i.test(id)) return json(404, { ok: false, error: 'NOT_FOUND' });
        const input = await readRequestJson(route);
        if (!input || typeof input !== 'object' || !submissionStatuses.has(input.status)) {
          return json(400, { ok: false, error: 'INVALID_STATUS' });
        }
        const record = await route.storage.submissions.get(id);
        if (!record) return json(404, { ok: false, error: 'NOT_FOUND' });
        const updated = { ...record, status: input.status, updatedAt: new Date().toISOString() };
        await route.storage.submissions.put(id, updated);
        return json(200, { ok: true, item: { id, data: updated } });
      },
    },
    attachment: {
      permission: 'plugins:manage',
      methods: ['GET'],
      request: { body: 'none' },
      response: 'raw',
      handler: async route => {
        const ctx = route;
        const id = new URL(route.request.url).searchParams.get('id') || '';
        if (!/^[0-9a-f-]{36}$/i.test(id)) return json(404, { ok: false, error: 'NOT_FOUND' });
        const record = await ctx.storage.submissions.get(id);
        if (!record?.attachment) return json(404, { ok: false, error: 'NOT_FOUND' });
        try {
          // 旧记录没有 storage 字段，按本地附件处理，不跨存储回退。
          if ((record.attachment.storage || 'local') !== attachmentStorage.kind) {
            return json(404, { ok: false, error: 'NOT_FOUND' });
          }
          const bytes = await attachmentStorage.get(record.attachment.storedName);
          return pluginResponse({
            status: 200,
            headers: {
              'Content-Type': 'application/octet-stream',
              'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(record.attachment.originalName)}`,
              'Cache-Control': 'private, no-store',
              'X-Content-Type-Options': 'nosniff',
            },
            body: { kind: 'bytes', value: new Uint8Array(bytes) },
          });
        } catch {
          return json(404, { ok: false, error: 'NOT_FOUND' });
        }
      },
    },
  },
  });
}
