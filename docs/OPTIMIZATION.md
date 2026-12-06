# SeekFeed 优化记录

本文记录功能调研、主要设计决策、可靠性改进与前后端性能优化。对照范围为公开项目说明与本仓库实现，不构成第三方性能测试。文档索引见 [README](../README.md)。

## 功能与架构对照

| 对照项目 | 调研范围 | SeekFeed 决策 |
| --- | --- | --- |
| nodeseek-keywords | 暂停、发送上限、重试与 RSS 异常处理 | 规则独立开关、持久化待发送状态、每轮上限和异常退避 |
| nodeseek-rss-telegram-bot | 组合关键词、排除规则及多用户目标 | 组合与排除过滤；维持单管理员架构 |
| NodeSeekRSSMonitor | 分类监控、Workers／D1、备用来源与摘要 | 保留 Bun／SQLite 单应用部署；备用源和摘要不列为现有功能 |
| ReUI | 导航、表单、卡片、按钮、开关与分页 | 使用统一设计变量，以服务端 JSX 和原生脚本实现 |
| Discourse、Plausible、Umami | 社区报告、筛选联动及紧凑指标 | 分离总览与关键词分析，提供分类、作者、趋势与时间分布 |

## 监控与投递

| 执行环节 | 当前机制 |
| --- | --- |
| 并发控制 | 手动与定时 RSS 任务共享执行中的 Promise，单实例不重叠 |
| 调度 | 每轮结束后安排下一轮；状态读取实际运行实例 |
| 失败重试 | 待发送状态持久化，成功后才记录已推送；失败批次轮转 |
| 发送上限 | 每轮限制通知数量，超出部分保留于队列 |
| RSS 异常 | 验证响应内容，拒绝将验证页视为空 RSS；仍尝试处理已有队列 |
| 来源退避 | 连续错误按倍数延长间隔，恢复后返回配置频率 |
| 数据写入 | 批量事务及帖子 ID 去重，失败回滚 |
| 规则匹配 | 预编译订阅规则缓存（关键词/正则/作者/分类/排除词），批次内单次编译，暂停规则以 `Set` 快速跳过 |
| 统计一致性 | 更新时按大小写不敏感模式精确失效相关缓存，成功通知仅统计实际投递状态 |
| 存储连接 | 复用单 SQLite 连接，启用 WAL、高性能 PRAGMA、`021_performance_indexes.sql` 索引及有界查询缓存 |

## 核心后端性能优化

在保持 `705f5d9` 单容器轻量架构与既有数据库 100% 兼容的前提下，核心热路径实施了以下系统级优化：

1. **SQLite PRAGMA 调优与 `021_performance_indexes.sql` 索引**：`src/config/database.ts` 启用 `journal_mode = WAL`、`synchronous = NORMAL`、`temp_store = MEMORY`、`mmap_size = 268435456`（256 MiB）、`cache_size = -64000`（64 MiB 页缓存）、`busy_timeout = 5000` 与 `foreign_keys = ON`。迁移 `021_performance_indexes.sql` 新增 `idx_posts_post_id`、`idx_posts_pub_jd`、`idx_posts_matched_pub_jd`、`idx_posts_status_push_date`、`idx_posts_category_pub` 与 `idx_collection_runs_started_at` 并执行 `ANALYZE`。分页列表、未推送扫描、状态汇总（`getPostStatusCounts()`）与综合统计全面走 `julianday(pub_date)` / `julianday(push_date)` 覆盖与表达式索引；采集洞察同步（`CollectionInsights.sync`）预提升 prepared statements。
2. **120 秒会话活跃度写入节流**：`SessionService` 按数据库实例维护有界内存映射（`WeakMap<DatabaseService, Map<string, number>>`），将 `last_accessed_at` 更新节流至 120 秒周期以大幅降低读请求引发的 SQLite 写入；同时每次校验仍执行实时 `julianday(expires_at) > julianday('now')` 检查（兼容 ISO-T 与空格时间格式），并在退出、撤销、过期清理及 `PUT /auth/account` 账号变更时通过 `SessionService.clearTouchCache` 即时失效缓存；`getSessionStats()` 合并为单条聚合 SQL。
3. **原生 `Bun.password` 密码哈希**：认证模块的密码加密与校验改用 Bun 原生 C++ 实现 `Bun.password.hash(..., { algorithm: 'bcrypt', cost: 10 })` 与 `Bun.password.verify`，完整兼容生产库既有 `$2a$` / `$2b$` bcrypt 哈希并对异常哈希安全返回 `false`。
4. **定时 RSS 条件请求（HTTP `304` 零解析）**：`RSSService` 维护有界 per-URL `ETag` / `Last-Modified` 缓存，定时轮询自动附带 `If-None-Match` / `If-Modified-Since`；源站返回 `304 Not Modified` 时零字节跳过正文读取与 XML 解析并记录 `httpStatus: 304` 采集诊断。手动强制刷新（`manualUpdate()` / `manualRSSTask()`）跳过条件请求头以确保强制拉取最新数据。
5. **预编译订阅匹配缓存**：`MatcherService` 按规则签名缓存 `CompiledRuleBody`（小写关键词、预编译 `RegExp`、小写作者、分类 `Set`、排除词），每批次处理未推送帖子前仅编译一次活跃规则并以 `Set<number>` 过滤暂停订阅；匹配统计复用 `getPostStatusCounts()` 覆盖索引。
6. **单遍流式统计聚合**：`AnalyticsService.getAnalytics` 将原先 8 次重复查询合并为基于 `julianday(pub_date)` 索引的单遍 `.iterate()` 流式扫描（配合 `Int32Array(168)` 活跃网格、单次 `keywords_sub` 查询与空队列短路），2 万条帖子全量统计耗时由 ~73ms 降至 ~22ms；`KeywordAnalyticsService` 收紧双边界 `julianday(pub_date)` 范围、移除冗余 `ORDER BY` 及 `title` 模式下的 `memo` 读取，并通过单遍流式统计消除中间过滤/映射数组。

