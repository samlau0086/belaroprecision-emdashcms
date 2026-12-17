# EmDash CMS 改造与维护

## 当前架构

项目使用 Astro 6、`@astrojs/node` standalone SSR 与 EmDash 1.7。EmDash 负责页面内容模型、媒体、管理后台和 SQLite 数据；原有 Astro 模板、静态资源和客户端交互继续负责页面呈现。Blog 文章 SSR 读取 EmDash `posts`，正文使用 Portable Text，文章标题、分类、图片和正文挂载原生编辑标记，评论改用 EmDash 评论组件。7 篇历史文章与 15 个独立媒体已导入本机，生产环境尚未同步。RFQ 配置和提交已经接入 EmDash，完整 multipart 请求体限制为 8 MiB，附件仅校验扩展名和单文件数量。旧后台查询、表单、翻译及 PHP 插件代码已移除；本机迁移不代表生产已发布。

后台路径为 `/_emdash/admin`。英文首页仍从 `pages/home` 查询 Hero 及 SEO 字段，其余 42 个中英文业务及政策页面中的文案和图片通过 `site_sections` 查询。已导入 1,537 条区块、9,767 个字段。前台只有在通过认证的 EmDash 编辑模式下输出 `data-emdash-ref`，普通访客不输出编辑标记。登录后台后进入网站并打开底部 Edit mode，可点选文字、图片，悬停字段后点击批注图标。普通修改先保存为草稿，发布后才对访客生效。Blog 正文已使用 `posts.content`，`pages.content` 尚未替代业务页的区块绑定。

## 本地启动

环境要求：Node.js 22、npm，以及项目锁定的依赖。

```bash
npm ci
npm run dev
```

打开 `http://localhost:4321/` 查看网站，访问 `http://localhost:4321/_emdash/admin` 初始化管理账号并进入后台。开发数据库和上传文件位于 `data/`，该目录已加入 `.gitignore`。

本地创建和使用通行密钥时请始终使用同一个 `localhost` 地址及端口。本地开发默认根据请求地址识别 EmDash 站点来源；若环境中显式设置了 `EMDASH_SITE_URL`，它必须与浏览器地址一致，否则浏览器会拒绝通行密钥请求。修改环境变量或 Astro 配置后应重启开发服务；已在其他域名注册的通行密钥不能直接用于 `localhost`。生产环境应配置实际访问的 HTTPS 域名，详见部署指南。

### 后台停留在 Loading EmDash

2026-12-14 排查发现，同一项目的两个开发进程分别监听 IPv4 和 IPv6 的 4321 端口，并共用 Vite 缓存；日志还出现后台大型预构建依赖被 React 热更新重复转换及栈溢出。当前配置显式排除 `node_modules` 的 React 转换、提前预构建后台主入口，并保留正文编辑器的 TipTap/ProseMirror 依赖去重。Vite 开启 `strictPort`，监听地址已占用时直接报错，避免自动切换端口；IPv4 与 IPv6 仍可分别绑定，因此同一工作区只启动一个开发服务。

等待终端出现 `ready` 后再访问后台。重启或变更依赖后的首次请求仍需要开发编译；不要反复启动服务或在服务运行时删除缓存。登录页只读回归命令（需要本机已有 Playwright/Chromium）：

```powershell
$env:EMDASH_LOGIN_TEST_URL='http://localhost:4321'
node --test tests/emdash-login-browser.test.mjs
```

该测试检查两次独立浏览器访问的登录按钮、加载占位消失及资源/脚本错误，不提交登录请求，不修改管理员或数据库内容。

生产构建与启动：

```bash
npm run build
node ./dist/server/entry.mjs
```

生产服务默认监听 `0.0.0.0:3000`。生产运行环境应设置 `EMDASH_SITE_URL` 为浏览器实际访问的 HTTPS 地址；Docker Compose 默认使用 `https://belaroprecision.com`。运行环境需持久化 `data/`，其中包含 EmDash SQLite 数据库和本地上传媒体。Docker Compose 已配置名为 `emdash-data` 的持久卷及 `/healthz` 健康检查。

## 种子内容

`seed/seed.json` 保留基础模型及首页内容；`seed/site-content.json` 保存迁移的区块模型和内容。`npm run dev` 与 `npm run build` 前自动执行 `scripts/prepare-emdash-seed.mjs`，合并生成 `seed/site.json`，作为 EmDash 首次初始化的种子。已有数据库不会因为改种子而自动追加模型，需显式导入。

