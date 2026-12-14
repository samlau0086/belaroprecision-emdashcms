# 历史内容与清理记录

## 已迁入内容

2026-12-14，本机 WXR 导出已导入 EmDash：7 篇已发布文章（英文 4 篇、中文 3 篇）、3 组原生翻译关联及 15 个独立媒体。导入产生的 WordPress 历史页面归档已清空回收站并移除集合。迁移时使用数据库副本试导入、正文逐段核对和媒体 SHA256 校验，已有业务内容未覆盖。

`wordpress_source`、`wp_category` 是已经写入 EmDash 的来源字段及分类标识。WordPress 历史页面归档集合已在 2026-12-14 清空回收站并永久移除；保留的来源标识仅用于追溯博客文章和分类，不会连接 WordPress，也不要求运行 PHP 或旧站点。

## 保留的本机备份

- 原始导出：`migration/wordpress-export.xml`。
- 已验证迁移包及报告：`migration/verified-wxr-20261214-final/`。
- 迁移前数据库：`data/backups/before-wxr-final/emdash.db`。
- 历史翻译工作文件：`translation-work/`。
- 停用的翻译私密配置：`migration/retired-config/.env.translation`，不再位于应用根目录。

这些目录不提交 Git，也不进入 Docker 构建上下文。备份是恢复和核对凭据，不是应用依赖。不要从旧包覆盖已有人工内容，不要在运行中的数据库上重复执行导入。

## 代码清理

旧 WordPress GraphQL、Gravity Forms、WPML/CTE 翻译脚本、PHP MU 插件、对应测试和公开配置已移除。npm 不再提供 `blog:translate`；文章及译文在 EmDash 后台维护。旧静态 Pages 发布工具与迁移前部署文档已移除，现行部署以 [SSR 部署指南](DEPLOYMENT.md) 为准。

隐私政策模板、语言数据及种子中的处理服务已更正为 EmDash。本机两个已发布政策区块中与旧原文完全一致的四个字段，已通过 EmDash CLI 的版本校验更新，其他字段保留；对应前台编辑签名已校准。一致性数据库、原字段和签名备份位于 `data/backups/cms-cleanup-1797240642018/`。生产尚未同步，见 [EmDash 维护](EMDASH-MIGRATION.md)。

## 发布边界

本机迁移和代码清理不等于生产发布。生产需要同步实际 EmDash 数据库、`data/uploads/`、私有 RFQ 附件及加密密钥，并验证恢复、管理员登录、文章语言切换、询盘及邮件投递。禁止只上传代码后以空数据库代替现有数据。
