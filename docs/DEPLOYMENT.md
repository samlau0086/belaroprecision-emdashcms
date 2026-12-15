# Cloudflare 部署状态与本地运行

> 2026-12-15 更新：网站内容已导入线上 D1，已只读核实 7 篇文章与 1,537 条网站区块；正式站点为 `belaroprecision.com`。新增公开 HTML 快照与管理员动态分流，构建和发布操作见 [公开快照指南](PUBLIC-SNAPSHOTS.md)。下文旧 staging 验收记录仅代表迁移当时状态；RFQ 私有 R2 适配已实现，修复版本的发布、线上验收、历史附件迁移及真实发信仍待完成。

## 当前状态

目标平台为 Cloudflare，使用 Astro 6 兼容的 `@astrojs/cloudflare`、EmDash 1.7.1、D1、R2 和 Session KV。Worker 为 `belaro-precision`，正式站点为 `https://belaroprecision.com`。资源名称仍带 staging，但网站内容已导入且后台已初始化；D1 已只读核实 7 篇文章和 1,537 条网站区块。默认本地开发仍使用 Node、SQLite 和文件存储。公开快照与管理员动态分流的构建、发布和验收见 [公开快照指南](PUBLIC-SNAPSHOTS.md)。

按要求已移除 GitHub Actions 自动部署工作流、远程部署脚本与专用运行配置模板。当前没有仓库内自动部署入口，不要求配置 SSH 或远程服务器凭证；也没有尚未验证的 Cloudflare 发布工作流。此变更需提交并合并至实际发布分支后才影响 GitHub 上的工作流。已有平台后台配置的 Git 自动构建不由仓库文件控制，本次未修改线上平台设置。

`Dockerfile` 与 `compose.yaml` 仅保留为手动 Node 容器运行工具。它们不代表已支持 Cloudflare，不能将 Node SSR 的 `dist/` 当成静态 Pages 产物上传后视为完整上线，否则后台、可视化编辑和 RFQ 都不能按现有架构运行。

## Cloudflare 适配条件

控制台 Cache Rules、Security Rules、限流建议及 Worker 页面缓存的实现边界见 [Cloudflare 缓存与安全配置](CLOUDFLARE-CACHE-SECURITY.md)。该文档是待实施方案，不代表线上规则或整页缓存已经启用；资源超限仍需结合 Worker 日志确认原因。

Cloudflare 构建模式可通过 `npm run build:cloudflare` 验证，Wrangler 配置位于 `wrangler.jsonc`。当前尚未完成以下生产工作：

1. 验证已导入 D1 的业务内容、文章、语言关联和可视化编辑。
2. 验证已导入媒体在 R2 的读取、上传和图片处理，另行处理导入报告中的外部媒体引用。
3. RFQ 已增加私有 R2 适配：Cloudflare 构建使用 `src/plugins/rfq-cloudflare.mjs`，新附件写入 `PRIVATE_FILES` 的 `rfq/<UUID>.<扩展名>`；Node 构建继续使用私有目录。仍需完成线上提交和管理员下载验收，保留完整请求体 8 MiB 上限及现有表单校验。
4. 将历史 RFQ 私有附件迁入私有 staging R2，并验证原有权限边界。
5. 正式站点地址已配置，仍需核对原加密密钥、邮件通知和 Turnstile，完成真实集成验收及备份恢复验证。

本机 SQLite 文件、`data/uploads/` 和 `data/private-rfq/` 不会因上传代码自动迁入 D1/R2。当前内容已通过单独的导入操作迁入；`wrangler.jsonc` 继续使用现有资源，不能因为名称包含 staging 就重新创建或清空。私有附件和剩余业务功能仍需验收。

### Staging 管理员初始化

现有站点已经完成管理员初始化，无需重新初始化。仅全新空数据库才需要通过 setup 注册首个管理员与 Passkey。不要把密码、Passkey 恢复信息或密钥发送到聊天中，也不要对现有 D1 重复执行覆盖导入。

