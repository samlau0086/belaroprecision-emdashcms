# Belaro Precision — Astro 企业网站

> **当前架构状态（2026-12-15）**：本地默认使用 Astro 6 SSR + Node standalone、SQLite 和文件存储；Cloudflare Worker `belaro-precision` 使用 D1、R2、Session KV，正式域名为 `belaroprecision.com`。网站内容已导入，D1 已只读核实有 7 篇文章和 1,537 条网站区块。新增公开 HTML 快照构建与管理员动态分流，部署命令会先完成快照生成；线上生效状态以部署验收为准。RFQ 已增加 PRIVATE_FILES 私有 R2 适配；历史附件迁移、真实发信、外部媒体迁移和完整验收仍需完成。后台为 `/_emdash/admin`，RFQ 完整请求体上限 8 MiB。


## 1. 项目简介与当前状态

面向工业 OEM 客户的响应式 B2B 网站，使用 Astro、EmDash CMS 和原生 CSS，包含企业展示页面和 RFQ（询价）表单。开发文档使用简体中文，网站业务页面提供英文与简体中文版本；Blog 正文由 EmDash 管理。2026-12-14 已从本机 WXR 导入全部 7 篇历史文章、3 组翻译关联及 15 个独立媒体；WordPress 历史存档内容已清空回收站并移除集合。评论由 EmDash 原生工作流管理，网站扩展支持多层回复及赞同/反对；旧后台代码、配置与工具已清理。

历史迁移采用数据库副本试导入、原始正文逐段校验、媒体 SHA256 校验及不覆盖内容的种子导入。当前数据库备份为 `data/backups/before-wxr-final/emdash.db`，迁移包为 `migration/verified-wxr-20261214-final/`。这些路径只在本机存在且已忽略提交；部署时需要同步实际数据库和 `data/uploads/`，不能只部署代码。详细步骤和验证边界见 [历史内容与清理记录](docs/CONTENT-MIGRATION.md)。

网站生产默认采用 Astro SSR 和 Node.js standalone；Cloudflare staging 使用 Astro Cloudflare adapter、D1、R2 与 Session KV。`/zh-cn/` 中文页面复用 Astro 页面模板和本地语言数据作为初始内容，运行时再读取 EmDash 网站区块。模板和词典负责页面结构及默认内容；已迁入内容不会因修改词典自动更新。内部业务链接按当前语言增加 `/zh-cn/` 前缀；脚本、样式、代码及表单提交值保持稳定英文值。Blog 文章运行时使用 EmDash。

Astro i18n 已声明 `en` 和 `zh-cn`，使 EmDash 后台能管理两种文章语言及分类。Blog 列表分别查询两个语言集合，文章按原生翻译组切换；没有中文译文的文章不生成虚假中文地址。现有 `site_sections`、首页与 `rfq_settings` 继续显式查询原生 `en` 记录，通过既有页面路径或自定义语言字段区分中英文，避免启用 i18n 后漏读已有业务内容。开发模式对原生正文编辑器统一预构建 TipTap/ProseMirror 依赖，避免重复插件实例导致正文空白。