新环境先生成及验证完整包：

```bash
npm run emdash:seed:prepare
npx emdash seed seed/site.json --validate
```

本地新数据库可使用以下命令应用模型并导入示例首页记录：

```bash
npx emdash seed seed/site.json --database ./data/emdash.db --uploads-dir ./data/uploads --skip-media --on-conflict skip
```

已有 EmDash 数据库升级时，先做 SQLite 一致性备份及上传目录备份，再对实际目标数据库导入 `seed/site-content.json`，参数同上。必须使用 `--on-conflict skip`，不更新已有人工内容；已有管理员无需重新 setup。迁移脚本 `scripts/migrate-site-content.mjs` 只用于最初生成原始内容包，存在包时会拒绝重跑，避免从已经编辑的页面重新生成绑定。运行时绑定在 `src/data/cms-content-bindings.json`，应和内容包一起版本管理。

生产容器只有构建产物，CLI 导入应在装有相同锁定依赖的维护环境中，对持久卷内的真实数据库执行，完成后再启动新版应用。不能仅上传代码而遗漏数据库内容导入。新站可在 setup 选择导入完整种子内容。首次管理员创建仍由维护者在后台完成，不要在公开环境启用开发认证接口。

## 内容编辑范围

当前可编辑字段：

| 页面/内容 | EmDash 字段 | 前台连接 |
| --- | --- | --- |
| 首页 | `title`、`description` | 页面 SEO 标题与摘要 |
| 首页 Hero | `hero_title`、`hero_summary` | Hero 标题、说明及 Visual Editing 标记 |
| 中英文业务与政策页 | `site_sections.text_01` 至 `text_30` | 标题、正文、列表、FAQ、导航、页脚、按钮文字、表单静态标签与字段批注 |
| 页面图片 | `site_sections.image` | 图片选择、Alt 与原生批注；未换图时保留 Astro 原始响应式资源 |

英文和中文按 `page_path` 分别保存；两种语言互不覆盖。导航及页脚目前也是每页独立区块，修改某一页不会自动同步其他页。文字展示和链接地址独立，修改链接文字不会改变跳转地址或表单提交值。

整页结构仍在 Astro 模板中，不能通过此编辑器新增或排序整段页面。RFQ 已支持 CMS 配置字段顺序、分组、选项、上传说明及动态脚本提示，详见下节。其他控件行为、CSS 背景、SVG 内容、第三方客服及底部布局外浮动控件尚未接入区块；除英文首页外的 SEO 仍在模板维护。Blog 新文章和已迁入的历史文章均在 EmDash 编辑。法律文案、技术规格及能力声明须继续人工审核。

区块绑定在服务器解析槽 HTML 后应用。字段签名包含原始节点路径及模板文字；模板结构或文案变化会使对应字段停止套用旧内容，退回模板，防止错配。修改模板后应运行覆盖检查并明确迁移受影响的字段，而不是重新生成整个包或覆盖已有内容。普通文案按纯文本写入，不能用字段注入 HTML。

## RFQ 配置、提交与附件

后台“询价表单配置”集合 `rfq_settings` 中分别维护 `language=en` 和 `language=zh-cn` 的记录，发布后对访客生效：

| 字段 | 用途与格式 |
| --- | --- |
| `heading`、`intro`、`upload_help` | 表单标题、说明、上传提示；支持原生前台编辑标记 |
| `process_options`、`material_options`、`quantity_options`、`document_options` | JSON 数组，例如 `[{"value":"CNC Milling","label":"CNC 铣削"}]`；`value` 为提交值，`label` 为展示文字 |
| `dynamic_copy` | JSON 对象，覆盖动态提示；可用键见 `src/components/RfqForm.astro` 的 `fallbackCopy`，另有 `process_placeholder` 和 `quantity_placeholder` |
| `form_layout` | JSON 对象，例如 `{"main":["name","email","company","country","phone","attachment"],"optional":["process","material","quantity","tolerance","documents","details"]}` |

布局以完整字段控件为单位排序并跨组移动，未列出的字段保留，不支持新增任意控件或删除必填校验。必填姓名、邮箱、公司和国家即使被误列在 `optional` 中，也会留在主表单区，避免隐藏于默认收起的分组。`phoneCountryCode` 与 `phone` 指向同一电话控件；`documents` 指向整个复选组。布局、选项和脚本提示 JSON 在后台编辑，标题、说明、上传提示可在前台点选。材料只能选择已配置选项。提交端重新读取已发布配置校验选项；配置缺失或格式错误时拒绝保存。