适配依据：[EmDash 官方文档](https://docs.emdashcms.com/)。具体接口以项目所用版本及官方 Cloudflare 配置说明为准。

## RFQ 私有附件与 ATTACHMENT_SAVE_FAILED

Cloudflare 的 RFQ 插件已改为通过现有 `PRIVATE_FILES` 绑定使用 `belaro-precision-private-staging` 私有 R2 桶。公开媒体继续使用 `MEDIA`，不混用两个桶，不为私有桶启用公开访问或绑定公开域名。Worker 使用原生绑定，无需配置 R2 S3 API Key，也无需重建桶。

此前 RFQ 仍尝试写入本地 `data/private-rfq/`，会在 Worker 上出现 `ATTACHMENT_SAVE_FAILED`。修复后的 Cloudflare 构建选择专用插件入口，附件写入 R2 后才保存询盘；询盘保存失败时尝试删除刚上传的附件，清理失败仅记录附件 ID 日志，需后续核查孤立对象。R2 绑定缺失或写入失败时返回 500，不回退到本地目录或公开媒体。前端对 5xx 显示服务暂不可用，保留已填内容，不再提示检查字段。

附件记录带有 `storage: "r2"`，下载仅通过要求 `plugins:manage` 的 EmDash 私有路由返回，使用 `application/octet-stream` 和附件响应头。后台下载按钮携带同源会话及 `X-EmDash-Request: 1`，不会提供公开直链。无 `storage` 的历史记录视为本地附件，不能直接从 R2 下载；历史文件和记录需要单独迁移，本次不会自动覆盖或迁移旧数据。

本地 Node 继续使用 `RFQ_PRIVATE_UPLOAD_DIR` 或默认 `data/private-rfq/`。Cloudflare 不读取此目录。数据库与对应的附件存储应配套备份。

验证与发布：

```powershell
node --test tests/rfq-emdash.test.mjs tests/rfq-attachments.test.mjs tests/rfq-r2-worker.test.mjs tests/rfq-contact-storage.test.mjs tests/deployment-config.test.mjs
npm run deploy:cloudflare
```

单元测试覆盖 R2 上传、中文文件名、二进制下载、绑定缺失、保存失败清理及本地存储；workerd 测试只使用本机隔离 R2，不能代替线上集成验收。发布前必须完成公开快照生成，不能只部署动态构建丢失公开页面快照。

2026-12-15 本次修复验证：上方测试命令 21 项全部通过，无跳过；`npm run build:cloudflare` 和 `npm run build -- --outDir data/.rfq-node-build` 均通过。后者将 Node 验证产物放在已忽略的目录，保留 Cloudflare 构建产物。

本次尝试 `npm run snapshots:build` 时，线上 D1 内容副本准备因 Wrangler 认证失败而中止；首次提示 OAuth Token 过期且无法连接认证服务器，使用本机系统代理重试后提示缺少可用 API Token。因此未部署此次修复，也未通过生产表单创建测试询盘。已有线上版本不受本机构建失败影响。

遇到上述登录问题时，在项目目录的本机 PowerShell 重新授权 Cloudflare：

```powershell
npx wrangler login
# 浏览器授权完成后，返回同一个终端执行：
npm run deploy:cloudflare
```

这里需要的是 Wrangler 的 Cloudflare 授权，与 `npx emdash login` 的 CMS 授权不同。若终端无法连接认证服务器，按本机实际代理配置 `HTTP_PROXY` / `HTTPS_PROXY` 后重试；本机代理地址不应写入线上 Worker 配置。也可使用具有所需 D1、R2、Worker 部署权限的 `CLOUDFLARE_API_TOKEN`，真实 Token 仅留在受限环境，不写入文档或聊天。

线上验收时提交一条明确标注的测试询盘及小附件，在后台确认记录、附件字节和下载结果，并验证匿名访问附件接口被拒绝。有效提交可能触发真实邮件，不作为自动只读探测。此次修改的上线及真实发信状态应以实际验收记录为准。

## www 跳转根域名

本站统一使用 `https://belaroprecision.com`。以下是控制台配置指引，不代表 DNS、证书或跳转规则已经配置并通过线上验收。只修改这些控制台设置无需重新构建或部署项目。

### 1. 配置 www 的 DNS 记录

进入 Cloudflare，选择 `belaroprecision.com`，打开 **DNS → Records → Add record**，填写：

| 字段 | 值 |
| --- | --- |
| Type | `A` |
| Name | `www` |
| IPv4 address | `192.0.2.0` |
| Proxy status | **Proxied**，橙色云朵 |
| TTL | Auto |

`192.0.2.0` 是纯跳转使用的占位地址，不是网站服务器。必须开启代理，请求才能进入 Cloudflare 执行跳转；不要切换为 DNS only。已有同名 A、AAAA 或 CNAME 记录时，先核对用途，再调整为这套配置，避免记录冲突。

保留根域名现有的 Worker Custom Domain 绑定和 DNS 记录。`www` 只负责跳转，无需再绑定到 Worker，也无需添加 `www` 的应用路由。

### 2. 创建 Redirect Rule

进入该域名的 **Rules → Redirect Rules**，创建 **Single Redirect**。如果界面从 **Rules → Overview → Create rule** 进入，选择 Redirect Rule。规则名称可填写 `www-to-root`。

选择自定义筛选表达式（Custom filter expression），填写：

```text
(http.host eq "www.belaroprecision.com")
```

目标 URL 类型选择 **Dynamic**，表达式填写：

```text
concat("https://belaroprecision.com", http.request.uri.path)
```

状态码选择 **301**，开启 **Preserve query string**（保留查询字符串），然后部署规则。将此规则放在可能重叠的通用跳转规则之前；检查已有规则，避免根域名又跳回 `www`，造成循环。

预期 `http://www.belaroprecision.com/about/?utm_source=test` 和 HTTPS 版本都会跳到 `https://belaroprecision.com/about/?utm_source=test`，保留页面路径及广告归因参数。已有 HTTP → HTTPS 规则可能增加一次跳转，需用下方命令检查实际跳转链。

### 3. 检查证书与站点地址

在 **SSL/TLS → Edge Certificates** 确认有效的边缘证书覆盖 `www.belaroprecision.com`，或者覆盖 `*.belaroprecision.com`。HTTPS 请求会先进行 TLS 握手，再收到跳转响应，因此 `www` 即使只做跳转也必须有有效证书。

Cloudflare 构建使用的 `wrangler.jsonc` 中，`vars.EMDASH_SITE_URL` 保持 `https://belaroprecision.com`。日常后台登录也统一使用根域名的 `/_emdash/admin`；Passkey 与注册域名绑定，www 跳转不会迁移其他域名下的凭据。

### 4. 使用 PowerShell 验证

保存 DNS 和规则后执行：

```powershell
Resolve-DnsName www.belaroprecision.com
curl.exe -I "http://www.belaroprecision.com/about/?utm_source=test"
curl.exe -I "https://www.belaroprecision.com/about/?utm_source=test"
curl.exe -I "https://belaroprecision.com/about/?utm_source=test"
```

开启代理后，DNS 应返回 Cloudflare 边缘地址，不应直接返回占位地址。www 请求应返回 `301`，`Location` 应为 `https://belaroprecision.com/about/?utm_source=test`；根域名页面应正常返回 `200`，且不再跳回 www。需要查看完整跳转链时执行：

```powershell
curl.exe -I -L --max-redirs 5 "https://www.belaroprecision.com/about/?utm_source=test"
```

若不能解析，检查记录名称、域名的 Cloudflare Nameservers 和 DNS 生效情况；若 TLS 失败，检查边缘证书状态；若出现占位地址连接错误，检查橙云代理及 Redirect Rule 是否启用、匹配。浏览器可能缓存 301，调整后优先用 `curl.exe` 复核。

官方参考：[www 跳转根域名](https://developers.cloudflare.com/rules/url-forwarding/examples/redirect-www-to-root/)、[控制台创建 Single Redirect](https://developers.cloudflare.com/rules/url-forwarding/single-redirects/create-dashboard/)。

## 本地运行

要求 Node.js 22 和 npm：

```bash
npm ci
npm run dev
```

Cloudflare 构建入口检查：

```bash
npm run build:cloudflare
```

该命令只验证 Worker 构建，不代表 D1/R2 已有数据，也不代表 RFQ 私有附件已经完成迁移。

开发地址默认为 `http://localhost:4321/`，EmDash 管理后台为 `http://localhost:4321/_emdash/admin`。生产构建检查：

```bash
npm run build
node ./dist/server/entry.mjs
```

Node standalone 默认监听 3000 端口，健康检查 `/healthz` 需成功读取 CMS 站点设置才返回成功。该构建验证当前 Node 运行方式，不验证 Cloudflare 兼容性。

## 手动 Node 容器

此方式仅用于手动运行，不会自动上传或发布。先从 `.env.example` 准备本地 `.env`，再执行：

```bash
docker build --tag belaroprecision:local .
docker compose --project-name belaroprecision --env-file .env up -d --wait
```

Compose 默认映射 `127.0.0.1:8080` 到容器 3000；镜像名称由 `.env` 的 `BELARO_IMAGE` 指定。镜像包含构建阶段安装的依赖和 Linux 原生模块，SSR 产物仍保留外部包引用。构建上下文排除真实 `.env`、数据库和媒体，手动容器使用独立命名卷，不会自动包含本机已迁移内容。

## 数据与媒体持久化

EmDash SQLite 数据库、上传媒体和 RFQ 私有附件必须持久保存。手动 Compose 使用 `emdash-data` 命名卷挂载 `/app/data`；重建容器时应沿用相同 Compose 项目名及卷。删除卷会删除站点数据库和上传文件。当前没有自动备份工具，需独立建立备份并验证恢复步骤。

`EMDASH_SITE_URL` 在 `.env` 中设置；本地留空使用当前访问地址，真实站点应与浏览器访问地址一致。`EMDASH_DATABASE_URL` 在手动镜像构建时和 Compose 中均固定为 `file:/app/data/emdash.db`。EmDash 的 SQLite 描述会写入构建产物，仅修改容器环境变量不能改变已构建的数据库路径；更换路径需重新构建镜像并同时调整挂载。不要将运行数据库放在临时容器层。

## 首次上线与历史内容

已有本机迁移内容时，不应把空数据库的管理员初始化视为迁移完成。代码或手动镜像不会自动读取或上传本机 `data/`、`.env` 或插件凭证。

迁移前停止开发服务及其他数据库写入程序，在受控位置备份实际 SQLite 数据库（包括存在的 `-wal` / `-shm`）、`data/uploads/` 和 `data/private-rfq/`，核对归档校验和。不要导入历史归档、备份或示例数据库代替当前实际数据库。

手动 Compose 项目名 `belaroprecision` 对应数据卷 `belaroprecision_emdash-data`。导入前必须先确认目标为空；已有数据卷必须先停服备份、核对内容，禁止覆盖导入。迁入数据库须同时在受限环境中配置**原来的加密密钥**，无需重新生成密钥。Cloudflare 的 D1/R2 数据导入不能直接照搬数据卷解包操作。

恢复后核对后台文章数、语言关联、媒体、RFQ 配置及历史询盘，再执行公开页面验收。数据与密钥均不提交仓库，也不放进 Docker 构建上下文。

仅全新空站点使用下列初始化流程：

1. 部署并等待容器健康检查通过。
2. 通过正式站点的 `/_emdash/admin` 打开管理后台，完成首次管理员初始化。
3. 检查 EmDash collection 是否已加载，并确认媒体上传可用。
4. `seed/seed.json` 是项目内容模型和示例记录。可先在本地验证：

```bash
npx emdash seed seed/seed.json --validate
```

验证不会创建内容；生产库如已有人工内容，不要重复导入示例数据。

## EmDash 密钥

需要在 EmDash 中保存加密凭证时，先按 EmDash 官方要求生成加密密钥：

```bash
npx emdash secrets generate
```

真实密钥必须通过受限的运行环境密钥管理方式保存，不能提交到 Git、镜像或公开构建变量。数据库备份必须与密钥分开但同步保管；丢失或更换密钥可能令已加密的凭证无法解密。生成命令仅用于全新站点，已有本机数据库须迁入原密钥；不要把示例文件的空占位项当成已配置。

手动 `compose.yaml` 将 `.env` 的运行配置传入容器；数据库和私有附件路径固定在数据卷内。Resend API Key 不放入 Compose，在 EmDash 的 Plugins → resend 设置中填写，然后在 Settings → Email 选择 `resend`。通知收件人使用 `BELARO_RFQ_NOTIFICATION_TO`。详见 [Resend API 邮件配置](EMDASH-MIGRATION.md#resend-api-邮件配置)。

## 在线客服配置与更换

本机 `PUBLIC_LIVECHAT_ENABLED`、`PUBLIC_LIVECHAT_SCRIPT_URL`、`PUBLIC_LIVECHAT_CHANNEL_ID` 与公开 Turnstile Site Key 在 `.env` 中配置，修改后需重新构建。手动 Docker 构建不会自动读取 `.env`，需要用 `--build-arg` 显式传入对应公开值，不能传入私密 Secret。没有自动工作流读取 GitHub Variables。GA4、GTM、Google Ads 与 Search Console 通过 EmDash 后台管理，详见 [Google 服务](GOOGLE-SERVICES.md)。

## 验收

后续 Cloudflare 适配必须在真实目标环境验证：

- `/` 返回首页。
- `/_emdash/admin` 可打开管理后台。
- `/healthz` 返回成功。
- 管理后台可保存内容，前台可读取首页 Hero 与 SEO 字段。
- Worker 更新后数据库记录、媒体及私有附件仍存在。
- RFQ 的 8 MiB 请求体边界、权限检查和邮件通知正常。
- 已有 Blog、评论层级、投票、Google 服务与原加密设置保持正常。

本地检查命令：

```bash
node --test tests/deployment-config.test.mjs tests/livechat-config.test.mjs
npm run build
```

这些检查只覆盖当前 Node 配置、健康端点和自动部署移除状态，不代替 Cloudflare 的域名、TLS、D1/R2、备份恢复及后台编辑集成验收。
