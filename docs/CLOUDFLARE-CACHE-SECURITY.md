# Cloudflare 缓存与安全配置

本文适用于本项目的 Astro Worker、EmDash、D1/R2 和 Session KV 架构，整理于 2026-12-15。下列控制台规则是待实施方案，不代表已经部署或验证；套餐支持的规则数量、限流周期和界面名称以实际控制台为准。无需为了本方案启用 Access 或固定 IP 白名单。

## 1. 缓存范围与现状

目标是在保护后台、登录态和私有数据的前提下提高公共内容缓存命中率，而非缓存全部请求。

- 当前 Cloudflare 构建产物的 `dist/client/_headers` 对 `/_astro/*` 设置了 `Cache-Control: public, max-age=31536000, immutable`。
- `src/layouts/BaseLayout.astro` 每次业务页渲染会解析 HTML、计算内容绑定并读取 CMS。它仅在 `Astro.cache.enabled` 为真时设置 `cacheHint`，不能据此认定已启用整页缓存。
- Cache Rules 不等同于 Worker 生成响应的整页缓存实现；也不能自动代替 Worker 代码里的缓存读写和失效逻辑。静态资源、Worker 的子请求与 Worker 最终响应需要分别核对。
- `Worker exceeded resource limits` 需要结合失败请求的 CPU、内存和日志定位。缓存可减少重复渲染，不能解决首次渲染本身过重的问题。响应经过时间不等于 CPU 时间。

新增的 [公开 HTML 快照](PUBLIC-SNAPSHOTS.md) 在 EmDash 初始化前直接读取 Workers Static Assets；管理员、预览与功能查询继续动态渲染。快照最终响应为 `private, no-cache`，动态 HTML 为 `private, no-store`。不得通过控制台规则强制覆盖这些指令，否则可能破坏登录态分流。下文 C1/C2 仍只缓存公开静态资源，C3/C4 继续适用。

