# Blog 评论与层级回复

## 使用方式

文章页支持回复任意一条已审核评论，包括回复的回复。点击“回复”后表单显示回复对象，“取消回复”恢复顶层评论。正文按纯文本输出，保留换行，HTML 不会执行。

评论继续由 EmDash 原生后台管理，遵守内容类型的评论开关、关闭天数、审核策略、反垃圾 hook、蜜罐和原生提交限流。未审核父评论和其他文章的评论不能作为回复对象。待审核评论只提示提交成功，不出现在公开列表。

列表按评论 ULID 顺序分页，每次最多 100 条，点击“加载更多评论”继续加载，并按真实父子关系排列。未公开或已删除的父评论不暴露，其已审核子回复作为根节点显示。桌面缩进最多 110px，手机最多 36px，层级数据不受视觉缩进上限影响。无 JavaScript 时输出前 100 条评论及票数，交互需要 JavaScript。

## 投票与接口

每条公开评论支持赞同、反对、取消和方向切换。同一浏览器对同一评论只能保留一个方向，刷新后恢复选择。匿名身份使用有效期一年的 `belaro-comment-voter` HttpOnly、SameSite=Lax Cookie；HTTPS 下带 Secure。数据库只保存身份 SHA256。

这是按浏览器识别，并非实名唯一用户。清除 Cookie 或更换浏览器可生成新身份。每个身份每 10 分钟最多 60 次投票请求，取消和重复请求也计数。

- `GET /api/blog/comments/:contentId`：公开文章的已审核评论、票数和当前浏览器方向，支持 `after` 游标与 `commentId` 单条读取。
- `POST /api/blog/comments/:contentId`：JSON `{ "commentId": "...", "direction": "up|down|clear" }`，校验同源 Origin、`X-EmDash-Request: 1`、JSON 类型，实际请求体上限 1024 字节。
- 评论提交继续使用 `POST /_emdash/api/comments/posts/:contentId`。

投票在事务中写入原生 `_emdash_comment_reactions` 表，方向为 `up` / `down`。旧 `like` 数据保留，不纳入双向票数。没有新增数据库表或 Migration。限流复用 `_emdash_rate_limits`，只清理本功能超过一天的旧桶。

接口响应设置 `private, no-store`，不得由 CDN 按 URL 共享缓存。

## EmDash 兼容补丁

EmDash 1.7.1 原生提交会把深层回复归到上级。本项目锁定 `emdash: 1.7.1`，通过 `postinstall`、`predev`、`prebuild` 运行 `scripts/patch-emdash-comments.mjs`，同时修正包源码和运行产物，保留直接父 ID 并拒绝未审核父级。其余原生校验、审核、缓存失效、hook 和通知流程保持使用原生实现。

脚本校验版本、原始代码位置和重复执行标记。升级不兼容会报错停止，必须重新审核补丁和回归测试。Docker 在安装依赖前复制脚本。即使安装时使用 `--ignore-scripts`，启动和构建仍会补齐；不要跳过准备步骤直接运行未构建依赖。

## 可选 CAPTCHA

表单复用 `PUBLIC_TURNSTILE_SITE_KEY`，服务端配套设置 `EMDASH_TURNSTILE_SECRET_KEY`。这与 RFQ 的 `BELARO_TURNSTILE_SECRET_KEY` 独立。Secret 只设置在服务器，公开 Site Key 变化后重新构建。开启 Secret 后缺失或无效 token 的评论会被原生接口拒绝。

## 验证

```powershell
node --test tests/comments.test.mjs
npm run build
$env:COMMENTS_BROWSER_TEST='1'
node --test tests/comments-browser.test.mjs
Remove-Item Env:COMMENTS_BROWSER_TEST
```

浏览器测试从本机 SQLite 建立一致性副本，使用随机本机端口启动生产构建，仅在副本修改审核配置和写入测试评论。验证多层提交、审核隐藏、跨文章父级拒绝、投票恢复、浏览器表单、中英文以及桌面和手机布局，主库只读。截图与副本保留在已忽略的 `data/comments-test-*/`，结束时停止临时服务。