`npm run emdash:seed:prepare` 同时生成仅含 RFQ 的 `seed/rfq.json`。已有数据库应先备份，再导入该包，避免重新导入其他页面：

```bash
npx emdash seed seed/rfq.json --validate
npx emdash seed seed/rfq.json --database ./data/emdash.db --uploads-dir ./data/uploads --skip-media --on-conflict skip
```

`skip` 保留已有人工配置；不会自动覆盖已有记录。修改选项后，旧页面可能提交过期选项，服务端会拒绝，需刷新表单。

表单通过同源 `POST /_emdash/api/plugins/belaro-rfq/submit` 提交 multipart。EmDash 路由在读取请求体时限制实际字节数为 **8,388,608 bytes（8 MiB）**，不只检查 `Content-Length`；超限返回 HTTP 413。允许 PDF、STEP、STP、IGES、IGS、X_T、DWG、DXF、ZIP 扩展名，不执行上传内容。

询盘存入插件的 `submissions` 私有存储。Cloudflare 新附件使用 `PRIVATE_FILES` 私有 R2 绑定，Node 本地/容器使用 `data/private-rfq/` 或 `RFQ_PRIVATE_UPLOAD_DIR`，均不加入公开媒体库。构建按部署目标选择插件入口，R2 失败不回退到本地或公开存储；历史本地附件不会自动迁移。详情见 [RFQ 私有附件部署与故障排查](DEPLOYMENT.md#rfq-私有附件与-attachment_save_failed)。EmDash 后台左侧 RFQ 分组中的“RFQ 询盘”页面提供按状态筛选、当前页搜索、分页、询盘详情、处理状态更新和私有附件下载。列表 `/_emdash/api/plugins/belaro-rfq/submissions`、状态更新 `PATCH /_emdash/api/plugins/belaro-rfq/updateSubmission?id=<询盘ID>` 及附件 `/_emdash/api/plugins/belaro-rfq/attachment?id=<询盘ID>` 均要求 `plugins:manage` 权限；Cookie 会话调用还需 `X-EmDash-Request: 1`，后台下载按钮已携带该请求头。处理状态为 `new`、`in_progress`、`quoted` 和 `closed`。

新询盘先写入 EmDash，再由 `email:send` capability 通过 EmDash 已配置并启用的邮件 provider 发送通知。设置服务端私密变量 `BELARO_RFQ_NOTIFICATION_TO` 为接收地址，并在 EmDash 的 Settings → Email 配好 provider；`.env.example` 不包含真实地址。通知包含询盘摘要、客户邮箱回复地址和后台入口，不附加图纸。未设置收件人/provider 时保存仍成功，询盘状态标记为 `not_configured`；发送异常时也不撤销询盘，标记为 `failed` 并记录不含客户字段的插件日志。状态 `sent` 表示 EmDash provider 接受了发送请求，不代表收件箱已投递。变更邮件 provider 或环境变量后需按部署方式重启服务。

### RFQ 后台导航入口

客户提交的询盘从后台左侧 **插件 → RFQ → RFQ 询盘** 打开；直达地址为 `/_emdash/admin/plugins/belaro-rfq/inquiries`。选择“全部状态”并刷新后，点击一条记录查看完整需求和附件。

原生 React 插件需要同时声明构建配置的 `adminEntry` / `adminPages` 和运行时插件的 `admin.entry` / `admin.pages`。前者负责加载页面组件，后者进入 EmDash manifest，供侧栏生成导航。只写前者会出现“直链能打开、左侧没有入口”。

项目使用 `src/plugins/rfq-admin-config.mjs` 共享两处声明，Node 和 Cloudflare 入口都通过同一个 RFQ 插件工厂返回导航元数据。该修复不修改询盘记录、不要求数据库迁移。重新执行 `npm run deploy:cloudflare` 成功后刷新后台，必要时使用 Ctrl+F5；仍缺失时检查插件启用状态及后台个人导航布局中的隐藏设置，不能只因缺少导航就重复初始化数据库或重新导入数据。

### Resend API 邮件配置

项目通过 npm 固定安装 `emdash-resend-email` 0.1.0，并在 `astro.config.mjs` 的 EmDash `plugins` 中注册。插件 ID 和邮件提供商选项均为 `resend`。它使用 Resend HTTPS API，不需要 SMTP 账号；权限限定为邮件 transport hook 和访问 `api.resend.com`，API Key 不进入源码或构建产物。

1. 在 Resend 验证发件域名，创建具有 Sending access 的 API Key，尽量限制到该域名。
2. 运行 `npx emdash secrets generate` 生成加密密钥，在服务端 `.env` 或运行环境中设置 `EMDASH_ENCRYPTION_KEY`。不要覆盖已有密钥；已有加密设置依赖原密钥。将密钥与数据库备份分开安全保存。
3. 重启开发服务；生产环境需重新构建并部署包含新依赖的应用。进入 EmDash 后台 Plugins，打开 `resend` 的设置；若插件尚未启用，先启用它。
4. 填写 `API key`、`Sender address` 和可选 `Sender name`。发件邮箱必须属于 Resend 已验证域名。保存后 API Key 作为 EmDash secret 设置加密存入数据库。
5. 打开 Settings → Email，在提供商下拉框中选择 `resend` 并保存，使用 Send test email 发往自己的邮箱完成真实投递验证。仅填写插件设置不会自动替换当前 SMTP 或 console 提供商。
6. 在运行环境中设置 `BELARO_RFQ_NOTIFICATION_TO=接收询盘的邮箱` 并重启服务。RFQ 通知和 EmDash 系统邮件共用选中的提供商；RFQ 的 Reply-To 保持为客户邮箱，发件人使用上述 Resend 配置。

本机 `.env` 的变量由开发服务加载。手动 Docker Compose 已透传 `EMDASH_ENCRYPTION_KEY` 和 `BELARO_RFQ_NOTIFICATION_TO`；在实际供 Compose 读取的环境文件或受限运行环境中设置它们，再重新创建服务。当前自动部署已移除，Cloudflare 适配尚未完成，不能把本机 `.env` 配置视作生产已生效。

测试邮件提示 `Resend is not configured` 时检查插件设置；401/403 时检查 Key 权限和域名验证；429 时检查 Resend 配额。插件会向 EmDash 返回 API 错误，发送记录仅记录 Resend message ID 与来源。请求被接受不等于最终送达，需结合收件箱和 Resend 投递记录核验。不要使用 `emdash-console-email` 验收真实发信，它仅供开发调试。

Resend 回归测试运行 `node --test tests/resend-email.test.mjs`，使用模拟 HTTP，不发送真实邮件。若需验证本机开发后台的提供商注册及设置字段，在 PowerShell 中先设置 `$env:RESEND_TEST_URL='http://127.0.0.1:4321'` 再运行同一命令；该检查仅允许本机地址，使用开发认证读取配置结构，不修改邮件设置。生产构建和本机注册验证均已通过，真实邮件投递仍需配置凭据后人工测试。

RFQ 正式环境应启用 Turnstile：构建时配置公开 `PUBLIC_TURNSTILE_SITE_KEY`，运行环境同时配置服务端 `BELARO_TURNSTILE_SECRET_KEY` 和准确的 `BELARO_TURNSTILE_HOSTNAME`（仅 hostname，不含协议和路径）。服务端验证 token 的成功状态、`action=rfq` 和 hostname；Secret 留空时服务端不校验，因此不能视为已启用人机验证。Site Key 缺失时前端不会展示验证控件，三项配置必须成套设置；修改 Site Key 后需重新构建部署。生产反向代理的请求体限制不得低于 8 MiB。数据库与私有附件目录需要一起持久化和备份。

单元测试使用 `node --test tests/rfq-emdash.test.mjs tests/rfq-contact-storage.test.mjs`；对本机隔离开发服务执行 HTTP 边界及私有接口回归时，设置 `RFQ_TEST_URL=http://127.0.0.1:<端口>` 后运行 `node --test tests/rfq-http-boundary.test.mjs`。集成测试只接受 loopback 地址，检查 8 MiB、超限、chunked 请求、方法限制及未授权询盘列表，不创建有效询盘。

## 验证与备份

```bash
node --test tests/cms-page-content.test.mjs
npm run emdash:check
node --test tests/cms-browser.test.mjs
npm run build
```

覆盖检查需要已启动的本机开发服务，逐页验证公开内容、管理员工具栏及全部字段标记。浏览器测试需要现有环境提供 Playwright/Chromium，验证桌面、手机、文字点选、图片选择器和批注入口。本轮在隔离数据库服务 `127.0.0.1:4331` 上验证了英文桌面、英文手机和中文手机 RFQ 页面，HTTP 状态均为 200，无横向溢出和页面脚本异常；同时验证布局跨分组排序、复合电话控件保留、必填字段保护及选项状态保留。PowerShell 设置 `$env:CMS_TEST_WRITES='1'` 后运行浏览器测试，还会在本机临时保存一个新迁移字段的草稿、验证访客隔离、创建并删除测试批注，最后丢弃测试草稿恢复原文；检测已有草稿则拒绝修改。该开关只用于本机，默认不写内容。

本轮已完成 RFQ 单元和存储测试 7 项、隔离 HTTP 边界测试 2 项、英文/中文桌面手机浏览器检查及生产构建。HTTP 测试覆盖恰好 8 MiB、超出 1 byte、无 `Content-Length` 的 chunked 超限请求、方法限制和未授权私有接口；未创建有效询盘。生产构建通过，保留既有依赖警告。生产运行模式抽查首页、英中文 About 页也保持绑定。2026-12-13 的迁移前一致性备份为 `data/backups/before-site-content-1797171653997.db`，管理员及原首页记录保留。备份仅在本机，不代表已配置生产自动备份。

## 部署与密钥

目标部署平台为 Cloudflare。当前项目依赖 Node SSR、本地 SQLite、媒体目录和 RFQ 私有附件文件，尚未完成 Workers、D1 与 R2 适配。按要求已移除自动发布工作流和专用远程部署脚本；Docker 工具仅供手动 Node 容器运行。具体边界和适配条件见 [部署说明](DEPLOYMENT.md)。

复制 `.env.example` 后设置站点地址、SQLite 地址和原有公开前端配置。`EMDASH_ENCRYPTION_KEY` 用于需要加密存储的插件凭证；生成命令为：

```bash
npx emdash secrets generate
```

生成的真实密钥只能放在受限的运行环境配置/Secret Store 中，不能提交到 Git、镜像或公开构建参数。更换该密钥可能导致已加密凭证无法解密，必须与数据库备份分开安全保存。后续迁移到 Cloudflare 时需使用原密钥和平台 Secret，不能重新生成密钥替代已有数据库依赖的值。

## Agent 工具

已安装官方 `building-emdash-site` 与 `emdash-cli` skills，位于 `.agents/skills/`。仓库 `.mcp.json` 配置只读 EmDash 文档 MCP：`https://docs.emdashcms.com/mcp`。使用前应阅读对应 skill 的 `SKILL.md`，并以官方文档和当前 CLI 帮助为准。开发辅助配置不参与生产运行，也不会自动创建管理员账号。

## 历史内容迁移（2026-12-14）

已使用 `migration/wordpress-export.xml` 完成本机数据库导入：7 篇已发布文章（英文 4 篇、中文 3 篇）、3 组原生翻译关联、15 个独立本地媒体（对应 30 条 WordPress 附件记录）。导入期间产生的 26 条 `wordpress_archive` 历史存档记录已在 2026-12-14 清空回收站并永久删除，非路由集合也已移除；存档不会提供原 WordPress 页面路由。

原始文章元数据保存在 `wordpress_source`，原发布日期保存在 `source_published_at`，前端优先展示原日期。文章正文和封面使用 EmDash Portable Text 和媒体组件，支持原生编辑。旧文章组件的 WordPress 客户端查询、评论及投票脚本已移除，评论继续使用 EmDash 原生组件。详情见 [历史内容与清理记录](CONTENT-MIGRATION.md)。

## 尚待完成

- 将逐页导航及页脚整合为真正共享的全局内容，并补齐 SEO、控件选项及脚本动态提示。
- 为生产 EmDash 数据库、上传媒体和加密密钥配置并演练备份恢复。
- 重新设计 SSR 部署流水线中 EmDash 加密密钥的安全注入方式，再启用依赖密钥的插件配置。

## 政策内容审核

隐私政策模板和种子已将询盘及评论处理服务更正为 EmDash。本机英中文两个政策区块中的四个原文字段已通过 EmDash CLI 更新，更新前校验版本、无人工草稿且内容与旧原文一致，并完成数据库及原字段备份。四个字段的前台签名也已校准，保留编辑及批注入口。生产仍需随数据库同步，并审核实际政策内容。

已发布的 `site_sections` 不会随代码或种子自动覆盖。后续修改模板文字时必须校准对应编辑绑定，不能重新生成全站种子覆盖人工内容。
