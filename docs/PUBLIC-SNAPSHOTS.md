# 公开 HTML 快照与管理员动态渲染

## 本次上线验收

2026-12-15 已部署到 Worker `belaro-precision`，版本 `0c4054f7-5951-49c4-8a27-21152230c55f`。线上 58 个页面逐一使用 HEAD 验证，均返回 HTTP 200 和 `X-Belaro-Render: snapshot`；广告参数请求继续读取快照，会话请求返回 `dynamic` 与 `private, no-store`，原始快照清单直接访问返回 404。本机 22 项回归及 6 项生产 Worker 集成检查通过。上述检查验证分流行为，不代表已经完成 CPU 采样分析或真实管理员可视化编辑验收。

另发现 `www.belaroprecision.com` 当前 DNS 查询返回名称不存在，HTTPS 连接失败；主域名和 workers.dev 均可访问。这是域名配置的待处理事项，本轮没有修改 DNS、证书或控制台安全规则。

## 工作方式

项目保留 Astro `output: 'server'` 与 EmDash 原生 SSR。Cloudflare Worker 入口先判断请求：

- 匿名 GET/HEAD 页面请求直接读取 Workers Static Assets 中的 HTML，不初始化 EmDash、不查询 D1、不进行页面 DOM 解析。
- Astro 会话 Cookie、EmDash 编辑 Cookie、Authorization、预览及其他功能查询参数绕过快照，交回 EmDash 验证身份。Cookie 的存在不会授予编辑权限。
- 后台、API、健康检查、RFQ 提交与评论操作保持动态。评论客户端加载时继续读取实时列表和投票。
- UTM、gclid 等广告参数允许读取同一份公开 HTML；浏览器地址不变，归因脚本继续读取参数。
- 尚无快照的页面保留动态回退。原始快照目录 `/__public-snapshots/` 不允许外部直接访问。

公开 HTML 的最终响应使用 `private, no-cache`，让浏览器重新验证、避免登录前后的页面混淆。底层 HTML 由 Static Assets 提供；这里不是依赖 Cloudflare Cache Rules 缓存 SSR 响应。不要用 Cache Everything 或强制 Edge TTL 覆盖该策略。动态 HTML 使用 `private, no-store`。

## 第一次构建与部署

在项目目录打开 PowerShell，确保当前 Cloudflare 登录凭据有 D1/R2 读取与 Worker 部署权限：

```powershell
npx wrangler whoami
npm run build:cloudflare:public
```

该命令先构建当前代码，再读取 `wrangler.jsonc` 指定的线上 D1，导出页面所需普通数据到独立临时副本，在本机生产 Worker 中渲染。迁移包与审计日志只复制表结构；D1 不支持导出 FTS 虚拟表，因此不复制派生搜索索引。恢复时使用 Node.js SQLite 解析导出文件，再通过参数化 D1 batch 写入本机副本，避免超长 SQL INSERT 的导入限制。线上数据库和索引不会被修改。不会把本机 `data/emdash.db` 当作内容源，不会访问线上页面触发 SSR CPU 限制，也不会依赖不稳定的远程绑定代理。导出阶段仍需要网络与 Cloudflare D1 读取授权，可能短暂占用数据库；不要在导入或大量编辑期间生成。

生成器不发送 Cookie 或管理员授权，拒绝错误页、开发资源、本机链接、带会话响应及已生成的旧快照。覆盖 42 个中英文业务页面、中英文 Blog 列表、数据副本中的所有已发布文章及链接发现的分类。文章使用站点现有路由函数生成地址，不受 Blog 列表 100 条上限或 CMS 默认站点地图路径影响。构建期间请暂停修改 CMS 结构，保证结构导出与内容副本一致。

完整成功后，生成清单在 `dist/client/__public-snapshots/manifest.json`，包括页面路径、生成时间、来源 D1 ID、数据副本 SHA256 与 HTML SHA256。该文件不含访问凭据，整个 `dist/` 不提交 Git。临时数据库副本可能含私密数据，只存于 Git 忽略的 `data/.snapshot-build-*`，正常完成或失败清理时会删除，不放入 `dist/`。进程被强制终止时可能留下临时目录，需确认不再运行后清理。

确认构建成功后部署：

```powershell
npx wrangler deploy
```

平时可合为一条：

```powershell
npm run deploy:cloudflare
```

## 后台内容更新

1. 登录 `/_emdash/admin`，编辑并预览；有管理员会话的前端继续动态渲染。
2. 发布完成后，在本机运行 `npm run deploy:cloudflare`。
3. 所有快照生成、校验成功才会进入部署。生成或部署失败，线上仍使用上一版部署。

当前没有自动发布钩子。发布、撤稿、删除文章、评论开关、RFQ 显示配置、导航或 Google 插件配置变化后，都需要重新生成并部署，才会改变公开 HTML。撤稿不会自动删除上一版公开快照；需要立即撤下内容时应立即重新部署。动态 API 的权限、评论开关及服务端表单校验仍按实时状态执行。

修改了源码时必须运行完整构建；仅需刷新 CMS 内容且 `dist/` 确认对应当前源码时，可运行 `npm run snapshots:build` 后部署。不要在生成失败后手动跳过校验直接部署。

## 验收与故障排查

```powershell
curl.exe -I https://belaroprecision.com/
curl.exe -I https://belaroprecision.com/zh-cn/
curl.exe -I https://belaroprecision.com/blog/
```

公开页面应有 `X-Belaro-Render: snapshot`。后台登录后用浏览器开发者工具查看页面文档请求，应有 `X-Belaro-Render: dynamic` 和 `Cache-Control: private, no-store`；确认可视化编辑仍可用。不要把管理员 Cookie 复制到聊天、日志或脚本。

生成时出现 D1 连接、授权、站点地图空数据或页面校验错误时应停止部署；先核对真实线上数据与远程绑定。生成器不会回退到本机旧数据库。页面经过时间不等于 CPU 时间，CPU 是否改善还需观察 Cloudflare Worker 日志。

本地回归命令：

```powershell
node --test tests/public-snapshots.test.mjs tests/deployment-config.test.mjs tests/comments.test.mjs tests/cms-page-content.test.mjs
node --test tests/public-snapshot-worker.test.mjs
```
