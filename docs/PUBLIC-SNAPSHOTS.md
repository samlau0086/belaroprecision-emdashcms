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

## 静态站点地图

`npm run build:cloudflare:public` 和 `npm run deploy:cloudflare` 会同步生成 `dist/client/sitemap.xml`。仅运行 `npm run build:cloudflare` 只得到动态 Worker，不生成这份文件；Node 开发和 standalone 部署保留 EmDash 原有的运行时站点地图。Cloudflare 快照构建不使用运行时 sitemap 枚举页面，避免 CMS 默认路由与本站文章地址不同或列表分页造成漏页。

地图由 `scripts/public-sitemap.mjs` 生成，来源是本次线上 D1 副本渲染成功的同一批公开 HTML：

- 只纳入 HTTP 200、同站 HTTPS、与自身地址一致的 canonical，不收录后台、API、健康检查、原始快照、旧文章跳转和 404 地址。
- 读取最终 HTML 的 robots/googlebot meta 及响应的 `X-Robots-Tag`，排除 `noindex` 或 `none`。公开页面允许设置 noindex 并继续生成快照，但不会出现在地图里。
- canonical 指向外站、别名目标、查询参数或片段时不收录当前页；缺失、重复或无法解析的 canonical 使构建失败，避免静默漏页。
- URL 使用标准 URL 编码，去重、排序并进行 XML 转义。英中文地址分别收录，页面自身的 hreflang 保留。不把构建时间写成页面更新时间，不生成未经验证的 lastmod、priority 或 changefreq。
- 空地图、超过 50,000 个 URL、单 URL 超出协议长度或 XML 超过 50 MiB 时停止构建；未来超出单文件限制须先实现 sitemap index。现有快照生成器另有 10,000 页保护上限。

页面和 XML 完成校验后一起更新构建产物，清单中的 `sitemap` 记录 URL 数量和 XML SHA256。生成失败时 `npm run deploy:cloudflare` 不会进入上传阶段，线上保留上一版。不要跳过失败校验手动部署残留产物。

现有 Wrangler 配置为静态资源优先，`/sitemap.xml` 不在 `run_worker_first` 列表中；文件存在时直接由 Static Assets 返回，不执行 EmDash 或读取 D1。`public/_headers` 为它设置 `application/xml; charset=utf-8`、`X-Content-Type-Options: nosniff` 和 `Cache-Control: public, max-age=0, must-revalidate`，由静态资源服务提供 ETag/304。这个固定地址不能使用 `immutable` 或一年浏览器缓存，以免发布和撤稿后地图过时。无需为此新增 Cache Rule；不要用控制台规则强制覆盖响应缓存策略。

`public/robots.txt` 已声明正式根域名下的 `/sitemap.xml`，无需另建 sitemap 地址。后台发布、撤稿、删除或修改 canonical/noindex 后，执行完整部署命令，公开 HTML 和地图才会同步更新。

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
curl.exe -I https://belaroprecision.com/sitemap.xml
```

公开页面应有 `X-Belaro-Render: snapshot`。后台登录后用浏览器开发者工具查看页面文档请求，应有 `X-Belaro-Render: dynamic` 和 `Cache-Control: private, no-store`；确认可视化编辑仍可用。不要把管理员 Cookie 复制到聊天、日志或脚本。

站点地图应为 HTTP 200、XML Content-Type、`public, max-age=0, must-revalidate`，不含会话 Cookie；携带当前 ETag 的 `If-None-Match` 请求应返回 304。核对地图中的 loc 与本次清单中可索引页面的 canonical 一致，不要只检查是否返回 200。全量一致性和 HEAD/304 检查已纳入下面的生产 Worker 集成测试。

生成时出现 D1 连接、授权、站点地图空数据或页面校验错误时应停止部署；先核对真实线上数据与远程绑定。生成器不会回退到本机旧数据库。页面经过时间不等于 CPU 时间，CPU 是否改善还需观察 Cloudflare Worker 日志。

本地回归命令：

```powershell
node --test tests/public-sitemap.test.mjs tests/public-snapshots.test.mjs tests/deployment-config.test.mjs tests/comments.test.mjs tests/cms-page-content.test.mjs
node --test tests/public-snapshot-worker.test.mjs
```
