# SeekFeed v2 架构与性能优化说明

## 后端极简重构

- **依赖最小化**：生产依赖精简至仅 `hono`（`^4.9.2`）与 `zod`（`^3.22.4`），彻底移除纯 JS 实现的 `bcryptjs` 与高体积 `grammy`，构建产物 `dist/seekfeed.js` 压缩后约 `158 KB`。
- **原生密码与推送能力**：
  - 使用 Bun 原生 C/Zig 实现的 `Bun.password.hash` / `Bun.password.verify`，兼容既有数据库中的 `$2a$` / `$2b$` bcrypt 历史哈希。
  - 使用原生 `fetch` 实现零依赖 Telegram Bot API 客户端，支持 Webhook（`X-Telegram-Bot-Api-Secret-Token` HMAC-SHA256 常量时间验签）与可随时通过 `AbortController` 秒级中断的长轮询双模式。

## SQLite 存储与检索性能

- **索引与迁移兼容**：完整保留 `001`–`020` 既有迁移，新增 `021_performance_indexes.sql`（补充 `post_id`、`julianday(pub_date) DESC, post_id DESC`、`match_dismissed + push_status` 复合表达索引与 `collection_runs(started_at DESC)` 索引并执行 `ANALYZE`）。
- **O(1) 版本号缓存**：每次写库递增值版本戳（`postsVersion` / `subsVersion` / `configVersion` / `runsVersion`），统计与配置读取通过版本比对实现 O(1) 命中与失效，无需正则全量清理缓存键。
- **会话写节流**：读取合法 Session 时在内存中记录最近触活时间，超过 2 分钟才持久化 `last_accessed_at` 与滑动过期时间，显著降低并发读请求下的 SQLite WAL 写入竞争。
- **HTTP 条件抓取与预编译匹配**：RSS 请求自动附带 `ETag` / `Last-Modified` 头，上游返回 `304 Not Modified` 时跳过 XML 解析直接记账；订阅规则按 `subsVersion` 增量预编译后一次线性匹配，多规则之间采用轮询队列公平投递。

## 单遍流式统计与首屏 SSR

- **单遍游标聚合**：`getCohortAnalytics` 通过单个 SQLite 游标迭代顺序统计区间总帖、命中数、推送数、分类分布、Top 作者、7×24 热力矩阵（UTC+8）及规则效率，消除多次扫描开销。
- **访客与 SSR 安全隔离**：`/posts` 服务端首屏预渲染公开帖子快照（严格 HTML 转义、不输出 `delivery-status` 等私有字段、响应头声明 `Cache-Control: no-store`）；未登录请求对私有筛选项一律返回 `401`。