后台开发模式同时预构建管理主入口，并排除 `node_modules` 的 React 热更新转换，避免大型依赖重复转换。每个工作区只启动一个开发服务，等待终端显示 `ready` 后访问 `http://localhost:4321/_emdash/admin`；端口占用时直接报错。加载停滞排查及只读浏览器回归命令见 [后台加载排查](docs/EMDASH-MIGRATION.md#后台停留在-loading-emdash)。

Blog 中英文列表及分类归档的条目图片使用对应文章的 EmDash `featured_image` 封面字段；没有可用封面地址时，统一显示 `src/assets/images/blog/no-image-placeholder.webp`，源图为用户提供的根目录 `NoImagePlaceHolder.webp`。占位图通过 Astro Image 生成响应式资源，不再使用零件图片代替文章封面。

### Blog 评论与回复（2026-12-14）

文章页已接入 EmDash 多层回复，回复本身可以继续回复，支持选择回复对象和取消回复。赞同与反对互斥，支持撤回、方向切换和刷新恢复；匿名投票按浏览器 Cookie 识别，每 10 分钟限制 60 次请求。评论继续使用 EmDash 原生审核、反垃圾及提交限流，列表分页加载，手机端限制视觉缩进。详情、接口、可选 CAPTCHA 和验证命令见 [Blog 评论维护](docs/BLOG-COMMENTS.md)。

EmDash 已固定为 1.7.1，安装、启动及构建会自动应用多层回复兼容补丁；升级前必须重新审核补丁和运行评论回归。无需新增数据库表或手动迁移。新增可选 `EMDASH_TURNSTILE_SECRET_KEY` 与已有 `PUBLIC_TURNSTILE_SITE_KEY` 配套用于评论验证。

### 全站中文与语言切换（2026-12-06）

21 个业务与政策页的路由映射维护在 `src/lib/site-paths.mjs`，英文路径不变，中文使用 `/zh-cn/` 前缀，例如 `/zh-cn/about/`。`src/pages/zh-cn/index.astro` 与 `src/pages/zh-cn/[...path].astro` 复用对应英文页面模板，页面根据当前路径选择语言包。页头下拉菜单按当前页面在对应中英文版本之间切换，英文入口始终返回无语言前缀的英文地址，中文入口始终使用 `/zh-cn/`；下拉图标与文字在同一 flex 行内垂直居中。

中文页的品牌首页、导航、页脚和正文业务链接保留中文前缀，并保留查询参数及锚点；不改写图片、CSS、字体、附件、外链或未知路由。语言菜单中的 English 入口始终指向英文版。页面的 `lang`、Canonical、hreflang 与 Open Graph locale 对应当前语言。表单选项的显示文案可翻译，但提交值保持原文；脚本及代码不做字符串替换。Blog 只本地化公共导航等界面，正文与其语言关联由 EmDash 原生翻译组管理，不盲目生成文章的中文链接。第三方客服界面和脚本动态生成的提示不属于静态文案转换，需在各自组件中维护。

中文文案统一在 `src/data/site-zh-cn.generated.json` 维护，键为完整英文原文，值为对应中文；已有模板的英文内容可由构建流程自动映射，新增页面不需要增加一组逐页中文文件。新增文案时按页面运行结果补齐英文原文映射，并注意句子变动会影响对应词条匹配；数字、材料型号、法定名称和表单提交值需单独审核，不能将自动翻译结果直接视为企业事实确认。`src/locales/en/` 是当前模板的英文基准文案数据，不再要求维护对应的中文目录。多语言页面与可视化编辑需针对当前 SSR 服务验证。

含 `<em>`、`<strong>` 等内联格式的标题/段落可用整句词典键，格式边界以 `[[em_0]]...[[/em_0]]` 保存；需要换行时使用 `[[br]]`。About 页的复合标题使用 `createPageI18n().formatted()` 一次匹配整句，再由模板输出普通文本、`<br>` 与 `<em>`，开发模式无需等待构建。

`formatted()` 同时处理带单个 `[[br]]` 和不带换行的单个 `em_0` 强调标题；英文标题保留词间空格，中文保留词典中的强调位置。执行 `node --test tests/formatted-i18n.test.mjs` 检查这两种结构的中英文解析，防止格式标记作为可见文字输出。


## 2. 技术栈与依赖

| 项目 | 实际配置与用途 |
| --- | --- |
| 前端框架 | Astro 6 SSR；Node.js standalone adapter |
| 内容管理 | EmDash 1.7；SQLite 数据库、本地媒体存储，42 个中英文业务与政策页的网站区块及首页独立字段 |
| 语言与模块 | Astro 模板、TypeScript、JavaScript ESM |
| 构建工具 | Astro CLI / Vite |
| 包管理器 | npm，存在 `package-lock.json`，锁文件格式为 3 |
| 样式 | 原生全局 CSS、组件局部样式、CSS 自定义属性；未使用 UI 框架 |
| 国旗与电话区号 | `flag-icons`：声明 `^7.6.0`、锁定 `7.6.0`；`libphonenumber-js`：声明 `^1.13.15`、锁定 `1.13.15` |
| HTML 处理 | `linkedom` 用于 SSR 页面区块绑定、Blog 正文白名单清理和 Agent Markdown 正文提取，`turndown` 将 HTML 转为 Markdown |
| TypeScript 配置 | 继承 `astro/tsconfigs/strict`，定义 `@/*` 到 `src/*` 的别名；TypeScript `5.9.3` 为间接依赖 |
| 内容后台 | EmDash 管理站点、Blog 正文及语言关联、RFQ 配置与询盘 |
| 测试 | Node.js 内置 `node:test`、`node:assert/strict`；浏览器测试使用 Playwright 和 Chromium |

EmDash 提供站点内容管理后台、SSR 集成和 SQLite 数据库；业务页面通过 `BaseLayout` 将模板中的文案和图片绑定真实 CMS 字段。RFQ 由 EmDash 原生插件接收并存入插件私有存储，附件在 Cloudflare 使用 PRIVATE_FILES 私有 R2，在 Node 使用私有目录；Blog 正文及媒体已迁入本机 EmDash，生产部署与备份边界见迁移文档。

邮件支持 `emdash-resend-email` 0.1.0，通过 Resend HTTPS API 发送 RFQ 通知和系统邮件。在 EmDash 后台 Plugins 中打开 `resend` 设置，填写 API Key、已验证域名下的发件邮箱及可选发件人名称，然后在 Settings → Email 选择 `resend` 并发送测试邮件。运行环境必须设置 `EMDASH_ENCRYPTION_KEY`；RFQ 接收地址仍由 `BELARO_RFQ_NOTIFICATION_TO` 指定。完整配置、密钥备份和部署说明见 [Resend 邮件配置](docs/EMDASH-MIGRATION.md#resend-api-邮件配置)。

## 3. 目录结构

Git 提交边界：`wrangler.jsonc` 保留在版本管理中，用于记录 Cloudflare 资源绑定及非敏感配置；真实密钥不得写入其中。Wrangler 本地密钥文件 `.dev.vars`、`.dev.vars.*`、EmDash 导出包 `*.emdash`，以及已有的 `data/`、`.wrangler/` 和 `.env` 文件均忽略提交；`.env.example` 与 `.dev.vars.example` 可作为不含真实密钥的示例文件提交。忽略规则不会自动取消对已跟踪文件的跟踪。

```text
.
├── AGENTS.md                 # 项目开发规范
├── README.md                 # 项目说明与核查记录
├── package.json              # 依赖与 dev/build/preview 脚本
├── package-lock.json         # npm 依赖锁文件
├── astro.config.mjs          # SSR、EmDash 与 Node/Cloudflare adapter 配置
├── wrangler.jsonc            # Cloudflare staging Worker、D1、R2 与 KV 绑定
├── src/live.config.ts        # EmDash Live Collection 配置
├── seed/seed.json            # EmDash 内容模型及示例记录
├── tsconfig.json             # TypeScript 严格配置及路径别名
├── src/
│   ├── config.ts             # 站点公开信息、Turnstile 与客服配置
│   ├── layouts/BaseLayout.astro # 页面外壳、SEO、字体、移动导航脚本
│   ├── pages/                # 首页及服务、零件、行业、质量、企业和询价页面
│   ├── components/           # 页头、页脚、轮播、零件示意图及表单字段等
│   ├── assets/images/        # 交由 Astro 构建优化的 WebP 摄影原图
│   ├── data/                 # Machined Parts 分类、评审内容与 images.ts 图片映射
│   ├── locales/              # en/ 与 zh-cn/ 页面级 JSON 语言包及 common.json
│   ├── lib/page-i18n.ts      # 语言识别、语言包读取、插值与内部链接本地化
│   ├── lib/                  # CMS 绑定、博客、RFQ、评论与国家数据
│   └── styles/global.css     # 全局样式和响应式规则
├── tests/                    # 表单单元测试及浏览器测试
├── .astro/                   # Astro 生成目录，Git 忽略
├── dist/                     # Node SSR 构建产物，Git 忽略
└── node_modules/             # 本地依赖，Git 忽略
```

目标部署平台为 Cloudflare。Worker 使用名称带 staging 的 D1/R2 资源，网站内容已经导入，正式站点地址已配置；RFQ 新附件通过 PRIVATE_FILES 写入私有 R2。仓库没有 GitHub Actions 自动发布，推送代码不会触发本仓库自动部署；本地 `npm run deploy:cloudflare` 会先构建并生成公开快照，成功后再部署。`Dockerfile` 与 `compose.yaml` 仅供手动 Node 运行。详见 [部署说明](docs/DEPLOYMENT.md) 与 [公开快照操作指南](docs/PUBLIC-SNAPSHOTS.md)。当前没有 CHANGELOG.md 或嵌套 AGENTS.md。

Git 忽略依赖、构建缓存、EmDash 自动生成的 `.emdash/` 与 `emdash-env.d.ts`、合并种子 `seed/site.json` 与 `seed/rfq.json`、运行数据、迁移和翻译备份、SQLite 文件及其 WAL/SHM 文件、根目录 `.tmp*` 临时产物、日志和测试报告。基础种子、网站区块种子及绑定、`.agents/` skills、`.mcp.json` 和 `.env.example` 继续版本管理。忽略规则不会自动移除已暂存文件；清理索引时仅移除生成文件的跟踪，保留本机文件及其他暂存内容。

## 4. 已有页面与功能边界

公共内容容器 `.container` 在 701px 及以上使用 `width: min(1400px, calc(100% - 48px))`，居中且保留两侧各 24px 边距；700px 及以下沿用 `min(100% - 36px, 560px)`。这里的 1400px 为宽度上限，不是强制最小宽度。Blog 英中列表、分类归档、详情正文与评论区也采用 1400px 内容上限，外层最大 1448px（含左右各 24px 内边距）；标题区与全宽 Hero 的内部容器同步对齐。Blog 移动端边距保持不变；ACF 显式选择的 `wide` 仍为最大 1440px，`full_width` 仍铺满页面。源码样式回归检查：`node --test --test-name-pattern '公共|源码' tests/content-width.test.mjs`；成功构建后执行完整检查：`node --test tests/content-width.test.mjs`。

网站品牌名称统一使用 **Belaro Precision**，不得简称为 Belaro；全大写场景使用 **BELARO PRECISION**。该约定适用于页面正文、导航链接、栏目标题、SEO 描述、无障碍文案及装饰水印；页头和页脚可保留上下两行组成的完整品牌标志。域名、邮箱、资源路径、接口名称和已有浏览器存储键保持原值，不属于品牌展示简称。Blog 文章内容由 EmDash 后台维护，发布时也应遵循此命名约定。构建后执行 `node --test tests/brand-name.test.mjs`，检查源码和所有 HTML 页面的品牌展示。

页眉和页脚品牌图标统一使用 `src/assets/images/belaroprecision-logo.webp`，通过 Astro `Image` 输出优化资源；桌面端以 80×56px、700px 及以下以 64×48px 显示，使用 `object-fit: cover` 等比放大并裁去原图上下留白，保留完整图案和右侧 BELARO / PRECISION 文字。页脚图标使用白底承托，以保持深色背景下的辨识度。

| 路由 | 当前实现 |
| --- | --- |
| `/` | 首页，按首屏定位、采购需求匹配、核心服务、代表性零件、能力概览、质量检验、目标应用、合作流程、FAQ 与询价入口组织 |
| `/machined-parts/` | 六类按图加工零件展示、应用方向、工艺归类、图纸评审要点、询价准备资料和 FAQ；三项需求评审均配图，Quantity & delivery 复用 Production 的分隔托盘批量零件图；零件图片为代表性视觉参考，不代表客户案例或库存产品 |
| `/services/` | CNC 铣削、车削及小批量生产介绍；锚点为 `milling`、`turning`、`production` |
| `/services/cnc-machining/` | CNC 综合加工服务与 Google Ads 落地页：首屏报价入口、无固定 MOQ 与附条件的 24 小时回复目标、工艺与零件示例、质量评审、四步合作流程、FAQ 和页内 RFQ |
| `/services/production/` | OEM 与小批量生产专页，包含需求对齐、生产流程、重复订单、检验要求和项目讨论入口 |
| `/services/cnc-milling/` | 独立 CNC Milling 服务页，包含 3-Axis CNC Machining、3+2 CNC Milling、Simultaneous 5-Axis CNC Machining、典型零件、图纸评审、材料与表面要求、合作流程、FAQ 和页内 RFQ；页头、正文及页脚询价入口均锚定本页 `#rfq-form`，默认预选 CNC Milling，可手动更改 |
| `/services/cnc-turning/` | 独立 CNC Turning 服务页，包含典型零件、图纸评审、材料与表面要求、合作流程、FAQ 和车削询价入口；5 张用户交付图位于 `src/assets/images/pages/cnc-turning/`，Hero 使用现有图作等比裁切背景，正文完整等比展示。共享磨削轴颈图已接入；Quantity & repeat orders 复用螺纹接头小批量包装图，四项评审均配图，详见 [图片需求与接入记录](docs/image-requirements/cnc-turning.md) |
| `/materials/aluminum-cnc-machining/` | 铝合金 CNC 加工页，包含加工能力、牌号、典型零件、加工工艺、公差与质检、表面处理、订单生产、FAQ 和页内图纸 RFQ；桌面与移动端 Materials 下拉菜单及页脚提供入口 |
| `/materials/stainless-steel-cnc-machining/` | 不锈钢 CNC 加工页，包含加工能力、303/304/316/316L/17-4 PH 询价牌号、典型零件、加工工艺、公差与质检、表面处理、订单生产、FAQ 和页内图纸 RFQ |
| `/materials/brass-cnc-machining/` | 黄铜独立页，重点说明 C360 含铅要求、螺纹与密封接口、毛刺、镀层与最终尺寸 |
| `/materials/carbon-alloy-steel-cnc-machining/` | 碳钢与合金钢独立页，重点说明 1018/1045/4140、材料状态、热处理顺序、硬度与防锈 |
| `/materials/titanium-cnc-machining/` | 钛材独立页，重点说明 Grade 2/5、追溯、薄壁与刀具可达性、表面验收和资质边界 |
| `/materials/engineering-plastics-cnc-machining/` | 工程塑料独立页，重点说明使用环境、具体牌号与填充、尺寸稳定性、功能配合和清洁包装；已接入 16 张 AI 示意图，Hero 背景、正文等比；导向件图已补齐，详见[接入记录](docs/image-requirements/engineering-plastics-cnc-machining.md#实际接入记录) |
| `/services/secondary-processes/` | 配套工艺专页，说明通过东莞及深圳供应商网络协调磨削、热处理、表面处理及其他二次工艺的方式、询价资料和能力边界 |
| `/industries/` | 自动化、工业机械、液压/气动、实验室与测试设备四个目标领域的应用说明、应用场景示意图、零件分类链接、图纸评审重点、加工与配套工艺入口、RFQ 清单及 FAQ；不代表已有客户关系或行业认证 |
| `/quality/` | 图纸与材料确认、公差可行性、检测方法与环节、文件范围、首件/抽检/全检约定、偏差处理、包装标识七项质量说明；设备与文件能力按项目核实，没有在线检验管理功能 |
| `/about/` | 法定英文名称、沙井所在地、业务身份、自有加工与外协范围、车间/设备/团队资料说明、OEM 订单配合、外协管理约定、邮箱与 WhatsApp、质量评审与 FAQ |
| `/contact/` | 询价字段、国家搜索、电话区号、材料自定义输入、单附件上传、Turnstile 与 GraphQL 提交 |
| `/blog/` | 构建时生成全部已发布英文文章的列表及分类链接；中文入口 `/zh-cn/blog/` |
| `/category/<slug>/` | 构建时生成分类归档，展示该分类全部已发布文章 |
| `/post/<slug>/` | SSR 读取 EmDash Portable Text 正文、媒体和翻译关联，评论支持层级回复与 up/down vote |
| `/blog/article/<slug>/`、`/blog/article/?slug=...` | 旧文章链接兼容入口，分别通过服务器重定向或浏览器替换至新路径 |
| `/privacy-policy/` | 询价数据、技术文件、第三方服务、跨境处理、保留与权利请求说明 |
| `/cookie-policy/` | 浏览器存储、字体/图片请求、安全服务及当前未启用广告与统计标签的说明 |
| `/terms-of-use/` | 网站使用、按图评审、询价与订单边界、图纸权属及定制件商业条款说明 |

公共组件包含桌面/移动导航、页脚、年份更新和章节标题。页头的 Capabilities 支持桌面端悬停/键盘聚焦下拉，并在移动菜单中展示 CNC Milling、3-Axis CNC Machining、3+2 CNC Milling、5-Axis CNC Machining、CNC Turning、Secondary Processes 和 OEM & Low-Volume Production 子链接；页头、移动菜单、页脚和首页均提供 Machined Parts 入口。轮播支持约 7 秒自动切换、前后按钮、分页、暂停、方向键和触摸滑动；悬停、内部焦点、页面隐藏或离开视口时暂停计时，减少动态效果的 CSS 会关闭过渡。禁用 JavaScript 时显示首张轮播；询价提交需要 JavaScript。

首页按九个业务模块组织：首屏定位、采购需求匹配、核心加工服务、代表性零件、加工能力概览、质量与检验、目标应用、合作流程、FAQ 与询价入口。能力概览将 3 轴 CNC 铣削、3+2 定位铣削、联动五轴 CNC 铣削和 CNC 车削作为已确认工艺；材料、尺寸、公差与批量须按图纸和项目要求评审，不在首页展示未经确认的固定范围。Machined Parts 页面使用按类别整理的代表性图片和细节图，作为视觉参考，不宣称为客户案例或库存产品。

全站页头在 PC 和移动端均持续吸顶，并为锚点定位及询价、政策侧栏预留导航高度；移动菜单超出可视高度时可独立滚动。公共布局通过 `BackToTop.astro` 提供右下角返回顶部图标按钮：向下滚动达到一个视窗高度后显示，回到首屏时隐藏，点击平滑返回页顶；触摸和鼠标点击不强制转移焦点，键盘或辅助技术激活则在返回顶部完成后将焦点移至品牌链接。系统开启减少动态效果时立即返回。按钮适配手机安全区域，无 JavaScript 时保持隐藏。可执行 `node --test tests/site-navigation.test.mjs` 验证吸顶、菜单、锚点和返回顶部交互。

返回顶部按钮的悬停变色仅在支持 hover 的精细指针设备上启用，触屏保持橙色边框并通过单次轻触返回顶部，避免第一次轻触仅激活悬停状态。导航回归测试使用独立触屏上下文和 `tap()`，覆盖默认平滑滚动、减少动态效果及重复返回顶部；运行前先执行 `npm run build`。真实手机浏览器仍需在部署后验收。

针对 iPhone Safari 单次点击后未返回顶部的兼容情况，按钮不再在滚动前强制聚焦品牌链接；平滑滚动发起 1.2 秒后若仍未到顶，会回退为立即返回，即使按钮在进入首屏后已隐藏也继续检查。用户再次触摸、按键、滚轮操作或离开页面时会取消待执行的回退，避免干扰后续操作。专项回归执行 `node --test tests/back-to-top.test.mjs`，覆盖单次触摸、平滑滚动无效及中途停滞、键盘焦点与用户取消；在已安装 Playwright WebKit 的环境中，PowerShell 执行 `$env:BACK_TO_TOP_BROWSER='webkit'; node --test tests/back-to-top.test.mjs; Remove-Item Env:BACK_TO_TOP_BROWSER` 可运行 WebKit 对照。这些模拟测试不代替 iPhone 12 Safari 真机验收；项目锁文件仍未声明 Playwright，未新增依赖或配置项。

移动菜单在 1100px 及以下打开时，页头下方显示深色半透明遮罩，菜单保持在遮罩上方；页面背景暂停滚动及键盘、鼠标交互，菜单自身仍可滚动。点击遮罩、再次点击菜单按钮、按 Escape 或选择菜单链接均会关闭；遮罩和 Escape 关闭后焦点回到菜单按钮。切回桌面布局或通过浏览器历史恢复页面时自动清理展开状态，关闭菜单后保留页面滚动位置。无 JavaScript 时遮罩保持隐藏，无新增依赖或环境变量。

2026 年 11 月 11 日遮罩验证：`npm run build` 通过，生成 14 页；`node --test tests/site-navigation.test.mjs tests/site-typography.test.mjs` 两项通过，覆盖 320–1440px 的八种宽度、滚动后展开时页头及菜单的位置、遮罩点击、Escape、背景滚动与交互恢复、菜单独立滚动、同页锚点和桌面断点切换。补充首屏菜单位置断言后单独重跑导航测试通过；390px 首屏及滚动后遮罩截图已复核。全站最小字号仍为 16px，无横向溢出。构建和浏览器测试在沙箱外执行，测试阻断外部网络；未进行真实手机设备验收或生产部署，未执行项目尚未配置的独立类型检查与 ESLint。

2026 年 11 月 10 日验证：`npm run build` 通过，生成 14 个页面；`node --test tests/site-navigation.test.mjs` 通过，覆盖 320、390、700、701、1024、1100、1101、1440px，以及按钮键盘操作、视窗高度变化、平滑滚动、减少动态效果、菜单滚动、锚点、侧栏与无 JavaScript 行为。首页和 Machined Parts 两项既有浏览器测试通过，390px 与 1440px 滚动截图已复核。构建与首次测试受沙箱 `spawn EPERM` 阻止，获准在沙箱外重试；测试阻断外部网络，未部署。项目没有独立类型检查与 ESLint 脚本，本次未执行这两项。
首页 SEO 标题由路由模板单独维护，不使用 EmDash 页面条目的编辑器标签；英文标题为 `CNC Machining for OEM Parts | Belaro Precision`，中文标题按页面语言本地化。EmDash 首页标题字段仅作为内容管理标签，避免泛化的 “Home” 覆盖搜索结果标题。首页由轮播首屏提供唯一 H1，后续业务主题以顺序明确的 H2/H3 组织；首页描述、Canonical、hreflang 和 Open Graph 仍由公共布局输出。调整标题或内容主题时，应保持 title、H1、描述和实际页面服务一致。

首页采购区域下方展示两项对外优势：完整的图纸询价以 24 小时内报价回复为目标，并支持无最低起订量（No MOQ）。这些内容是报价与订单沟通承诺，具体回复仍取决于资料完整度与项目评审。

首页四步 RFQ 流程为“提交图纸、技术评审与报价、确认生产、检验交付”，使用橙色顶部边框和白色卡片，卡片间以箭头连接。宽度大于 900px 时横向排列、箭头向右；900px 及以下纵向排列、箭头向下。流程使用有序列表，装饰箭头对辅助技术隐藏，无需 JavaScript。

首页“代表性零件”、CNC Milling“典型零件”和 CNC Turning“典型零件”卡片直接复用 `public/images/machined-parts/` 中六类零件的主图，并通过 `src/data/machined-parts.ts` 的 `image` 字段保持类别与图片映射一致。

Quality 页面按七项采购问题提供主题锚点、评审要点和询价入口，已移除未经确认的固定公差范围和虚构的报告样本展示。检测方法示例不代表实际设备资产；设备、校准状态、文件可用性与检验覆盖率须在报价和订单阶段确认。当前缺少经企业核实的设备清单和报告样本，页面不承诺默认提供全部文件、正式 FAI/PPAP 或认证，后续取得确认资料后再补充。

2026 年 11 月 23 日 Quality 配图补齐：用户 `webp/` 的 3 张新增图原样复制至 `src/assets/images/pages/quality/`，分别接入测量可达性、检验覆盖和偏差隔离评审区域。加上已复用图纸评审图及 6 张保留图，10 个规划图位均已展示；四个单图主题采用桌面图文双列、手机上下排列，新增图等比完整显示并懒加载，报告原图入口保持不变。来源和实际能力仍须核实，详见 [Quality 图片接入记录](docs/image-requirements/quality.md#5-实际接入记录)。

本轮 `npm run build` 及 Quality、跨页复用、来源标签共 3 项测试通过；320–1440px 布局检查和 390px/1440px 新增图位截图复核完成。未新增依赖或环境变量，未部署。

About 页面区分自有 CNC 加工能力和通过东莞、深圳供应商协调的二次工艺，并列出外协范围确认、图纸及批次交接、回件检查和偏差处理等需按订单确认的控制要求。联系方式复用 `src/config.ts`，不在 About 显示中文法定名称。页面已接入用户提供的车间场景图片作为加工与检验语境展示；设备型号清单和团队资料仍未公开，具体设备、人员及图片来源真实性仍须在供应商评审时核实。邮箱收件、WhatsApp 账号和现场地址未通过此次代码测试作外部核验。

已实现页面 Title、Meta Description、Canonical、英文 `lang` 和图片 Alt。全站页脚提供隐私、Cookie 与使用条款入口。Cloudflare 的 `npm run build:cloudflare:public` 在公开快照全部校验后，根据同一批 HTML 的 canonical 与索引指令生成 `dist/client/sitemap.xml`，由 Static Assets 直接提供；排除 noindex、非规范别名及私有路由，URL 去重、排序并按 XML 转义，不伪造 lastmod。`public/_headers` 为该文件设置 XML 类型和 `public, max-age=0, must-revalidate`，支持 ETag 条件请求；地图生成失败会阻止部署。仅运行 `npm run build:cloudflare` 不生成这份地图，Node 开发及 standalone 仍保留 EmDash 运行时 sitemap。发布、撤稿或修改 canonical/noindex 后，须重新构建部署以同步公开页面和地图。详见 [静态站点地图](docs/PUBLIC-SNAPSHOTS.md#静态站点地图)。

`/robots.txt` 允许公开页面抓取并列出 sitemap，明确允许 OAI-SearchBot、Claude-SearchBot 和 PerplexityBot。通配规则和上述搜索爬虫规则均声明 `search=yes, ai-input=yes, ai-train=yes`，允许搜索、AI 回答及模型训练使用内容；默认通配抓取规则允许其他爬虫。Content Signals 是使用偏好声明，仍需核实线上 Cloudflare 配置是否覆盖该声明。已实现行业化自定义 404 页面；当前未实现 Open Graph、Twitter Card、结构化数据、分析统计、广告转化、自动报价、订单管理或站内登录。

2026 年 12 月 17 日依据正式 sitemap 对 58 个页面进行 SEO 页面结构审计，修复博客文章重复 H1、空文章描述、分类归档泛化标题/主标题及错误 hreflang，并补齐部分中文业务页 SEO 标题映射。修复源码不等于生产已更新；Cloudflare 公开页面须重新生成快照并部署。审计证据、范围与未测项目见 [Sitemap SEO 审计](docs/SEO-AUDIT.md)。

Agent 可发现性上线验收：发布后通过正式域名检查 `/robots.txt`、`/sitemap.xml`、首页 Link 响应头和 `Accept: text/markdown` 内容协商；若 Cloudflare 的 robots 管理或缓存覆盖源站，需要在控制台检查现有规则并清除相关 URL 缓存。本仓库已在 Astro 构建阶段生成 Markdown，并由生产 Nginx 按 `Accept` 返回，无需 Cloudflare Markdown for Agents；实现和验证方式见 [docs/AGENT-MARKDOWN.md](docs/AGENT-MARKDOWN.md)。DNS-AID 需真实 Agent 服务及 DNS/DNSSEC 配置；OAuth、API catalog、MCP、WebMCP 等仅在实际提供对应服务时发布，不以虚构元数据刷分。检测分数取决于第三方规则和线上配置，不能保证达到特定分数。

About 内容展示优化：应用方向改为分类标签，公司身份改为双栏信息卡，自有加工与外协范围采用深浅底色卡片，外协管理采用编号流程（桌面四列、平板两列、手机单列），联系方式采用引导区与信息卡双栏。新增 `src/styles/about.css`，样式限定在 `.about-page` 下，无新增依赖或交互脚本。

2026 年 11 月 28 日 About 图片调整：移除制造范围双栏卡片下方的装夹图片及其容器和专用样式，保留两张范围卡片、其他图片与原图文件；页面当前展示 10 张图片。

About 车间图库的五轴图片按用户要求恢复为 `src/assets/images/about-simultaneous-5-axis-cnc.webp`，保持与相邻设备图一致的原始比例；CNC Milling 服务页继续使用 `milling-five-axis-contoured-mount.webp`。

恢复的五轴图片必须随代码一起提交到 Git，避免再次出现远端构建缺失资源。执行 `node --test tests/image-assets.test.mjs` 可检查共享映射中的 WebP 文件是否存在且已被 Git 跟踪，避免本地未跟踪图片掩盖远端构建缺失资源。

2026 年 11 月 22 日 About 配图接入：用户 `About/` 目录中的两张新图复制到 `src/assets/images/pages/about/`；Hero 改为全幅等比裁切背景，企业概况移到其下方。正文新增装夹图及三张跨页复用图，原有五张车间、设备和协作图保留，正文统一按原始比例完整展示。Astro Image 提供响应式资源，Hero 优先加载、正文懒加载。规划的 11 个图位已接入 10 个，配套工艺共享壳体图仍未交付；来源与许可待企业确认，不能按 `verified` 文件名推定已核验实拍。位置和来源记录见 [About 图片需求](docs/image-requirements/about.md)。

本次验证：`npm run build` 通过，生成 21 页；`node --test tests/about.test.mjs tests/site-navigation.test.mjs tests/site-typography.test.mjs` 三项通过。About 覆盖 320–2558px 的 11 种宽度、10 张图片解码与比例、背景铺满、概况区样式、链接、SEO、FAQ 和无脚本显示，390px 与 1440px 全页截图已复核；指定 `ABOUT_BASE_URL=http://127.0.0.1:4323` 的本地开发服务专项测试也通过。没有新增依赖或环境变量，未部署、未提交真实询盘；项目未配置独立类型检查及 ESLint 脚本，本次未执行。

### Aluminum CNC Machining 材料页

2026 年 11 月 22 日表面处理调整：Surface Finishing 分为 As-Machined、Bead Blasting、Clear Anodizing、Hard Anodizing、Powder Coating 五项，描述包含外观、用途及需按订单确认的条件。配图需求和原文件映射见 [aluminum-cnc-machining.md](docs/image-requirements/aluminum-cnc-machining.md)。用户提供的五张 AI 工件图片已从 `Aluminum/Webp/` 重命名并移动至 `src/assets/images/aluminum-finishes/`，页面显式导入，通过 Astro Image 生成响应式 WebP 并懒加载；图片缺失会使构建报错，避免静默漏图。

配图为安装支架、传感器壳体、法兰转接件、导向滑座及设备护盖，不使用材料样块。Alt 按实际工件描述，不作为实物或工艺验证。2026 年 11 月 22 日按要求移除页面图注和 Alt 中的 AI 来源标注，保留按订单确认实际纹理、颜色及工艺条件的说明；图片来源记录仍保留在内部文档中。蓝色护盖原名含 Anodized，与 Powder Coating 不一致，故使用中性 `blue-coated-aluminum-equipment-cover.webp` 命名；当前仅示意蓝色覆盖外观，不能证明喷粉工艺，后续可替换为更明确的哑光喷粉图。

页面回归测试覆盖五项标题顺序、图片文件名映射、Alt、响应式图片属性、320–1920px 十种宽度、图片解码、SEO、菜单、FAQ 和询价定位，并输出 390px 与 1440px 截图；使用 `npm run build` 和 `node --test tests/aluminum-cnc-machining.test.mjs` 验证。未部署。

`/materials/aluminum-cnc-machining/` 按九个章节组织英文内容，使用现有本地图片、Astro Image 优化、共享导航及 `RfqForm.astro`，报价按钮指向页内 `#rfq-form`。Materials 导航分组现提供 Aluminum、Stainless Steel、Brass、Carbon & Alloy Steel、Titanium 与 Engineering Plastics 六个子项，分组链接仍直接进入铝合金页；未新增空的材料总览页。新路由由既有构建流程自动纳入 sitemap 与 Agent Markdown。

6061、6082、7075 沿用现有询价选项，仅作为待评审牌号，不宣称实时库存或保证可采购。材料状态、加工适用性、公差、检验文件与交期按项目确认；Anodizing、bead blasting、polishing 作为外协评审请求，不承诺默认供应或自有设备。代表性零件图片不证明具体材质或客户案例。上传字段、8 MB 单文件限制和后台映射沿用现有询价流程，没有新增依赖、环境变量或后台配置。浏览器回归命令为 `node --test tests/aluminum-cnc-machining.test.mjs`，须先执行 `npm run build`；浏览器运行环境仍遵循第 10 节现有说明。

### Stainless Steel CNC Machining 材料页

`/materials/stainless-steel-cnc-machining/` 沿用材料页九章节结构与共享 RFQ，页面内容针对不锈钢铣削、车削、典型零件、质量控制、生产订单和表面处理进行说明。303、304、316、316L、17-4 PH 沿用现有询价表单选项，仅代表可提交技术评审，不代表实时库存、牌号可互换或保证适合具体应用；17-4 PH 的材料状态、热处理和硬度要求须由图纸指定并在报价阶段确认。

### 黄铜、钢材、钛材与工程塑料材料页

工程塑料页面已按要求移除 Hero 中的 AI 来源说明和正文 AI 图注；图片 Alt 使用客观画面描述，碳钢页面 Hero Alt 同步移除 AI 前缀。内部需求文档继续保留图片来源及授权待核实记录，不将示意图片描述为经验证的企业实拍。

四种材料分别生成独立静态页面。`src/data/material-pages.ts` 定义类型化英文内容与六个材料导航入口，`src/components/MaterialPage.astro` 复用页面布局、章节导航、FAQ 和现有 RFQ，`src/pages/materials/[material]/index.astro` 通过 `getStaticPaths()` 生成四条独立路由。原铝合金与不锈钢页面保持独立，不做无关重构。

四页统一采用 Hero 与 01–09 章节：加工能力、材料牌号、典型零件、CNC 加工工艺、公差与质量控制、表面处理、生产与订单、FAQ、图纸 RFQ。章节顺序一致，内容按材料区分：黄铜强调含铅、螺纹密封与镀层后尺寸；钢材在加工工艺中说明热处理顺序，在质检中说明硬度；钛材强调追溯、薄壁与资质边界；塑料在加工能力中评审使用环境，在质检中说明调湿、尺寸稳定性与功能配合，表面处理不套用金属镀层要求。所有材料、外协、检测与证书要求须按项目确认，不宣称库存、固定精度、交期或特殊行业资质。图片沿用现有设备与检测语境图，不作为具体材料实物或客户案例的证据。

### 六个材料页 AI 配图需求

不锈钢页正文图片按原始宽高比展示，使用自适应高度，不固定为 4:3；Hero 使用 `object-fit: cover` 等比缩放、居中裁切并铺满全宽背景，不留空白。原始资源不做裁剪或拉伸。

2026 年 11 月 22 日补齐全页配图规划，按页面 slug 分别保存，供后续 AI 生图、审核及接入使用：

| 材料页 | 图片需求文档 | 图位数 |
| --- | --- | --- |
| Aluminum | [aluminum-cnc-machining.md](docs/image-requirements/aluminum-cnc-machining.md) | 18（全部已接入） |
| Stainless Steel | [stainless-steel-cnc-machining.md](docs/image-requirements/stainless-steel-cnc-machining.md) | 16（全部已接入） |
| Brass | [brass-cnc-machining.md](docs/image-requirements/brass-cnc-machining.md) | 14 |
| Carbon & Alloy Steel | [carbon-alloy-steel-cnc-machining.md](docs/image-requirements/carbon-alloy-steel-cnc-machining.md) | 15（全部已接入） |
| Titanium | [titanium-cnc-machining.md](docs/image-requirements/titanium-cnc-machining.md) | 13（全部已接入） |
| Engineering Plastics | [engineering-plastics-cnc-machining.md](docs/image-requirements/engineering-plastics-cnc-machining.md) | 16 |

共 92 个图位，其中铝材 18 张、不锈钢 16 张、黄铜 14 张及碳钢/合金钢 15 张已接入，工程塑料 16 张及钛材 13 张已接入。2026 年 11 月 22 日将用户提供的 Brass WebP 复制到 `src/assets/images/materials/brass/`，并新增 `src/pages/materials/brass-cnc-machining/index.astro`，用于黄铜 Hero、能力、三类典型零件、四种加工工艺、质检、三类表面处理和生产包装；Hero 作为背景图，正文使用 Astro 响应式图片并保持自然比例。图片仅作外观与工艺语境示意，不证明牌号、含铅量、无铅合规、气密性、实际设备或镀层能力。

2026 年 11 月 23 日将用户提供的 Carbon & Alloy Steel 15 张 WebP 复制到 `src/assets/images/materials/carbon-alloy-steel/`（保留原始 `webp/`），新增独立材料页。15 张图分别用于 Hero、加工能力、三类零件、五类工艺、CMM/硬度检验、表面外观概念、运输保护与生产托盘；Hero 等比覆盖为背景，正文使用 Astro 响应式图像并自然高度展示。配图仅为 AI 几何与工艺语境示意，不证明材料牌号、热处理、硬度、表面处理、尺寸验收或设备能力。

同日将 `Stainless Steel/` 的 16 张 WebP 移至 `src/assets/images/materials/stainless-steel/`，保留英文文件名及原始内容，分别用于不锈钢 Hero、能力、四类零件、五类加工工艺、质检、三种表面处理和生产包装。页面使用 Astro 响应式图片，工艺图采用图文列表，表面处理采用三列图文布局，手机端堆叠。CNC Turning 对应卡盘与车刀；质检 Alt 按实际顶尖支承和指示表描述，包装 Alt 按独立包裹的工件描述。钝化配图仅展示清洁接头，不将外观作为钝化证明。实际画面偏差与替换目标记录在对应需求文档。

不锈钢图片接入验证：`npm run build` 通过，生成 21 页；`node --test tests/stainless-steel-cnc-machining.test.mjs tests/site-navigation.test.mjs tests/site-typography.test.mjs tests/aluminum-cnc-machining.test.mjs`，4 项全部通过。覆盖 16 图的章节与顺序、响应式属性、加载策略、解码、320–1920px 十种宽度、图片容器、内链、SEO、菜单、FAQ 和询价定位。已复核 390px 与 1440px 截图，本地开发页面返回 HTTP 200，`git diff --check` 通过；未配置独立类型检查或 ESLint 命令，未执行这两项。未部署、未提交真实询盘。

2026 年 11 月 24 日将 Titanium WebP 接入 `src/assets/images/materials/titanium/`，由 `src/data/titanium-images.ts` 提供 13 个图位映射；Hero 作为背景图按比例覆盖，正文图片按比例完整展示，另保留一张同图位备用原图。文档覆盖 Hero、加工能力、典型零件、各 CNC 工艺、质检、相关表面处理和生产包装，提供具体工件提示词、英文 SEO 文件名、Alt、比例与验收要求。铝材文档记录交付映射与实际画面偏差，原提示词保留用于后续替换。材料牌号不通过外观区分，FAQ 与 RFQ 默认不增加装饰图。

本次图片接入验证：`npm run build` 通过，生成 21 页；`node --test tests/aluminum-cnc-machining.test.mjs tests/site-navigation.test.mjs tests/site-typography.test.mjs` 三项全部通过，覆盖 18 张图片映射、响应式属性、解码、320–1920px 十种宽度、菜单、SEO、FAQ 及询价定位。新增图注字号已按全站标准修正为 16px。已复核 390px 与 1440px 截图，本地开发路由返回 HTTP 200；未部署、未提交真实询盘。项目无独立类型检查或 ESLint 脚本，本次未执行这两项。

内容按材料差异编写：黄铜强调螺纹与密封边，钢材增加热处理工序与硬度检验语境，钛材强调可达性、支承和资质边界，塑料区分夹持、调湿与光学验收。所有生成图仅作视觉参考，来源在内部文档中记录，页面不再展示 AI 来源说明；不能证明实际产能、设备资产、牌号、精度、认证或处理性能。候选镀层及指定表面处理须按订单确认后才能采用相应描述。

### 非材料页配图需求

2026 年 11 月 24 日 Machined Parts 的 Quantity & delivery 配图复核：保留已接入的 Production 分隔托盘批量零件图，补充跨页复用回归断言。三项需求评审的桌面图框统一为 4:3，图片仍按原始比例完整显示，避免不同原图比例导致标题错位；700px 及以下恢复自然高度。`npm run build` 通过，生成 23 页；`node --test tests/machined-parts.test.mjs tests/cross-page-image-reuse.test.mjs tests/image-labels.test.mjs` 共 4 项通过，零件页覆盖 320–1440px 十种宽度，390px 与 1440px 评审区截图已复核。未新增依赖或环境变量，未部署。

2026 年 11 月 23 日跨页复用补齐：核对全部 35 个规划复用图位，在首页、Services、Milling、Turning、About、Industries、Machined Parts、Production、Quality 共 9 页初次补齐或替换 19 处。Production 新图交付后又补齐 Services 与 Industries 的生产批次图，当前 34 个复用图位已落地，Contact 可选图按需求避免重复。复用原始资源和 Astro 图片组件，正文按比例完整展示。位置与例外见 [跨页复用核对记录](docs/image-requirements/cross-page-reuse.md)。下方历史接入记录保留当时口径，当前状态以该核对记录为准。

再次复查全部 21 份页面图片需求后，8 张新增主资产对应的 19 个必需跨页复用图位均已接入，没有新的页面漏项；其余 15 处复用原有素材。核对记录补充了主资产与目标页面清单，`tests/cross-page-image-reuse.test.mjs` 增加关联数量、全部共享源文件唯一性及全部 34 个实际图位的桌面/手机加载与防拉伸检查；综合加工页手机端按需求隐藏 RFQ 辅助图的规则保留。

2026 年 11 月 23 日 Secondary Processes 页按需求接入全部 7 个图位：保留综合 Hero，新增磨削、热处理、表面处理、保护区域和回件检查 5 张图，并在工艺交接说明中复用批次包装图。新增资产原样复制到 `src/assets/images/pages/secondary-processes/`，保留用户交付目录，统一通过 `src/data/images.ts` 和 `ProcessImage.astro` 输出响应式图片；正文自然高度、等比完整展示、懒加载，不增加 AI 来源标注。当时本页无 RFQ 表单；2026 年 11 月 24 日已新增共享页内 RFQ，询价入口改为本页表单。画面差异和来源边界详见 [Secondary Processes 接入记录](docs/image-requirements/secondary-processes.md#5-实际接入记录)。未新增依赖或环境变量。

2026 年 11 月 22 日按当前页面源码、图片映射和零件图库整理全部 15 个非材料页面的图片需求，见[非材料页图片需求总索引](docs/image-requirements/README.md)。每页按末级 slug 单独保存，首页使用 `home.md`。三个政策页也有独立审查文档，结论为不新增装饰图片。

规划共 133 个图位，其中 31 项新增、3 项替换，其余为保留或跨页复用；唯一待制作任务共 34 项。逐项记录图位、优先级、英文文件名、制作提示词、Alt 草案、比例、现有来源或建议交付路径，并提供图文组织、真实性和验收要求。About 的企业现场图片需实拍核验，不用 AI 图片虚构企业资产。本轮仅完成需求文档，未生成或接入图片、未改页面；六个材料页已有需求保持不变。

2026 年 11 月 22 日首页配图接入：用户提供的 `Home/home-drawing-led-component-review.webp` 已原样移动至 `src/assets/images/pages/home/`，接入采购评审标题与四项要点之间。复用现有质检图、自动化夹具图、机械轴装配图和包装图，分别放入质量区、两张应用卡片及四步流程下方。本轮新增首页展示 5 张图片，使用 Astro Image 响应式 WebP 与正文懒加载，按原始比例完整显示；没有新增依赖或环境变量，也未修改其他页面。首页规划的 19 个图位中 15 个已接入，能力概览的三轴、3+2、五轴和车削共 4 张跨页新图尚未交付，暂保留文字，不使用占位图。实际交付、来源边界与映射见 [home.md](docs/image-requirements/home.md)。

本次验证：`npm run build` 完成 21 页构建；`node --test tests/homepage.test.mjs tests/site-navigation.test.mjs tests/site-typography.test.mjs` 的 3 项浏览器回归通过。首页覆盖 320–1920px 共 10 种宽度，检查图片解码、响应式资源、原始比例和横向溢出，并人工核验 390px 与 1440px 截图；本地首页 HTTP 200。测试服务器补齐 HTML/WebP 响应类型，截图前逐屏加载可见图片。未单独执行 TypeScript/ESLint 检查（当前未配置对应命令），未部署至生产环境。

2026 年 11 月 22 日首页图片拉伸修复：针对截图中的正文图片变形，将新增的 5 张图片改由页面原生容器约束，通过容器内的图片选择器统一设置 `width: 100%`、`height: auto` 和 `object-fit: contain`，不依赖 Image 组件转发页面作用域属性；包装图容器最大宽度为 640px。未修改原始图片，也未改变原有 Hero 和服务卡片的等比裁切方式。截图表现与局部图片样式未生效一致，但本地重新加载未复现原状态，尚不能确认具体触发原因。

修复验证：`npm run build` 通过，生成 21 页；开发环境执行首页浏览器回归通过，生产构建执行 `node --test tests/homepage.test.mjs tests/site-navigation.test.mjs tests/site-typography.test.mjs` 三项通过。首页覆盖 320–2558px 共 11 种宽度，并主动移除这 5 张输出图片的页面作用域属性后验证原始比例、完整显示与包装图宽度上限；390px 和 1440px 截图已复核。可通过 `HOMEPAGE_BASE_URL` 对指定本地开发地址运行同一首页测试。未执行未配置的独立类型检查与 ESLint，未部署。

2026 年 11 月 22 日 Services 配图接入与显示修复：将用户交付的 `Services/services-cnc-part-families-hero.webp.webp` 去除重复扩展名，原样移动至 `src/assets/images/pages/services/services-cnc-part-families-hero.webp`。Hero 改为文字背后的绝对定位背景层，通过 `object-fit: cover` 等比铺满，响应式裁切而不拉伸；桌面和手机分别设置 560px、620px 最小高度及相应遮罩。实际画面为两件安装支架、阶梯轴与法兰轴套，Alt 按画面填写。原有铣削、车削图保留，二次工艺和生产支持分别复用 `secondary-processes.webp`、`production-oem.webp`；四张正文图均按原始比例完整显示，5 个图位均已展示。原规划的磨削轴细节图与独立分隔批次图仍未交付，现有素材不视为这两张新图的交付。详见 [Services 图片需求与交付记录](docs/image-requirements/services.md)。

Services 样式仅通过 `.services-page` 限定，不依赖页面作用域属性，避免局部标记缺失时背景退化为普通大图；用户截图的原始触发原因尚未确认。继续使用 Astro Image 响应式 WebP、Hero 优先加载和正文懒加载，未新增依赖或环境变量，未修改其他页面。

Services 配图修复验证：`npm run build` 完成 21 页构建；`node --test tests/services-images.test.mjs tests/site-navigation.test.mjs tests/site-typography.test.mjs` 三项通过。Services 图片测试覆盖 320–2558px 共 10 种宽度、5 个图位映射、响应式资源、解码、正文原始比例、Hero 背景铺满及文字叠层范围、受控首屏高度、无横向溢出和服务链接；主动移除整个本页 DOM 的作用域属性后仍通过。390px 与 1440px 截图已复核。另使用 `SERVICES_BASE_URL=http://127.0.0.1:4322` 对本地开发服务运行相同图片测试通过。未执行当前未配置的独立类型检查与 ESLint，未部署。

### CNC Machining 广告落地页

2026 年 11 月 22 日配图补全：按 [CNC Machining 图片需求](docs/image-requirements/cnc-machining.md) 接入质量测量图、四步流程后的包装图及桌面 RFQ 导语评审图，保留三张工艺图和六张零件图，共 13 个图位。RFQ 辅助图在 700px 及以下隐藏，不推迟手机表单入口。专用 Hero 新图尚未交付，暂复用用户已交付的 Services 成品组合图作为文字背后的等比裁切背景，不将其记录为专用图交付完成。正文照片完整按原始比例显示，零件图通过 `contain` 保留完整主体；图片样式由本页原生容器限定，不依赖 Image 转发作用域属性。复用现有资源，不复制图片，不新增依赖、环境变量或修改共享表单。

配图验证：`npm run build` 通过，生成 21 页；`node --test tests/cnc-machining.test.mjs tests/site-navigation.test.mjs tests/site-typography.test.mjs` 三项全部通过。CNC 页面覆盖 320–2558px 共 11 种宽度、13 个图位、图片解码、响应式资源、原始比例、背景铺满、询价定位和无脚本回退；主动移除图片的页面作用域属性后仍通过。390px 与 1440px 截图已复核。原 4322 开发服务未输出本轮新增图片样式，其专项回归失败；新启动 4323 服务后，设置 `CNC_MACHINING_BASE_URL=http://127.0.0.1:4323` 重跑同一测试通过。项目未配置独立类型检查或 ESLint 命令，未执行这两项；未部署、未提交真实询盘。

`/services/cnc-machining/` 面向综合 CNC 加工询价，页头、首屏及中段主要报价按钮均指向本页 `#rfq-form`，无需跳转 Contact。页面使用现有本地图片、公开公司信息及代表性零件，不添加未经核实的认证、客户评价、固定公差或交期承诺。页头桌面/移动菜单、页脚和 Capabilities 总览提供该页面入口。

`src/components/RfqForm.astro` 由新页面与 Contact 共同使用，包含原有字段、折叠选填信息、单附件（最大 8 MB）、Turnstile、异常处理及防重复提交逻辑。所有必填项和后台字段映射保持不变，没有新增依赖、环境变量或后台字段。广告归因继续遵守现有广告偏好，仅在获准后保存并提交 `gclid` / `gbraid` / `wbraid`；`generate_lead` 仅在后台确认保存条目后发送，不将 CTA 点击、表单展开、提交按钮点击或验证失败计为询价成功。

Google Ads 的 Final URL 可在正式部署并验收后设置为 `https://belaroprecision.com/services/cnc-machining/`。广告文案应与综合加工服务匹配；仅投放铣削或车削时仍可使用对应详情页。网站代码不会自动创建或修改广告系列、预算、GTM 标签或 Google Ads 转化操作，也不保证广告审核或转化率。投放前需在正式域名验收 GraphQL、附件、Turnstile、广告偏好与后台收件，并通过 GTM / GA4 / Google Ads 核对成功事件及去重；不要同时把按钮点击或另一套相同成功事件设为主要转化。

额外执行的 `node --test tests/astro-audit.test.mjs` 未通过：现有首页、工艺详情与 Machined Parts 的公开零件图片，以及新页面复用的六张零件图片，未采用该测试要求的 Astro 优化 URL、`srcset` 和 `sizes`。本次保留既有公开图片路径与加载方式，没有为通过审计而调整全站素材架构；新页面工艺照片和首屏照片已使用 Astro Image。该审计中的图片解码、响应式及可访问性断言通过。尚未部署、提交真实询盘或更改 Google Ads / GTM 配置。

### 右下角浮动联系入口

公共布局通过 `WhatsAppFloat.astro` 在返回顶部按钮下方提供绿色 WhatsApp 图标，复用 `src/config.ts` 的 `site.whatsappUrl`，在新标签页打开。WhatsApp 始终显示，不依赖 JavaScript；返回顶部保留滚动一屏后显示的行为。启用 LiveChat 时，从上到下为返回顶部、WhatsApp、LiveChat，前两者间距为 16px，并为底部客服入口预留 104px 偏移；客服脚本加载失败时仍保留该位置。停用 LiveChat 时两个站内图标下移，手机端适配安全区域。移动菜单展开时 WhatsApp 与其他背景内容一同暂停交互，无新增依赖或环境变量。

可执行 `npm run build` 后运行 `node --test tests/livechat.test.mjs tests/site-navigation.test.mjs` 验证全站入口、链接配置、响应式间距和导航交互；客服位置使用模拟入口验证，不替代真实外部客服服务验收。

### 业务页面页内 RFQ

2026 年 11 月 24 日，`/machined-parts/`、`/industries/`、`/quality/`、`/services/`、`/services/cnc-turning/`、`/services/secondary-processes/` 和 `/services/production/` 新增页内 RFQ。这七页通过 `src/components/RfqSection.astro` 复用已有 `RfqForm.astro` 和双栏响应式布局；六个 Materials 页面保留已有表单，不重复添加。

上述页面的页头、页脚和通用报价按钮定位本页 `#rfq-form`；CNC Turning 默认选择 CNC Turning，客户仍可手动修改。Machined Parts 分类链接及 Services 铣削、车削专用报价链接保留 Contact 参数预填流程。材料页的 Contact Belaro 仍可打开联系方式页面。表单字段、单附件 8 MB 限制、Turnstile、GraphQL、联系信息恢复及成功转化逻辑保持不变，无新增依赖、环境变量或后台字段。

## 5. 环境要求、安装与启动

本次实测环境为 Node.js `22.23.4`、npm `10.9.9`。保留原项目的 Node.js 22.23.4 或更新的 Node 22 版本建议；项目未声明 `engines`、`packageManager` 或固定 Node 版本文件。锁定 Astro 的包声明为 Node.js `18.20.8 || ^20.3.0 || >=22.0.0`、npm `>=9.6.5`，这是依赖兼容声明，不代表所有版本都经过本项目验证。

按锁文件安装（本次检查没有执行安装）：

```bash
npm ci
```

原有本地开发方式仍有效：

```bash
npm install
npm run dev
```

构建与预览：

```bash
npm run build
npm run preview
```

`package.json` 定义以下脚本：

| 命令 | 实际脚本 | 用途 |
| --- | --- | --- |
| `npm run dev` | `astro dev` | 本地开发与文件监听 |
| `npm run build` | `astro build` | 构建 Astro SSR 服务端产物 |
| `npm run preview` | `astro preview` | 本地预览构建结果 |
| `npm run emdash:types` | `emdash types` | 生成 EmDash 内容类型 |

默认开发端口为 4321；以终端实际输出为准。生产构建后使用 `node ./dist/server/entry.mjs` 启动，默认监听 3000 端口。可用 `npm run dev -- --host 127.0.0.1 --port 4432` 指定开发地址。没有 `start`、`test`、`lint` 或 `typecheck` npm 脚本。

本地 EmDash 后台及通行密钥请使用 `http://localhost:4321/_emdash/admin`，端口按实际服务调整。本地开发时 `EMDASH_SITE_URL` 留空，若显式设置则必须与浏览器访问地址一致；生产环境使用实际 HTTPS 域名。修改配置后重启服务。通行密钥与注册时的域名绑定，切换域名需重新注册。

## 6. 发布前检查

1. 备份 EmDash 数据库、公开媒体、私有 RFQ 附件和加密密钥。
2. 检查正式 HTTPS 地址、反向代理 Host 与协议转发、管理员登录及编辑。
3. 在 EmDash 发布 RFQ 配置，确认 8 MiB 请求上限及私有附件访问权限。
4. 配置通知收件人和邮件 provider，以测试询盘验证保存和真实邮件投递。
5. 同步实际数据并检查文章、媒体、多语言关联和隐私政策；仅部署代码不会迁移数据库。

Google 服务使用 `@moorage/plugin-analytics` 0.4.4 与本地 `belaro-google-services` 原生插件，在 EmDash 后台配置 GA4、GTM、Google Ads 和 Search Console 验证。统计标签受分类 Cookie 同意控制（上线前在 Banner 选择 Everyone）；RFQ 后台成功保存才发送询盘转化，广告归因仅在 Marketing 获准后保存并提交。未填写 Google ID 时不加载标签；真实账户验证和线上统计尚需配置与验收。旧 GTM 构建参数已从 Docker 和部署工作流移除。完整步骤、去重选择和测试命令见 [Google 服务接入](docs/GOOGLE-SERVICES.md)。

## 7. 环境变量、配置与外部服务

完整占位配置见 [.env.example](.env.example)。真实凭据仅保存在未提交的运行环境中，不放进 `PUBLIC_*`。

| 变量 | 用途 |
| --- | --- |
| `EMDASH_SITE_URL` | 生产 HTTPS 访问地址，本机开发可留空 |
| `EMDASH_DATABASE_URL` | SQLite 地址，默认 `file:./data/emdash.db` |
| `EMDASH_ENCRYPTION_KEY` | 加密邮件等插件凭据，必须安全备份 |
| `BELARO_RFQ_NOTIFICATION_TO` | RFQ 通知收件地址，留空不发送 |
| `RFQ_PRIVATE_UPLOAD_DIR` | 私有图纸目录，默认 `data/private-rfq/` |
| `PUBLIC_TURNSTILE_SITE_KEY` | RFQ 与评论使用的公开 Turnstile Site Key；RFQ 启用时需与服务端配置成套设置 |
| `BELARO_TURNSTILE_SECRET_KEY`、`BELARO_TURNSTILE_HOSTNAME` | RFQ 服务端验证；正式环境需配置 Secret 和准确 hostname，并与公开 Site Key 配套 |
| `EMDASH_TURNSTILE_SECRET_KEY` | 评论服务端 Turnstile 验证 |
| `PUBLIC_GTM_ID` | 已停用；GTM 容器标识改在 EmDash 的 Analytics & Cookies 配置 |
| `PUBLIC_LIVECHAT_ENABLED`、`PUBLIC_LIVECHAT_SCRIPT_URL`、`PUBLIC_LIVECHAT_CHANNEL_ID` | 客服加载与频道配置 |
| `BELARO_IMAGE`、`HTTP_BIND_ADDRESS`、`HTTP_PORT` | Docker Compose 镜像与宿主机监听 |

Resend API Key 在 EmDash 插件设置中加密保存；通知和系统邮件共用 Settings → Email 选中的 provider。配置步骤见 [Resend 邮件配置](docs/EMDASH-MIGRATION.md#resend-api-邮件配置)。旧 GraphQL 地址和 WPML 翻译变量不再使用。

公开变量变更后重新构建，服务端环境变量变更后重启服务。不要覆盖已有加密密钥或把数据库放在容器临时层。

## 8. RFQ 架构与后台对接

客户询盘在后台左侧 **插件 → RFQ → RFQ 询盘** 查看，也可直接访问 `/_emdash/admin/plugins/belaro-rfq/inquiries`。点击记录查看详情和下载附件。导航由 `src/plugins/rfq-admin-config.mjs` 统一声明，构建配置与原生插件的 `admin.entry` / `admin.pages` 共用，避免直链可打开但左侧没有入口。修改后需重新部署并刷新后台；详细排查见 [RFQ 后台导航](docs/EMDASH-MIGRATION.md#rfq-后台导航入口)。

表单读取 EmDash `rfq_settings` 中的标题、说明、字段布局、选项与动态提示，英中分别配置。表单以同源 multipart 请求提交至 `POST /_emdash/api/plugins/belaro-rfq/submit`；服务端重新校验配置、必填字段、选项和附件。

完整请求体限制为 8,388,608 bytes（8 MiB），超限返回 413。询盘存入插件私有存储，图纸保存于私有目录，不进入公开媒体库。后台 RFQ 询盘页面提供状态筛选、分页、详情、状态更新和受权限保护的附件下载。

新询盘先保存，再调用 EmDash 邮件 provider 通知；未配置或发送失败均不撤销询盘。后台状态可区分未配置、已发送与失败；已发送仅表示 provider 接受请求。

详细字段、配置格式、接口权限及邮件配置见 [EmDash 维护指南](docs/EMDASH-MIGRATION.md#rfq-配置提交与附件)。

## 9. 开发与内容维护

全站 favicon 使用 `public/belaroprecision-logo-favicon.webp`（444×444px），在 `src/layouts/BaseLayout.astro` 统一引用，同时提供 `public/belaroprecision-favicon.ico`（16、32、48px）和 `public/belaroprecision-apple-touch-icon.png`（180px，白底）。更换源图后执行 `node scripts/generate-favicons.mjs` 同步生成 ICO 和 Apple 图标；执行 `npm run build` 后可用 `node --test tests/favicon.test.mjs` 检查全站引用、构建资源及生成图像与源图的一致性。旧版图标文件保留但不再通过页面引用。浏览器可能缓存旧图标，发布后如未更新可清除站点缓存再验证。

全站文字最小字号为 **16px**，桌面、平板和手机端一致；包括导航、页脚、标签、图片说明、表单提示与政策页面。页面及组件局部样式中的 `font-size`、`font` 简写和媒体查询也须遵守此限制；`small`、`sub`、`sup` 在全局样式中设有 16px 下限。新增样式时保留现有较大的标题字号。构建后执行 `node --test tests/site-typography.test.mjs`，检查全部静态页面的计算字号及响应式溢出。

页面摄影和工艺图片分两类管理：既有根路径素材位于 `public/images/`，Machined Parts 分类主图和细节图位于 `public/images/machined-parts/`；需要 Astro 构建期优化的页面素材位于 `src/assets/images/`，通过 `src/data/images.ts` 显式映射并由 `ProcessImage.astro` 或 `MediaGallery.astro` 输出响应式图片。页面图片保持响应式宽度，非首屏图片默认 lazy。当前本地 WebP 素材包括首页铣削与车削主视觉、铣削与车削工艺细节、质量检验、OEM 批量生产、二次工艺、About 车间与设备团队场景、Industries 四类应用场景、Quality 检测与交付场景、RFQ 评审场景，以及六类 Machined Parts 代表性图片。上线前仍须确认授权、生成来源和公开范围；示意图片不代表客户案例、库存产品、设备资产证明或真实检测记录，实际能力仍需以图纸和项目评审为准。

Machined Blocks 卡片的细节图库使用 `machined-block-pocket.webp`（型腔与加工纹路）和 `machined-block-threaded-hole.webp`（螺纹孔与倒角），文件位于 `public/images/machined-parts/`；原始素材保留在 `webp/Machined Blocks/`。

2026 年 11 月 23 日 Machined Parts Hero 接入：将 `webp/machined-parts-component-collection-hero.webp` 复制到 `src/assets/images/pages/machined-parts/`，保留原始文件，以全幅等比裁切背景替换原线稿。Astro Image 提供响应式资源和首屏优先加载；标题、导语与按钮叠加于遮罩之上，手机端调整背景焦点。其余零件图库及跨页复用图位保持不变；来源与许可仍需确认，详见[图片需求与接入记录](docs/image-requirements/machined-parts.md)。

图片映射如下：`hero-cnc-milling.webp` 用于首页和 Capabilities 铣削展示，`hero-cnc-turning.webp` 用于车削展示，`milling-process-detail.webp`、`turning-process-detail.webp` 和 `production-oem.webp` 用于对应服务详情页，`quality-inspection.webp` 用于 Quality，`secondary-processes.webp` 用于 Secondary Processes，`about-workshop.webp` 用于 About，`contact-rfq.webp` 用于 RFQ。替换素材时应保持相同文件名，或同步修改 `src/data/images.ts` 中的导入、组件引用与 Alt 文本；不要直接编辑生成的 `dist/_astro/` 文件。

Machined Parts 卡片通过 `/contact/?part=<id>#rfq-form` 进入询价页。联系页只接受 `src/data/machined-parts.ts` 中的分类 ID，并仅在对应字段为空时预填加工工艺和项目详情；该流程不会把任意 URL 文本写入表单。RFQ 字段布局、动态提示和工艺、材料、数量、文件选项由 EmDash `rfq_settings` 发布记录提供，提交服务端会按已发布选项重新校验。完整 multipart 请求体限制为 8 MiB，超限返回 HTTP 413；详见 [EmDash 改造与维护](docs/EMDASH-MIGRATION.md#rfq-配置提交与附件)。字体通过 Google Fonts 外部加载，可根据实际需求考虑自托管。

RFQ 表单会将 Full name、Business email、Company name、Country / Region、Phone / WhatsApp 的国家码和号码保存在浏览器 `localStorage` 的 `belaro.rfq-contact` 项中，并在所有复用 `RfqForm` 的页面恢复。输入变化会自动更新；项目详情、同意状态和图纸不会写入该项。浏览器禁用本地存储时，表单仍可正常填写和提交；清除该站点浏览器数据即可删除已保存的基础信息。后台可调整完整字段控件的顺序和分组；必填姓名、邮箱、公司和国家始终留在主表单区，避免被折叠隐藏。相关披露见 [Cookie Policy](/cookie-policy/) 和 [Privacy Policy](/privacy-policy/)。

CNC Milling 页面位于 `src/pages/services/cnc-milling/index.astro`，沿用公共布局、设计变量和零件 SVG 组件；页面明确区分 3-axis、3+2 positional 与 simultaneous 5-axis 铣削配置，三类铣削零件由共享数据按 `CNC Milling` 工艺筛选。首页、Capabilities 铣削区、Machined Parts 的铣削工艺标签和页脚均已连接到独立页面，原 `/services/#milling` 锚点保留。

铣削询价入口为 `/contact/?process=milling#rfq-form`，只将空的加工工艺字段预选为 `CNC Milling`，项目详情保持空白并可自由编辑。`process` 参数仅接受固定值 `milling`；与有效 `part` 参数同时存在时，零件工艺优先。3-axis、3+2 positional 和 simultaneous 5-axis 是用户已确认的 Belaro 铣削能力，具体尺寸、材料、几何、精度和交期仍需按图纸逐项目确认。未新增后端字段、依赖或环境变量，示意图不代表客户案例。

2026 年 11 月 23 日 CNC Milling 配图接入：`webp/` 中的 7 张用户素材复制到 `src/assets/images/pages/services/` 并通过 `src/data/images.ts` 显式映射。CNC Milling Hero 改为全幅背景图；三种铣削配置、图纸评审、材料与表面要求均补充对应图片，正文图片按原始比例显示，避免拉伸；二次工艺区复用 `secondary-processes.webp`。图片来源、许可和真实性仍需上线前确认。`npm run build` 已通过，未新增依赖或环境变量。

配套工艺页面位于 `src/pages/services/secondary-processes/index.astro`。网站将磨削、热处理、表面处理和其他二次工艺描述为依托东莞及深圳制造生态与供应商网络协调的项目支持，不将其表述为全部自营能力。具体供应商、工艺标准、证书、检验方式和交期必须在报价阶段按图纸确认。公共 `SecondaryProcessSupport.astro` 区块已用于首页、Machined Parts、CNC Milling、CNC Turning 和 OEM Production 页面；Capabilities、About、Quality、页头和页脚也提供相应说明或入口。该变更未新增依赖、环境变量或 RFQ 后端字段。

Industries 页面位于 `src/pages/industries/index.astro`，保留首页引用的 `automation`、`machinery`、`fluid`、`laboratory` 四个锚点。行业与零件分类映射在页面中维护，零件名称复用共享数据，应用图通过 `ProcessImage.astro` 展示；配套工艺说明复用 `SecondaryProcessSupport.astro`。页面连接已有 RFQ 表单，不新增行业参数预填、后端字段、依赖或环境变量。液压/气动部分的压力、泄漏、清洁度与行业合规要求均需逐项目确认，未作现成测试服务承诺。

2026 年 11 月 10 日接入 `webp/待处理/` 中 14 张素材，原文件保留，发布素材复制至 `src/assets/images/` 并在 `src/data/images.ts` 映射，沿用 Astro 图片优化、响应式尺寸及懒加载：

| 页面位置 | 发布图片文件名（均为 `.webp`） |
| --- | --- |
| Industries 自动化、机械轴系、气动接口、测试设备 | `industry-automation-fixture`、`industry-machinery-shaft-assembly`、`industry-fluid-interface`、`industry-test-equipment-mounting` |
| About 车间、3 轴、联动五轴、车床、团队 | `about-workshop-overview`、`about-3-axis-cnc`、`about-simultaneous-5-axis-cnc`、`about-cnc-lathe`、`about-team-at-work` |
| Quality 检测设备、尺寸测量、包装、标识 | `quality-inspection-tools`、`quality-critical-dimension-check`、`quality-protective-packaging`、`quality-batch-identification` |

About 和 Quality 复用 `MediaGallery.astro`，桌面双列、手机单列；报告以完整原比例展示，可打开原始大图。页面已按要求移除所有 Illustrative 展示标签及相关图片 Alt 中的该表述，保留工艺说明；报告仍明确为样本，包装空白标签不代表真实批次记录。包装内容采用用户确认的单层加厚珍珠棉与硬纸箱方式；未增加设备型号、认证或检测能力承诺。

### Industries、About 与 Quality 图片接入验证（2026 年 11 月 10 日）

- `npm run build` 通过，生成 14 个静态页面和 99 个优化图片变体。
- `node --test tests/about.test.mjs tests/industries.test.mjs tests/quality.test.mjs` 的 3 项浏览器测试通过，覆盖 14 张新增图片的加载与解码、Quality 报告原比例及原图链接、关键正文和 320–1440px 响应式布局。
- Industries 全页、About 设备与团队、Quality 检测、报告、包装区域的桌面端和手机端截图已复核，未发现图片与文字交错、遮挡或横向溢出。
- 测试阻断外部网络，不验证图片的真实设备归属、报告真实性、联系方式或生产后台；本次未部署，项目未配置完整 TypeScript 类型检查和 ESLint，因此未执行这两项检查。

About 页面位于 `src/pages/about/index.astro`，以海外 OEM 按图加工需求为主线，展示 3 轴与联动五轴铣削、车削、小批量及重复订单定位，复用 `SecondaryProcessSupport.astro` 说明东莞及深圳供应商网络支持。合作流程和质量内容用于介绍评审方式；未添加未经确认的成立年份、设备数量、认证或客户案例。页面提供能力、行业、质量和 RFQ 入口，未新增依赖、后端字段或环境变量。

政策页共用 `src/layouts/LegalLayout.astro`，公开正文由 EmDash 网站区块覆盖源码初始内容；日期需随实际内容变化更新。已安装 GA4、GTM、Google Ads 统计及分类 Cookie 同意插件，但未替用户启用真实标签。填写 ID 前，必须在 EmDash 后台同步审核已发布 Cookie / Privacy Policy，披露实际工具、Cookie、期限与撤回入口。询价联系同意不等于 Analytics 或 Marketing 同意，统计插件不控制独立 LiveChat 等其他外部服务。操作步骤见 [Google 服务接入](docs/GOOGLE-SERVICES.md)。

企业信息统一在 `src/config.ts` 的 `site.legalName`、`site.legalNameZh`、`site.location` 维护。Belaro Precision 保留为网站品牌，英文运营主体名称用于 About、Contact、隐私政策和使用条款，公共页脚不再展示运营主体说明；地址 `Shajing, Bao'an District, Shenzhen, Guangdong, China` 通过共享配置用于相关页面和页脚；中文法定名称仅在 Terms of Use 正文显示，不在全站页脚或其他页面展示。WhatsApp 显示号码及直达链接分别由 `site.whatsapp` 和 `site.whatsappUrl` 维护，并显示于 Contact 页面及公共页脚；该渠道不等同于 `site.phone` 普通联系电话。公司所在地与东莞及深圳供应商网络分开表述；未提供的街道地址不作补写。本次未新增环境变量、依赖或后端字段。

2026 年 11 月 16 日地址补充：东莞 CNC 加工厂地址由 `site.factoryLocation` 独立维护，英文为 `Mingsheng Machinery Factory, Building A, Yonglida Smart Industrial Park, No. 115 Xinhua South Road, Xinhe Community, Wanjiang Subdistrict, Dongguan, Guangdong, China`。Contact、About 联系区和公共页脚分别标注 `Dongguan CNC Factory` 与 `Shenzhen Office`；深圳办公室继续使用原有 `site.location`，地址内容未改变，法律页面的运营主体所在地也保持不变。来访或送货前仍需确认接待与收货联系人。未新增依赖或环境变量。

Google 官方参考（上线前核对当前要求）：[数据收集和使用政策](https://support.google.com/adspolicy/answer/6020956?hl=en)、[欧盟用户同意政策](https://www.google.com/about/company/user-consent-policy/)。应按所用产品与投放地区核对适用要求，不能将 Terms of Use、Cookie Policy 描述为所有 Google Ads 广告统一强制的独立页面。新增政策页面不代表生产 HTTPS、广告账户、追踪和适用法律已完成审核。

2026 年 11 月 6 日补充 3+2 CNC Milling：铣削页新增 `#three-plus-two` 能力卡与工艺区别 FAQ，桌面和移动导航加入对应入口；首页、Capabilities、About、Industries 和 Machined Parts 同步展示。3+2 表述为旋转轴先定位、切削时保持固定角度的定位五轴加工，与联动五轴分别介绍。具体工艺仍按图纸、装夹和刀具可达性确认；没有新增设备型号、公差或加工尺寸承诺，也没有更改 RFQ 后台工艺值。

### LiveChat 在线客服（2026 年 11 月 14 日）

全站公共布局通过 `src/components/LiveChat.astro` 异步加载客服脚本，使用 `is:inline` 保留原始外部地址和 `data-channel`，不参与 Astro 脚本打包。`src/config.ts` 读取第 7.1 节的三个 `PUBLIC_LIVECHAT_*` 构建变量，`src/lib/livechat-config.mjs` 统一处理默认值及校验，不新增依赖。变量未设置或仅含空白时保留当前已启用客服；删除变量不会停用，必须明确设置 `PUBLIC_LIVECHAT_ENABLED=false`，此时不加载脚本并忽略地址及频道校验。

后续更换同一 `script src + data-channel` 协议的客服，只需修改脚本地址及 UUID 频道变量后重新构建，无需改源码。本地使用 `.env`；手动容器构建需显式传入对应公开构建参数。具体操作见 [部署说明](docs/DEPLOYMENT.md#在线客服配置与更换)。客服配置在构建时注入，不能通过容器运行时变量即时修改。更换完全不同的嵌入协议仍需改组件；更换服务商后必须人工复核隐私政策与 Cookie 文案中的域名和存储行为。

客服启用时返回顶部按钮距离底部 104px，为右下角收起的聊天入口留出空间；停用后恢复原位置。隐私政策和 Cookie 说明已补充客服请求、会话及待发消息本地存储披露。当前脚本在页面加载时直接执行，不提供客服同意或撤回控制；上线前须按目标地区及实际服务配置确认同意要求，如需事先同意应先停用并实现真实控制。不要将客服脚本的存储行为视为 GA4 或广告追踪，也不要承诺未验证的数据位置或保留期限。

验证命令：先运行 `npm run build`，再执行 `node --test tests/livechat.test.mjs tests/site-navigation.test.mjs tests/legal-pages.test.mjs`。自动化回归使用本地产物和模拟客服脚本，不发送真实聊天消息；生产渠道、跨域配置、客服收件和服务端保留策略仍需上线验收。

配置单元及手动容器配置检查：`node --test tests/livechat-config.test.mjs tests/deployment-config.test.mjs`。旧自动发布工作流及其专用测试已移除。

本次本地验证：`npm run build` 通过，生成 14 页；新增客服测试 3 项、公共导航 1 项、政策页 1 项和 RFQ 提交 2 项均通过，客服桌面与手机截图已复核。`git diff --check` 通过；项目未配置独立类型检查与 ESLint，未执行这两项。未部署或发送真实客服消息。

### 客服 AI 知识库资料（2026 年 11 月 16 日）

新增[客服知识库使用说明](docs/customer-service/README.md)，包含可导入的中文业务 Markdown、50 条 QA（JSON 主数据及 Markdown）、建议系统指令、内部待确认清单和 28 道人工验收题。内容根据当前网站源码和公开配置整理，覆盖公司与双地址、加工和外协范围、材料与公差边界、询价上传、质量文件、保密和人工处理渠道；保留 No MOQ、24 小时报价目标及所有逐项目确认限制。

`agent-instructions.md` 应配置为系统指令；内部使用说明和审核清单不应导入访客业务知识库。正文及 QA 需业务负责人审核后导入，不表示已接入客服平台、已配置真实转人工/CRM/订单查询，也不代表已核验线上部署或实际业务能力。网站政策与 GTM 条件加载状态存在需线上复核的差异，客服不据此声称完全没有统计追踪。没有新增依赖、环境变量或页面行为。

修改 `docs/customer-service/qa.json` 后，运行 `node scripts/customer-service-qa.mjs` 同步生成问答 Markdown；使用 `node scripts/customer-service-qa.mjs --check` 和 `node --test tests/customer-service-knowledge.test.mjs` 检查结构、来源路径、联系方式、表单常量及文件同步。真实客服模型、多语言召回、人工转接和工具权限需另行验收，详见内部清单。

Industries 新增配图接入：用户 `webp/` 的 5 张图片复制到 `src/assets/images/pages/industries/`，保留原始文件。Hero 使用全幅等比裁切背景和文字遮罩，四个行业的接口细节图置于各自主图下方，正文完整等比显示。原有 4 张应用主图和 3 处复用图保持不变，生产页交付后补齐第 4 处生产批次共享图，目前 13 个规划图位全部接入。画面不能作为客户案例、配合精度、密封性能或行业认证证明，详见 [Industries 图片需求与接入记录](docs/image-requirements/industries.md#5-实际接入记录)。

Production 新增配图接入：用户 `webp/` 的 3 张同名图片原样复制到 `src/assets/images/pages/production/`，分别用于生产模式的分隔批次、Review feasibility 的首件核对语境及 Manage repeats 的版本比对。图纸审查图放在 Share the requirement 步骤；保留现有 Hero、质量、包装及配套工艺图，共 8 个规划图位全部展示。桌面流程图文并排、手机上下排列，正文等比完整展示及懒加载；Services 与 Industries 共享同一批次源文件。需求及来源限制见 [Production 接入记录](docs/image-requirements/production.md#5-实际接入记录)。本轮 `npm run build` 和 Production 配图、Industries、Services 配图、跨页复用、来源标签共 5 项测试通过，桌面及手机截图已复核；未新增依赖或环境变量，未部署。

Production 补图与布局调整（2026 年 11 月 24 日）：Approve the order、Part documentation、Quantity profile 复用现有图纸评审与分隔批次素材，实际展示增至 11 图，不新增图片文件。流程区采用桌面四列、中屏两列、手机单列，资料区采用桌面两列、手机单列；同排图片框对齐，原图等比完整显示。详见 [Production 补充接入记录](docs/image-requirements/production.md#5-实际接入记录)。

页头已提供中英文下拉入口，Blog 列表、分类及文章仅在实际存在对应公开译文时提供切换链接；其他业务页面尚未完成中文版本，相应选项暂不可用。下拉支持鼠标、触屏和键盘，切换不会创建或发布后台译文。


## 10. 测试与质量检查

使用项目现有 npm 和 Node.js 测试：

```bash
node --test tests/blog-utils.test.mjs tests/blog-checklist.test.mjs tests/blog-toc.test.mjs tests/comments.test.mjs
node --test tests/rfq-emdash.test.mjs tests/rfq-contact-storage.test.mjs tests/resend-email.test.mjs tests/ad-attribution.test.mjs
node --test tests/deployment-config.test.mjs tests/cms-page-content.test.mjs
npm run build
```

真实浏览器和 HTTP 测试需要本机已启动服务或隔离数据库，不能把跳过视为通过。评论隔离测试见 [评论维护](docs/BLOG-COMMENTS.md)，RFQ 边界测试见 [EmDash 维护](docs/EMDASH-MIGRATION.md)。旧 GraphQL、PHP、WPML/CTE、Gravity Forms 和静态 Pages 专属测试已删除。

其余历史页面测试中仍有依赖静态 `dist/index.html` 的断言，不能直接作为当前 SSR 的验收依据；需逐步按实际服务改造。项目未配置独立 TypeScript 检查或 ESLint 命令。

2026-12-14 清理后补充检查：`npm run emdash:check` 在 `/contact/` 发现网站区块编辑标记 114/152，缺失集中在此前改造的 RFQ 表单区域；本轮未改动表单结构，暂不作为全站可编辑性验收通过。英中文隐私政策的 144/139 个模板字段签名已逐项匹配，四个更正字段保留原生绑定。

本轮实际验证：上述 Node 回归及 Agent 转换、语言单元检查合计 51 项通过、2 项条件跳过；指定本机服务后，RFQ HTTP 边界和 Resend 注册检查 8 项通过。最终 `npm run build` 通过，隔离数据库的真实评论提交、层级回复和投票浏览器测试通过。`tests/blog-cms-browser.test.mjs` 已完成公开文章、媒体和语言切换阶段，但编辑模式等待正文 `.tiptap` 超时，整项测试失败；本轮未修改正文编辑器，仍需排查，不能宣称全站编辑验收通过。未部署生产，也未发送真实邮件。

## 11. 构建与部署

```bash
npm ci
npm run build
node ./dist/server/entry.mjs
```

本地默认应用为 Node standalone SSR，默认端口 3000；手动 Docker Compose 映射至 `127.0.0.1:8080`。Cloudflare 使用 D1/R2 与 Wrangler：`npm run build:cloudflare` 只构建动态 Worker，`npm run build:cloudflare:public` 另外生成公开快照，`npm run deploy:cloudflare` 完成两者后部署。RFQ 新附件通过原生 PRIVATE_FILES 绑定存入私有 R2，不需要额外的 R2 API Token。绑定缺失或写入失败时返回错误，不回退到公开媒体；Node 本地目录与旧附件记录保留，历史文件需另行迁移。修复详情与发布验收见 [RFQ 私有附件](docs/DEPLOYMENT.md#rfq-私有附件与-attachment_save_failed)。推送代码不会由本仓库工作流触发部署。

公开页面采用“提前生成 HTML、管理员继续 SSR”的方式；构建时先导出线上 D1 普通数据表的临时副本，再在本机执行生产 Worker，不使用本机旧数据库，也不抓取线上前端页面。2026-12-15 已部署并在线核验 58 个公开页面均返回快照，会话请求继续动态渲染。后台发布、撤稿、导航和表单配置变更后，必须重新执行 `npm run deploy:cloudflare`，成功前公开站继续显示上一版。评论列表和提交 API 保持动态。`www.belaroprecision.com` 当前缺少 DNS 解析，需另行配置。详见 [公开快照操作指南](docs/PUBLIC-SNAPSHOTS.md)。媒体、原加密密钥、RFQ 私有 R2、邮件和备份恢复的剩余验收见 [部署指南](docs/DEPLOYMENT.md)。

旧静态 Pages 和 Nginx 发布文件已移除；HTML 正文转换工具继续保留，当前 SSR 不以旧静态 Markdown 测试作为发布门槛，见 [Agent 内容说明](docs/AGENT-MARKDOWN.md)。

www 统一跳转到根域名的 DNS 占位记录、301 Redirect Rule、证书要求及 PowerShell 验证命令，见 [www 跳转根域名配置](docs/DEPLOYMENT.md#www-跳转根域名)。该节是待配置操作指南，不代表线上设置已完成；仅调整 DNS 和跳转规则无需重新构建部署。

## 12. 常见问题与待确认事项

- 后台一直 Loading EmDash：使用单个开发服务，保留 Vite 缓存，按 [后台加载排查](docs/EMDASH-MIGRATION.md#后台停留在-loading-emdash) 核查。
- 内容更新未显示：确认发布状态、页面对应语言和字段绑定；种子不会自动覆盖已有数据库。
- 没有收到邮件：确认收件人、provider、加密密钥及 provider 投递记录；先核对询盘是否已保存。
- 历史迁移和备份：原始导出及报告保留在 Git 忽略目录，见 [内容迁移记录](docs/CONTENT-MIGRATION.md)。
- 本机迁移不等于上线：生产数据同步、TLS、备份恢复和真实发信仍需现场验收。

## 13. 文档入口

- [EmDash 内容编辑与邮件配置](docs/EMDASH-MIGRATION.md)
- [SSR 部署](docs/DEPLOYMENT.md)
- [Cloudflare 缓存与安全规则](docs/CLOUDFLARE-CACHE-SECURITY.md)：包含按路径限制 HTTP 方法、PHP 等脚本请求封禁、敏感文件与旧后台探测拦截方案，尚需在控制台配置并验收。
- [Blog 多语言维护](docs/BLOG-I18N.md)
- [Blog 评论与多层回复](docs/BLOG-COMMENTS.md)
- [历史内容与清理记录](docs/CONTENT-MIGRATION.md)
- [客服知识库](docs/customer-service/README.md)

2026-12-14 已清理旧后台代码、配置、翻译工具、PHP 插件及过时操作文档。归档来源字段和原始迁移备份保留，不属于运行依赖。

