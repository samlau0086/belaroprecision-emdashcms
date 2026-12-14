import { definePlugin } from 'emdash';

export const googleSettingsSchema = {
  searchConsoleToken: {
    type: 'string',
    label: 'Search Console HTML 验证 Token',
    description: '仅填写 google-site-verification 的 content 值，用于 URL 前缀属性；域名属性请到 DNS 添加 Google TXT 记录。',
  },
  adsConversionDestination: {
    type: 'string',
    label: 'Google Ads RFQ 转化目标',
    description: '可选，格式 AW-123456789/AbCdEf。需同时在 Analytics & Cookies 启用相同 Ads ID。若由 GTM 或 GA4 导入管理该转化，请留空，避免重复统计。',
  },
};

export function verificationToken(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{10,256}$/.test(value.trim()) ? value.trim() : '';
}

export function conversionDestination(value) {
  return typeof value === 'string' && /^AW-\d{6,15}\/[A-Za-z0-9_-]{1,100}$/.test(value.trim()) ? value.trim() : '';
}

export function scriptJson(value) {
  return JSON.stringify(value).replaceAll('<', '\\u003c').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');
}

export function createPlugin() {
  return definePlugin({
    id: 'belaro-google-services',
    version: '1.0.0',
    admin: { settingsSchema: googleSettingsSchema },
    capabilities: ['hooks.page-fragments:register'],
    hooks: {
      'page:metadata': async (_event, ctx) => {
        const token = verificationToken(await ctx.settings.get('searchConsoleToken'));
        return token ? [{ kind: 'meta', name: 'google-site-verification', content: token }] : [];
      },
      'page:fragments': async (_event, ctx) => {
        const destination = conversionDestination(await ctx.settings.get('adsConversionDestination'));
        return [{
          kind: 'html',
          placement: 'head',
          html: `<script type="application/json" id="belaro-google-services">${scriptJson({ destination })}</script>`,
        }];
      },
    },
  });
}
