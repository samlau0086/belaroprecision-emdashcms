# 面向 Agent 的内容工具

## 当前边界

当前生产应用是 Astro + EmDash Node SSR，页面内容在请求时读取。旧 Nginx 静态内容协商和 Pages Worker 发布流程已停用，不能把旧静态 HTML 或 Markdown 产物当作当前内容快照。

`scripts/agent-markdown.mjs` 保留 HTML 正文转换工具，供内容提取和单元测试复用。转换保留标题、段落、列表、强调、图片、绝对链接和清单状态，排除导航、脚本、隐藏元素及表单控件。询价表单转换为网页链接，不通过 Markdown 提交。

Astro 中保留的静态构建辅助钩子仅适用于确实预渲染的页面，不证明动态 SSR 路由已经提供 Markdown 内容协商。当前部署流水线只验证 SSR 健康和页面，不再运行旧 Nginx 集成测试。

## 测试

```bash
node --test tests/agent-markdown.test.mjs tests/blog-checklist.test.mjs
```

这些测试验证转换工具，不代表运行服务具有 HTML/Markdown 协商能力。生产抓取规则和 sitemap 应以运行服务实际返回为准。
