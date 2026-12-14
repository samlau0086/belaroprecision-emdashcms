# EmDash SSR 部署

## 运行架构

生产应用由 Astro 6 与 `@astrojs/node` standalone adapter 提供 SSR，EmDash CMS 和前台共用 Node.js 服务。容器内部监听 3000 端口，健康检查地址为 `/healthz`。Docker Compose 默认将容器映射到 VPS 的 `127.0.0.1:8080`，外部 Nginx 或 Caddy 应将 HTTPS 请求代理到该地址。

当前仅支持 Node SSR 发布，不提供静态 Pages 发布流程。

## 本地运行

要求 Node.js 22 和 npm：

```bash
npm ci
npm run dev
```

开发地址默认为 `http://localhost:4321/`，EmDash 管理后台为 `http://localhost:4321/_emdash/admin`。生产构建检查：

```bash
npm run build
```

## 数据与媒体持久化

EmDash SQLite 数据库和上传媒体必须持久保存。Compose 使用 `emdash-data` 命名卷挂载 `/app/data`；升级镜像时应沿用相同 Compose 项目名及卷。删除卷会删除站点数据库和上传文件。上线前应为数据库、媒体及恢复步骤建立独立备份。

`EMDASH_SITE_URL` 默认是 `https://belaroprecision.com`。`EMDASH_DATABASE_URL` 在容器中固定为 `file:/app/data/emdash.db`。不要将运行数据库放在临时容器层。

## 首次初始化

1. 部署并等待容器健康检查通过。
2. 通过正式站点的 `/_emdash/admin` 打开管理后台，完成首次管理员初始化。
3. 检查 EmDash collection 是否已加载，并确认媒体上传可用。
4. `seed/seed.json` 是项目内容模型和示例记录。可先在本地验证：

```bash
npx emdash seed seed/seed.json --validate
```

验证不会创建内容；生产库如已有人工内容，不要重复导入示例数据。

## GitHub Actions VPS 发布

现有 `.github/workflows/deploy.yml` 在 `main` 分支构建 Node SSR 镜像，检查容器健康、首页、询价页及 404，再通过 SSH 上传镜像并由 Compose 更新。配置 SSH 的 `VPS_HOST`、`VPS_USER`、`VPS_SSH_KEY` Secrets，以及 `VPS_SSH_PORT`、`DOCKER_PLATFORM`、`HTTP_BIND_ADDRESS`、`HTTP_PORT` Variables。VPS 需要 Docker Engine、Docker Compose、OpenSSH、Bash、tar、gzip 和 `flock`。

默认端口配置仅允许本机反向代理访问。不要将 `HTTP_BIND_ADDRESS` 改成 `0.0.0.0`，除非确实需要让容器端口直接暴露给外部网络并已配置相应访问控制。

部署脚本为每次发布创建版本目录和环境文件，并复用 Compose 命名卷。当前工作流尚未安全地把 `EMDASH_ENCRYPTION_KEY` 注入 VPS；依赖该密钥的插件 Secret 配置暂不能通过这条自动发布流程启用。

## EmDash 密钥

需要在 EmDash 中保存加密凭证时，先按 EmDash 官方要求生成加密密钥：

```bash
npx emdash secrets generate
```

真实密钥必须通过受限的运行环境密钥管理方式保存，不能提交到 Git、镜像或公开构建变量。数据库备份必须与密钥分开但同步保管；丢失或更换密钥可能令已加密的凭证无法解密。当前部署工作流没有密钥注入功能，不要把 `.env.example` 的空占位项当成已配置。

`compose.yaml` 已将 `EMDASH_ENCRYPTION_KEY` 与 `BELARO_RFQ_NOTIFICATION_TO` 传入容器，但部署主机仍须在 Compose 实际读取的环境中提供值；自动发布产生的独立环境文件尚未注入这些值。Resend API Key 不放入 Compose，应用部署后在 EmDash 的 Plugins → resend 设置中填写，然后在 Settings → Email 选择 `resend`。详见 [Resend API 邮件配置](EMDASH-MIGRATION.md#resend-api-邮件配置)。

## 验收

发布后通过正式域名检查：

- `/` 返回首页。
- `/_emdash/admin` 可打开管理后台。
- `/healthz` 返回成功。
- 管理后台可保存内容，前台可读取首页 Hero 与 SEO 字段。
- 重建容器后数据库记录及上传媒体仍存在。
- 反向代理保留原始 Host、客户端 IP 和 HTTPS 协议信息。

本地 Docker 健康检查及自动化路由检查不代替 VPS、域名、TLS、备份恢复和真实后台初始化验收。
