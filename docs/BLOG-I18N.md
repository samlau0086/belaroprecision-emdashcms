# Blog 多语言维护

## 当前实现

Blog 使用 EmDash 原生 `posts` 集合、Portable Text 正文、本地媒体及翻译组。CMS locale 为 `en`、`zh-cn`；前端界面沿用 `en-us` 与 `zh-cn`，HTML 使用 `en-US`、`zh-CN`。

英文入口是 `/blog/`、`/post/<slug>/`、`/category/<slug>/`；中文入口增加 `/zh-cn/`。内容由 SSR 查询，发布内容无需重新构建前端。代码、公开构建变量和模板变化仍需重新部署。

文章切换通过 `getTranslations()` 查询已发布的原生翻译关联，不猜测相同 slug，也不以英文正文替代缺失中文。列表分别读取两种语言，分类只展示当前语言的实际文章。

## 维护方式

1. 在 EmDash 后台新增或编辑文章，选择准确语言，维护标题、摘要、正文、封面、分类和 slug。
2. 使用原生翻译关联连接不同语言的文章。审核后发布，确认列表、详情与语言切换。
3. 图片从 EmDash 媒体库选择；文章正文使用原生编辑器维护，前台编辑模式保留编辑标记。
4. 原发布日期使用已迁入的 `source_published_at`，避免导入日期替代原始日期。

迁入分类继续读取 EmDash 中的 `wp_category` taxonomy，这只是持久化标识，不需要旧后台。不要仅因名称带有迁移来源前缀就删除或改名。

## 验证

```bash
node --test tests/blog-utils.test.mjs tests/blog-checklist.test.mjs tests/blog-toc.test.mjs
npm run build
```

针对运行服务还需验证英中列表、文章详情、分类、Canonical、hreflang、缺译提示、媒体加载和桌面/手机编辑入口。评论另见 [评论维护](BLOG-COMMENTS.md)；导入结果和备份见 [内容迁移记录](CONTENT-MIGRATION.md)。
