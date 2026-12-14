import { resolveLiveChatConfig } from './lib/livechat-config.mjs';

export const site = {
  name: 'Belaro Precision',
  shortName: 'BELARO PRECISION',
  legalName: 'Shenzhen GEEKMATE Technology Co., Ltd.',
  legalNameZh: '深圳市极客码头科技有限公司',
  location: "Shajing, Bao'an District, Shenzhen, Guangdong, China",
  factoryLocation: 'Mingsheng Machinery Factory, Building A, Yonglida Smart Industrial Park, No. 115 Xinhua South Road, Xinhe Community, Wanjiang Subdistrict, Dongguan, Guangdong, China',
  domain: 'https://belaroprecision.com',
  email: 'sales@belaroprecision.com', // Replace with your monitored business email.
  phone: '', // Add only a published business number.
  whatsapp: '+86 186 8218 8709',
  whatsappUrl: 'https://wa.me/8618682188709',
  description: 'Precision CNC machining for OEM manufacturers. Drawing-based components for industrial machinery and automation applications.',
};

export const googleTagManagerId = (import.meta.env.PUBLIC_GTM_ID || '').trim();
export const turnstileSiteKey = (import.meta.env.PUBLIC_TURNSTILE_SITE_KEY || '').trim();

// 公开配置在构建时读取，修改平台变量后需重新构建部署。
export const liveChat = resolveLiveChatConfig({
  PUBLIC_LIVECHAT_ENABLED: import.meta.env.PUBLIC_LIVECHAT_ENABLED,
  PUBLIC_LIVECHAT_SCRIPT_URL: import.meta.env.PUBLIC_LIVECHAT_SCRIPT_URL,
  PUBLIC_LIVECHAT_CHANNEL_ID: import.meta.env.PUBLIC_LIVECHAT_CHANNEL_ID,
});