## 热榜归档

主分支已移除热榜及浏览器依赖，并通过迁移清除热榜数据。代码与原始设计保存在 `codex/archive-hot-ranking`，恢复说明见 [热榜归档](hot-ranking.md)。当前只运行轻量 RSS、通知和统计。

## 权限与账号

公开接口只返回论坛公开字段及允许公开的聚合值。订阅、命中、通知状态、配置和设备管理在服务端要求有效 Session。认证与 API 不使用共享缓存，Service Worker 仅缓存静态资源。

账号展示缓存与会话绑定；设备管理标识不能作为登录凭据。支持单设备退出、全部退出与独立头像更新。密码采用哈希保存，不能通过接口还原。

## 界面与分析

工作台延续 `705f5d9` 原生 Hono JSX + 原生 JS/CSS/SVG 架构，采用 Apple 极简风 HIG 表面层级（浅色 `#f5f5f7` / `#ffffff`，深色 `#161618` / `#1c1c1e`）与靛蓝紫（`#635bff` / `#7a73ff`）主题色，统一毛玻璃圆角下拉菜单、刷新按钮旋转反馈（`.is-spinning`）、图标与主题切换。Service Worker 静态缓存更新至 `seekfeed-static-v5`，仅缓存静态资源，认证与 API 严格 `no-store`。手机布局使用紧凑对齐工具栏、可收起毛玻璃侧栏和卡片内部滚动。刷新保留已加载列表及阅读位置，页面切换避免文字位移残影。

最新帖子页的首屏由服务端渲染 10 条公开帖子和收录总数。浏览器复用这批内容，登录后再读取推送状态和订阅标记。统计及 RSS 诊断脚本按访问页面加载。

发帖时间统计与关键词分析全部采用基于 `021_performance_indexes.sql` 表达式索引的单遍 `.iterate()` 流式扫描，兼容历史记录中的日期格式。标题词分析复用有上限的分词缓存，容错搜索复用计算缓冲区。

统计包含趋势、分类、作者贡献、活跃时段、标题词和 CSV。关键词最多三个词独立对比，共用时间坐标，并提供交集及所选词明细。推荐词只填入输入框，由用户提交分析。交互及指标定义见 [界面规范](style-guide.md) 和 [统计分析](analytics.md)。

## 验证与已知限制

仓库使用 Bun 自动化测试、生产构建；CI 定义见 [CI/CD](CI-CD.md)。界面验证应覆盖桌面、窄屏、明暗主题、键盘、触控、错误及加载状态。测试数量随版本变化，以对应提交的 CI 结果为准。

当前单篇帖子记录第一个匹配订阅，不提供完整的多对多历史。暂停期间未命中的历史内容不自动补发。通知发送成功至本地状态写入之间发生进程中断时，可能重复投递，未提供恰好一次投递保证。

多用户隔离、备用 RSS、AI 摘要、多通道通知和持久化逐条投递日志属于潜在扩展方向，不属于现有功能。
