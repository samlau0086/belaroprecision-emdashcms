import { createPlugin as createAnalyticsPlugin } from '@moorage/plugin-analytics';
import { scriptJson } from './google-services.mjs';

// 保留上游完整后台与同意逻辑，仅公开事件路由所需的非敏感标识。
export function createPlugin() {
  const plugin = createAnalyticsPlugin();
  const collect = plugin.hooks['page:fragments'];
  return {
    ...plugin,
    hooks: {
      ...plugin.hooks,
      'page:fragments': {
        ...collect,
        handler: async (event, ctx) => {
          const result = await collect.handler(event, ctx);
          if (!result) return result;
          const fragments = Array.isArray(result) ? result : [result];
          const stored = await ctx.kv.get('config');
          const tools = stored?.tools ?? {};
          const ids = {
            ga4: /^G-[A-Z0-9]{4,20}$/.test(tools.ga4) ? tools.ga4 : '',
            gtm: /^GTM-[A-Z0-9]{4,12}$/.test(tools.gtm) ? tools.gtm : '',
            ads: /^AW-\d{6,15}$/.test(tools.ads) ? tools.ads : '',
          };
          return [...fragments, {
            kind: 'html',
            placement: 'head',
            html: `<script type="application/json" id="belaro-google-tools">${scriptJson(ids)}</script>`,
          }];
        },
      },
    },
  };
}