域名规范化单独使用 Redirect Rule：`www.belaroprecision.com` 以 301 跳到根域名，保留路径与查询参数。DNS 橙云占位记录、动态目标表达式、证书检查及验证命令见 [www 跳转根域名](DEPLOYMENT.md#www-跳转根域名)。该规则不是 Cache Rule，也不需要为 www 额外绑定 Worker；配置完成状态以实际控制台和验收结果为准。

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

打开域名的 **Security → Security rules → Custom rules**。下列四条规则均采用 **Block**，按 S1 到 S4 排列。它们是针对本项目路由的严格方案，不依赖固定 IP。不要在前面添加对整个后台或 API 的 Skip，否则后面的拦截可能不执行。

### S1：按路径限制 HTTP 方法

```text
(http.host in {"belaroprecision.com" "www.belaroprecision.com"} and (
  not (http.request.method in {"GET" "HEAD" "POST" "OPTIONS" "PUT" "PATCH" "DELETE"})
  or (
    not starts_with(http.request.uri.path, "/_emdash/api/")
    and not starts_with(http.request.uri.path, "/api/blog/comments/")
    and not (http.request.method in {"GET" "HEAD"})
  )
  or (
    starts_with(http.request.uri.path, "/api/blog/comments/")
    and not (http.request.method in {"GET" "HEAD" "POST"})
  )
  or (
    http.request.uri.path eq "/_emdash/api/plugins/belaro-rfq/submit"
    and http.request.method ne "POST"
  )
))
```

普通页面、静态资源、健康检查和后台页面只接受 GET/HEAD；评论接口只接受 GET/HEAD/POST；RFQ submit 只接受 POST。EmDash API 保留 GET/HEAD/POST/OPTIONS/PUT/PATCH/DELETE，由应用继续逐接口校验方法、身份与权限。TRACE、TRACK、CONNECT、WebDAV 等其他方法全站拦截。允许一种方法不代表允许匿名访问。

这里刻意不对所有 EmDash API 逐条建立方法白名单，以免遗漏 CMS、OAuth、迁移或插件路由。后续新增 Astro Actions、其他 `/api/` 路由、跨域预检或 WebDAV 等功能前，必须同步调整规则；当前页面并不需要跨域 OPTIONS。不要先全站禁止 PUT/PATCH/DELETE，再通过跳过全部安全检查修复后台。

### S2：屏蔽所有 PHP 及其他非本项目脚本入口

```text
(http.host in {"belaroprecision.com" "www.belaroprecision.com"} and (
  lower(url_decode(raw.http.request.uri.path, "r")) contains ".php"
  or lower(url_decode(raw.http.request.uri.path, "r")) contains ".phtml"
  or lower(url_decode(raw.http.request.uri.path, "r")) contains ".pht"
  or lower(url_decode(raw.http.request.uri.path, "r")) contains ".phar"
  or lower(url_decode(raw.http.request.uri.path, "r")) contains ".asp"
  or lower(url_decode(raw.http.request.uri.path, "r")) contains ".jsp"
  or lower(url_decode(raw.http.request.uri.path, "r")) contains ".cgi"
  or lower(url_decode(raw.http.request.uri.path, "r")) contains ".fcgi"
))
```

不区分请求方法、登录状态或扩展名是否位于末尾。路径中只要出现 `.php` 就拦截，包括 `.PHP`、`.php7`、`.php/extra` 和 `.php.jpg`；同时拦截本项目不使用的 ASP、JSP、CGI 等脚本入口。使用原始路径递归 URL 解码后转小写，覆盖百分号编码形式。

这是有意采用的激进路径匹配：正常文章 slug 或公开附件名若含有这些片段也会被拦截，需要改名。只检查路径，不因查询参数或正文提到 PHP 就封禁，例如 `/blog/?q=php` 不应受影响。不向本地或线上真实写入脚本做测试。

### S3：屏蔽敏感文件、隐藏路径及源码目录

```text
(http.host in {"belaroprecision.com" "www.belaroprecision.com"} and (
  (
    lower(url_decode(raw.http.request.uri.path, "r")) contains "/."
    and not starts_with(lower(url_decode(raw.http.request.uri.path, "r")), "/.well-known/")
    and lower(url_decode(raw.http.request.uri.path, "r")) ne "/_emdash/.well-known/auth"
  )
  or lower(url_decode(raw.http.request.uri.path, "r")) in {"/package.json" "/package-lock.json" "/wrangler.json" "/wrangler.jsonc" "/astro.config.mjs" "/tsconfig.json" "/compose.yaml" "/dockerfile" "/readme.md" "/agents.md"}
  or lower(url_decode(raw.http.request.uri.path, "r")) in {"/src" "/node_modules" "/data" "/migration" "/translation-work" "/seed" "/scripts" "/tests"}
  or starts_with(lower(url_decode(raw.http.request.uri.path, "r")), "/src/")
  or starts_with(lower(url_decode(raw.http.request.uri.path, "r")), "/node_modules/")
  or starts_with(lower(url_decode(raw.http.request.uri.path, "r")), "/data/")
  or starts_with(lower(url_decode(raw.http.request.uri.path, "r")), "/migration/")
  or starts_with(lower(url_decode(raw.http.request.uri.path, "r")), "/translation-work/")
  or starts_with(lower(url_decode(raw.http.request.uri.path, "r")), "/seed/")
  or starts_with(lower(url_decode(raw.http.request.uri.path, "r")), "/scripts/")
  or starts_with(lower(url_decode(raw.http.request.uri.path, "r")), "/tests/")
  or ends_with(lower(url_decode(raw.http.request.uri.path, "r")), ".db")
  or ends_with(lower(url_decode(raw.http.request.uri.path, "r")), ".sqlite")
  or ends_with(lower(url_decode(raw.http.request.uri.path, "r")), ".sqlite3")
  or ends_with(lower(url_decode(raw.http.request.uri.path, "r")), ".sql")
  or ends_with(lower(url_decode(raw.http.request.uri.path, "r")), ".emdash")
  or ends_with(lower(url_decode(raw.http.request.uri.path, "r")), ".bak")
  or ends_with(lower(url_decode(raw.http.request.uri.path, "r")), ".map")
))
```

普通路径中的隐藏文件及目录全部封禁，覆盖 `.env`、`.git`、`.dev.vars` 等探测；根目录源码配置、数据库、迁移包、备份和 source map 也不应公开。

保留根目录 `/.well-known/` 协议路径及 EmDash 已核实的 `/_emdash/.well-known/auth`，否则会破坏 CLI 登录发现。此处仅是不匹配该隐藏路径条件，并非跳过其他 WAF、方法限制或应用鉴权。后续 EmDash 升级新增发现端点时，需同步检查。根目录 `.well-known` 路径仍必须由应用仅提供明确的公开协议文件，不得作为任意文件下载入口。

### S4：屏蔽旧后台和非本项目管理入口

```text
(http.host in {"belaroprecision.com" "www.belaroprecision.com"} and (
  lower(url_decode(raw.http.request.uri.path, "r")) in {"/wp-admin" "/wp-json" "/phpmyadmin" "/pma" "/adminer" "/cgi-bin" "/server-status" "/server-info"}
  or starts_with(lower(url_decode(raw.http.request.uri.path, "r")), "/wp-admin/")
  or starts_with(lower(url_decode(raw.http.request.uri.path, "r")), "/wp-json/")
  or starts_with(lower(url_decode(raw.http.request.uri.path, "r")), "/phpmyadmin/")
  or starts_with(lower(url_decode(raw.http.request.uri.path, "r")), "/pma/")
  or starts_with(lower(url_decode(raw.http.request.uri.path, "r")), "/adminer/")
  or starts_with(lower(url_decode(raw.http.request.uri.path, "r")), "/cgi-bin/")
))
```

本项目后台为 `/_emdash/admin`。保留 `/wp-content/` 的历史静态媒体，但其中 PHP 路径仍由 S2 拦截。不要依赖 User-Agent 白名单，不阻断全部 `.json` 或含查询参数的请求，不将未知路由全部替换为 WAF Block；普通不存在页面继续返回 404，避免破坏 SEO、资源加载及未来新增页面。

### 表达式与路径规范化

在控制台逐条校验表达式，检查已有 URL Rewrite 和 Normalize incoming URLs 设置。路径规则不是应用权限校验的替代品，也不是覆盖所有编码及路径变体的完整证明。本文使用官方支持的 `lower()`、`url_decode(..., "r")` 与原始路径字段，未使用依赖正则套餐的 `matches` 运算符。

官方依据：[Rules language 函数](https://developers.cloudflare.com/ruleset-engine/rules-language/functions/)、[原始路径字段](https://developers.cloudflare.com/ruleset-engine/rules-language/fields/reference/raw.http.request.uri.path/)、[URL normalization](https://developers.cloudflare.com/rules/normalization/settings/)。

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
- 逐条核对安全规则的预期：PHP 大小写及编码路径、`/.env`、`/src/`、公开页面的 POST 应被 Block；首页 GET、静态资源 GET、EmDash 发现 GET、后台 API 的合法 PATCH/PUT 和评论 POST 不应因方法规则被拦截。后者仍应执行应用鉴权，不能用未授权写入验证功能。
- 核对历史 `/wp-content/` 静态图仍可读取，`/blog/?q=php` 不因 PHP 路径规则被误封；附件名或 slug 包含 `.php` 等片段时按激进规则预期拒绝。
- 在受控测试下验证 RFQ、评论限流及正常提交；真实 RFQ 可能保存询盘并发邮件，不作为无副作用的探测请求。
- 未授权请求必须无法读取私有附件；用户 A 的会话和响应不得命中用户 B 的公共缓存。
- 误拦截时从 Security Events 定位具体规则，停用本次新增的问题规则；缓存异常时先关闭新增缓存入口，再按所选实现清理缓存。

本次文档整理不修改线上设置、应用代码、密钥或环境变量，也不代表 Worker 资源超限已经修复。
