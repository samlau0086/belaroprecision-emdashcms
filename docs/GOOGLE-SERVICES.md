# Google 服务接入

## 已安装组件

- `@moorage/plugin-analytics` 固定版本 `0.4.4`，MIT 许可，支持当前 EmDash 1.7.1。使用其原有后台、Google 标签加载器、分类 Cookie 同意及 Consent Mode v2；项目适配代码在 `src/plugins/analytics.mjs`。
- 本地原生插件 `belaro-google-services` 提供 Search Console HTML 验证和 RFQ Google Ads 转化目标设置。配置保存在 EmDash 数据库，不需要 Google API 密钥。
- 本次接入提供站点验证、浏览器统计和转化事件，没有接入 OAuth 报表、Google 账户管理或自动创建广告。

后台入口：

1. `/_emdash/admin/plugins/analytics-consent/settings`：Analytics & Cookies，侧栏 Marketing 分组。
2. `/_emdash/admin/plugins-manager/belaro-google-services/settings`：「Belaro Google 服务」设置；也可从侧栏 Plugins 管理页进入。

首次安装或代码变更后需要重启 Astro 开发服务；生产部署需重新构建并重启。插件设置存入数据库后，网页缓存可能需要等待刷新；上游 Analytics 配置有约 30 秒进程缓存。不要修改 `node_modules`。

## Search Console

1. 在 Search Console 创建正式 HTTPS 地址的 **URL 前缀属性**。
2. 选择 HTML 标记验证，复制 `google-site-verification` 的 **content 值**，不要粘贴整个 `<meta>`。
3. 在「Belaro Google 服务」填写「Search Console HTML 验证 Token」并保存。
4. 部署后查看公开首页源代码，确认出现对应 meta，再到 Google 点击验证。验证通过后保留 Token。
5. 提交正式站点地图 `https://belaroprecision.com/sitemap.xml`。

**域名属性**必须按 Google 给出的步骤配置 DNS TXT；本插件不能代替 DNS 验证。localhost 无法代替正式域名完成验证。插件不会自动点击验证或保证索引收录。

## GA4 与同意设置

在 Analytics & Cookies：

1. Tracking tools → Google Analytics 填写 `G-...` Measurement ID。
2. Cookie banner → Audience 选择 **Everyone**，填写 `/cookie-policy/` 链接，保持 Analytics / Marketing 初始关闭。
3. 保持 GTM 等待访客选择的模式，避免使用立即加载或外部 CMP 模式，除非另有经过验证的同意方案。
4. 保存后用未登录的无痕浏览器验收；管理员、编辑模式和预览链接不会被计入。
5. 同意 Analytics 后查看 GA4 Realtime / DebugView。RFQ 后台成功保存才上报 `generate_lead`，可在 GA4 将其标为关键事件。

旧 `PUBLIC_GTM_ID` 不再读取；已有 `.env` 可以暂时保留该行，实际 ID 请迁到后台。本次没有改写本机真实 `.env`，也没有填写虚构 Google ID。

插件目前默认提供英文及部分欧洲语言的 Cookie 面板，尚无原生简体中文；可在后台自定义主标题、说明和按钮，但分类面板仍需上游中文支持或后续本地化适配。

## Google Ads 两种路径

### 直接 Google 标签

1. 在 Google Ads 创建网站转化操作，取得 Ads ID `AW-...` 和 Conversion label。
2. Analytics & Cookies → Google Ads 填写 `AW-...`。
3. 「Belaro Google 服务」→「Google Ads RFQ 转化目标」填写 `AW-123456789/ConversionLabel`。ID 必须与上一步一致，不一致不会发送。
4. 访客允许 Marketing 后，RFQ 成功保存会发送 `conversion`。拒绝或撤回后不发送。

不发送姓名、邮箱、电话、项目详情或图纸，也未实现增强型转化、离线转化上传、再营销受众或广告预算管理。

### GTM 或 GA4 导入

在 Analytics & Cookies 填写 `GTM-...`，在容器中自行配置 GA4 / Ads 标签与同意检查。RFQ 成功事件为 `generate_lead`，附带固定 `lead_source: rfq_form`。

**同一目标只选择一种发送路径**：容器已发送 GA4 时，插件 GA4 框留空；GTM 已发送 Ads 或使用 GA4 导入 Ads 时，本地 Ads 转化目标留空。否则可能重复计数。上游插件的电话、邮件链接统计独立于 RFQ，可在 Advanced 关闭 enquiries。

## 归因、撤回与数据

- Cookie 面板分别控制 Analytics 和 Marketing；旧广告偏好不自动转成新的统计授权。
- Marketing 允许后才保存及提交 `gclid`、`gbraid`、`wbraid`，保留原有 30 天归因期限；撤回清除浏览器记录及表单隐藏值，不删除已提交的询盘。
- `cookie_consent` 保存分类选择；上游插件可选择 6 或 12 个月，默认 6 个月。其同意日志保存在 EmDash 插件存储，按上游每日清理任务保留最多 12 个月。
- 页脚原「Advertising preferences / 广告偏好」按钮在标签启用时打开同一 Cookie 面板，可以拒绝或撤回。未配置任何统计工具时不加载 Google 标签。
- 浏览器屏蔽脚本或存储时仍可提交 RFQ。撤回后上游会清理常见统计 Cookie 并刷新页面。其他标签页通过本地广告偏好变化刷新，重新读取同意 Cookie。
- 网站原有 LiveChat、Google Fonts 和 Turnstile 不由这个统计插件控制，需要在政策中单独披露。
- 政策页面现有已发布正文由 EmDash 管理；启用真实标签前，需在后台审核并更新 Cookie / Privacy Policy，不能只改源码种子或假设插件自动改写已发布内容。

## 验证

```powershell
node --test tests/google-services.test.mjs tests/ad-attribution.test.mjs tests/rfq-emdash.test.mjs
node --test tests/google-services-browser.test.mjs
npm run build
```

浏览器测试使用真实插件生成的脚本和模拟 Google 响应，在内存页面验证拒绝、分类授权、RFQ 转化及移动端，不向真实 Google 账户发送数据，也不改写业务数据库。

官方参考：EmDash 的插件 API 以本项目安装的 1.7.1 类型和源码为准；Search Console 使用 Google 的站点所有权验证说明，Google 标签使用 Consent Mode 文档。上游插件说明保存在 `node_modules/@moorage/plugin-analytics/README.md`，仓库为 `moorage-dev/moorage` 的 `packages/plugin-analytics`。
