# Cloudflare 缓存与安全配置

本文适用于本项目的 Astro Worker、EmDash、D1/R2 和 Session KV 架构，整理于 2026-12-15。下列控制台规则是待实施方案，不代表已经部署或验证；套餐支持的规则数量、限流周期和界面名称以实际控制台为准。无需为了本方案启用 Access 或固定 IP 白名单。

## 1. 缓存范围与现状

目标是在保护后台、登录态和私有数据的前提下提高公共内容缓存命中率，而非缓存全部请求。

- 当前 Cloudflare 构建产物的 `dist/client/_headers` 对 `/_astro/*` 设置了 `Cache-Control: public, max-age=31536000, immutable`。
- `src/layouts/BaseLayout.astro` 每次业务页渲染会解析 HTML、计算内容绑定并读取 CMS。它仅在 `Astro.cache.enabled` 为真时设置 `cacheHint`，不能据此认定已启用整页缓存。
- Cache Rules 不等同于 Worker 生成响应的整页缓存实现；也不能自动代替 Worker 代码里的缓存读写和失效逻辑。静态资源、Worker 的子请求与 Worker 最终响应需要分别核对。
- `Worker exceeded resource limits` 需要结合失败请求的 CPU、内存和日志定位。缓存可减少重复渲染，不能解决首次渲染本身过重的问题。响应经过时间不等于 CPU 时间。

## 2. Cache Rules

打开域名的 **Caching → Cache Rules**，选择创建规则并使用表达式编辑器。按 C1 到 C4 排列，保护性 Bypass 放在最后；保存前检查与已有规则的冲突。以下表达式限定两个业务域名。

### C1：Astro 静态资源

```text
(http.host in {"belaroprecision.com" "www.belaroprecision.com"} and starts_with(http.request.uri.path, "/_astro/") and http.request.method in {"GET" "HEAD"})
```

设置 **Eligible for cache**，Edge TTL 和 Browser TTL 遵循源站 Cache-Control，不强行覆盖响应的私有缓存指令。带内容哈希的构建资源沿用一年 immutable 策略。

### C2：公开固定图标

```text
(http.host in {"belaroprecision.com" "www.belaroprecision.com"} and http.request.uri.path in {"/belaroprecision-favicon.ico" "/belaroprecision-logo-favicon.webp" "/belaroprecision-apple-touch-icon.png"} and http.request.method in {"GET" "HEAD"})
```

设置 **Eligible for cache**；仅对成功的公开资源响应考虑 Edge TTL 1 天、Browser TTL 1 小时。不要为错误响应配置长期缓存。文件名固定，更换图标后需要清理对应 URL 的缓存。

### C3：后台、API 与健康检查绕过

```text
(http.host in {"belaroprecision.com" "www.belaroprecision.com"} and (http.request.uri.path eq "/_emdash" or starts_with(http.request.uri.path, "/_emdash/") or http.request.uri.path eq "/api" or starts_with(http.request.uri.path, "/api/") or http.request.uri.path eq "/healthz" or http.request.uri.path eq "/healthz/"))
```

设置 **Bypass cache**。该规则暂时覆盖整个 EmDash API，包括媒体端点。后续只有核实公开文件端点、不可变 URL 和响应权限后，才单独设计公开媒体缓存；上传、管理接口和 RFQ 私有附件必须继续绕过。

### C4：非读取与 Authorization 请求绕过

```text
(http.host in {"belaroprecision.com" "www.belaroprecision.com"} and (not (http.request.method in {"GET" "HEAD"}) or any(http.request.headers["authorization"][*] ne "")))
```

设置 **Bypass cache**。这条规则不会识别所有基于 Cookie 的登录态，不能将其视为登录请求的完整保护。未来启用 HTML 缓存前，必须另行核实并绕过 EmDash 会话、预览及编辑请求。

不要启用全站 Cache Everything、忽略全部查询参数或按文件扩展名缓存所有响应。Cache Rules 的 Bypass 也不能代替 Worker 自行调用 Cache API 时的安全检查。

## 3. Security Rules

打开域名的 **Security → Security rules → Custom rules**。下列两条规则均采用 **Block**。

### S1：禁止网站不使用的方法

```text
(http.host in {"belaroprecision.com" "www.belaroprecision.com"} and http.request.method in {"TRACE" "TRACK" "CONNECT"})
```

保留 GET、HEAD、POST、OPTIONS、PUT、PATCH 和 DELETE，避免影响后台、上传及接口。

### S2：拦截常见敏感文件及旧后台扫描

