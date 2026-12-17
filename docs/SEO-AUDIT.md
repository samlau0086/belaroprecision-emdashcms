# Sitemap SEO 审计与页面结构修复

审计对象：`https://belaroprecision.com/sitemap.xml` 及其列出的公开页面。

## 审计范围与方法

- 读取线上 XML sitemap，发现 58 个规范 URL，包含英文、中文业务页、博客文章与分类归档。
- 对站点地图页面执行 HTTP 抓取，检查状态、最终地址、Title、Meta Description、Canonical、H1 数量、标题层级及正文图片 Alt。
- 对照 Astro/EmDash 路由和 Cloudflare 快照生成逻辑定位问题来源。
- 线上公开 HTML 由已部署快照提供；源码修复要在重新构建快照并部署后才会反映到正式站点。

本轮没有 Google Search Console、Bing Webmaster Tools、Analytics、PageSpeed Insights 或 Lighthouse 的账户数据。因此不对收录状态、关键词排名、点击率、外链、Core Web Vitals 和真实用户性能作通过判断。

## 主要发现

### 高优先级：文章详情存在重复 H1

线上 `/post/3-axis-vs-32-vs-5-axis-cnc-machining/` 的正文主标题与文章 CMS 正文标题各输出一个 H1；对应中文文章也有相同结构。文章页应只由文章标题作为 H1，正文标题层级从 H2 开始。

处理：渲染时将 Portable Text 中的 H1 块降为 H2，不修改 CMS 原始内容；添加单元回归测试。

### 高优先级：文章 Meta Description 为空

抽查 sitemap 中的文章详情，页面标题和 canonical 存在，但 CMS excerpt 为空时 `<meta name="description">` 输出空字符串，社交分享描述也随之缺失。

处理：优先使用编辑提供的 excerpt；缺失时从 Portable Text 正文生成纯文本摘要；正文不可提取时回退到文章标题及博客说明。列表卡片共用摘要回退逻辑。

### 高优先级：分类页丢失分类上下文并指向错误 hreflang

线上英文及中文分类 URL 均显示通用的 Blog H1 和标题，没有显示当前分类名。路由已查出分类并过滤文章，但未将分类对象传给共用列表组件。分类页 hreflang 错误指向博客首页而非对应分类。

处理：将分类对象传入列表组件，生成分类专属 H1、Title 和 Description；分类路由不输出未经匹配验证的跨语言 hreflang。博客首页和已关联翻译的文章继续使用其有效语言替代链接。

### 中优先级：中文业务页面部分 SEO 标题未本地化

线上中文业务页的正文 H1 与描述为中文，但多个加工服务、能力、质量、行业、材料页的 `<title>` 仍为英文，造成页面主题与搜索结果语言信号不一致。

处理：在现有中文词典中补齐 sitemap 抽样发现缺失的页面标题译文；canonical 和页面 URL 不变。

### 中优先级：首页标题仍为旧快照

线上 `/` 仍显示 `Home | Belaro Precision`，与本地源码已设置的主题型英文标题不一致。原因是线上公开 HTML 使用预生成快照，本地源码修改本身不会改变线上输出。

处理：源码标题修复已在首页路由实现。需执行项目规定的 `npm run deploy:cloudflare` 后才会更新线上首页及 sitemap。

### 低优先级：CMS 内容与模板长期一致性

CMS 可编辑文章与静态页面模板并存。后续新增文章时应提供有意义的摘要，并让正文从 H2 开始；发布后的 CMS 内容变更需按快照发布流程同步上线。

## 已确认正常的信号

- sitemap 返回 XML，列出 58 个公开规范 URL。
- 抽样页面均有绝对 canonical，canonical 与 sitemap URL 的路径一致。
- 英文与中文业务页面采用独立 URL，业务页的 HTML hreflang 由公共布局输出。
- 图片检查中发现的空 Alt 多为被 `aria-hidden` 包裹的装饰性图片或品牌标记；未据此将其一概判为缺陷。重要正文图片应保留描述性 Alt。
- Sitemap 生成逻辑会从实际渲染 HTML 排除 noindex 和非自规范页面；不伪造 `lastmod`。

上述检查不等于 Google 已收录页面，也不代表 Search Console 中不存在重复规范页或抓取错误。

## 验收建议

部署后重新抓取 sitemap 全部 URL，并检查：

1. 所有 sitemap URL 返回 200 且无非预期跳转。
2. 每页仅一个与页面主题一致的 H1。
3. 所有可索引页面有非空、独特的 Title 和 Description。
4. Canonical 自引用，且与 sitemap URL 一致。
5. 每组 hreflang 仅在语言页面内容对应且 URL 相互匹配时输出。
6. 在 Google Search Console 检查 Sitemap、网页索引和 Core Web Vitals 报告。
