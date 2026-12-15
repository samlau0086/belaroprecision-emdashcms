# Cloudflare 部署状态与本地运行

## 当前状态

目标平台为 Cloudflare。当前分支已接入 Astro 6 兼容的 `@astrojs/cloudflare`、EmDash 1.7.1 的 `@emdash-cms/cloudflare`、D1/R2 配置入口和 Wrangler 配置；完整生产迁移尚未完成，当前仍保留 Node、SQLite 和本地文件存储作为默认本地运行模式。Staging Worker `https://belaro-precision.belaroprecision.workers.dev` 已部署。首页、中文首页、Blog、管理后台和 `/healthz` 均返回 HTTP 200；`/healthz` 会查询 CMS 站点设置，证明 Worker 可运行时读取 D1。Staging D1 已安装表结构，但业务内容表当前均为 0 条记录。本机内容、媒体和 RFQ 附件尚未迁入。Cloudflare staging 另有 `SESSION` KV namespace，供 Astro/EmDash 管理员会话使用。

按要求已移除 GitHub Actions 自动部署工作流、远程部署脚本与专用运行配置模板。当前没有仓库内自动部署入口，不要求配置 SSH 或远程服务器凭证；也没有尚未验证的 Cloudflare 发布工作流。此变更需提交并合并至实际发布分支后才影响 GitHub 上的工作流。已有平台后台配置的 Git 自动构建不由仓库文件控制，本次未修改线上平台设置。

`Dockerfile` 与 `compose.yaml` 仅保留为手动 Node 容器运行工具。它们不代表已支持 Cloudflare，不能将 Node SSR 的 `dist/` 当成静态 Pages 产物上传后视为完整上线，否则后台、可视化编辑和 RFQ 都不能按现有架构运行。

## Cloudflare 适配条件

控制台 Cache Rules、Security Rules、限流建议及 Worker 页面缓存的实现边界见 [Cloudflare 缓存与安全配置](CLOUDFLARE-CACHE-SECURITY.md)。该文档是待实施方案，不代表线上规则或整页缓存已经启用；资源超限仍需结合 Worker 日志确认原因。

Cloudflare 构建模式可通过 `npm run build:cloudflare` 验证，Wrangler 配置位于 `wrangler.jsonc`。当前尚未完成以下生产工作：

1. 将本机 EmDash 内容包导入 staging D1；导入前先生成并审核 EmDash CLI 的差异方案。
2. 将 EmDash 本地媒体迁入 staging R2，验证媒体读取、上传、图片处理与前端可视化编辑。
3. 将 `src/plugins/rfq.mjs` 对 `node:fs/promises` 的附件读写改为私有 R2；附件下载必须继续检查后台身份和权限，不能直接作为公开媒体存放。保留完整请求体 8 MiB 上限及现有表单校验。
4. 将历史 RFQ 私有附件迁入私有 staging R2，并验证原有权限边界。
5. 配置正式站点地址、原有加密密钥、邮件通知和 Turnstile，完成 Cloudflare 环境下的真实集成验收及备份恢复验证。

本机 SQLite 文件、`data/uploads/` 和 `data/private-rfq/` 不会因上传代码自动迁入 D1/R2。当前已创建 staging KV 并部署 staging Worker，但尚未导入内容、媒体、私有附件或密钥。`wrangler.jsonc` 指向 staging 资源，不能直接用于生产发布。后续只有在上述功能通过验收后，才应配置生产资源和正式域名。

### Staging 管理员初始化

Staging 数据库尚无管理员账号。首次打开 [staging 管理后台](https://belaro-precision.belaroprecision.workers.dev/_emdash/admin/setup) 时，EmDash 会启动初始化流程并要求注册 Passkey。请由站点负责人本人在浏览器中完成首个管理员创建；不要把密码、Passkey 恢复信息或密钥发送到聊天中。完成后即可生成本机到 staging 的内容导入分析方案。导入会修改 staging D1，因此必须先审阅差异方案，再单独确认执行。

适配依据：[EmDash 官方文档](https://docs.emdashcms.com/)。具体接口以项目所用版本及官方 Cloudflare 配置说明为准。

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