```text
(http.host in {"belaroprecision.com" "www.belaroprecision.com"} and (lower(http.request.uri.path) eq "/.git" or starts_with(lower(http.request.uri.path), "/.git/") or starts_with(lower(http.request.uri.path), "/.env") or lower(http.request.uri.path) eq "/wp-admin" or starts_with(lower(http.request.uri.path), "/wp-admin/") or lower(http.request.uri.path) in {"/wp-login.php" "/xmlrpc.php" "/wp-config.php"}))
```

本项目后台为 `/_emdash/admin`。保留 `/wp-content/`：历史媒体可能仍引用该路径。不要阻断所有 `.json`、所有含查询参数的请求或全部非 GET 请求，也不要按 User-Agent 名称将 CLI 一概拦截。

## 4. 限流与基础安全设置

限流采用独立 Rate Limiting Rules，不混入 Cache Rules。以下阈值是起始建议，未进行真实流量调优；周期、规则数量及封禁时长需匹配套餐支持值。

| 接口 | 匹配条件 | 初始建议 |
| --- | --- | --- |
| RFQ 提交 | 两个业务域名，POST，路径等于 `/_emdash/api/plugins/belaro-rfq/submit` | 每 IP 每分钟 10 次，超限短时 Block |
| 评论写入 | 两个业务域名，POST，路径以 `/api/blog/comments/` 开头 | 每 IP 每分钟 30 次，超限短时 Block |

如果面板不支持 60 秒周期，按实际周期重新评估阈值与正常突发量，不直接照抄数值。公司共享出口可能对应多个正常用户，观察误拦截后调整；网关限流不能代替应用参数校验、身份验证和反垃圾处理。

- 不对 CLI、API、上传、RFQ 和评论写入直接使用 Managed Challenge，避免返回 HTML 挑战页。
- 托管 WAF 规则按套餐可用范围配置并观察 Security Events。误拦截时仅对具体规则及接口做必要例外，不整体跳过 `/_emdash/` 的安全检查。
- 两个域名均应通过 HTTPS 验收。纯 Worker Custom Domain 不存在传统源站 TLS 连接；若另接传统源站，使用 Full (strict)。配置 HTTPS 跳转前检查已有重定向，避免循环。
- HSTS 在两个域名及相关子域的 HTTPS 情况确认后再启用，不直接启用 includeSubDomains 或 preload。
- Turnstile 必须由服务端验证；WAF 不替代 RFQ 的完整 multipart 请求体 8 MiB 限制及附件权限。

## 5. Worker 页面缓存后续实现

以下尚需代码实现和测试，不属于已完成能力：

1. 仅缓存匿名公开页面的成功 GET 响应，初始 Edge TTL 可设为 5 分钟；HEAD 的处理需单独验证。
2. 绕过后台、API、健康检查、Authorization、会话 Cookie、预览和编辑请求，以及带 `Set-Cookie`、`private` 或 `no-store` 的响应；未确认 Cookie 含义前保守绕过带 Cookie 的页面请求。
3. 缓存键区分域名、语言路径及影响内容的查询参数。对未知参数保留区分或绕过，不能无条件丢弃；跟踪参数规范化须单独验证。
4. CMS 发布时失效受影响页面，包括公共导航、页脚、RFQ 配置及相关语言页面。确认所选缓存实现的失效范围，不假设本地删除会清除所有节点。
5. 浏览器 HTML 缓存保持短期或重新验证，避免 CMS 发布后用户长期看到旧内容。
6. 减少每次请求重复进行的 HTML 解析和内容签名计算，核实首次渲染资源消耗。

## 6. 验收与回退

配置前记录现有规则，逐条启用，逐条验证。表达式需要在实际控制台通过校验，文档中的方案不能视为线上验收结果。

- 重复匿名访问静态资源，核对 Cache-Control 和可用的缓存诊断；`CF-Cache-Status` 缺失不能单独证明 Worker 内部未缓存。
- 公开页面缓存应由所选实现提供命中标记或日志。比较命中与未命中的 Worker CPU、D1 查询及失败率，不只看全站命中率。
- 验证两个域名、中英文页面和影响内容的查询参数没有互相混用响应。
- 验证后台登录、CLI、可视化编辑、预览及发布后内容更新。
- 在受控测试下验证 RFQ、评论限流及正常提交；真实 RFQ 可能保存询盘并发邮件，不作为无副作用的探测请求。
- 未授权请求必须无法读取私有附件；用户 A 的会话和响应不得命中用户 B 的公共缓存。
- 误拦截时从 Security Events 定位具体规则，停用本次新增的问题规则；缓存异常时先关闭新增缓存入口，再按所选实现清理缓存。

本次文档整理不修改线上设置、应用代码、密钥或环境变量，也不代表 Worker 资源超限已经修复。
