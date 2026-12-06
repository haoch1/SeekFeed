# SeekFeed 仓库开发规范

## 架构概览（v2）

- **依赖极简原则**：生产依赖仅限 `hono` 与 `zod`。密码哈希统一使用 `Bun.password`，Telegram Bot API 与 RSS 请求统一使用原生 `fetch`，不得再引入体量庞大的纯 JS 加密或 Bot SDK 依赖。
- **核心模块 (`src/core/`)**：
  - `db.ts`：`SeekFeedDB` 数据访问层、版本号 O(1) 内存缓存、会话写入节流与旧库兼容逻辑。
  - `auth.ts`：管理员初始化、登录限流、`seekfeed_session` Cookie / Bearer 鉴权、头像 data URL 白名单校验与 Webhook HMAC-SHA256 验签。
  - `rss.ts` / `matcher.ts` / `scheduler.ts`：条件 `304` RSS 拉取解析、预编译规则匹配器、多订阅轮询公平推送队列与非重叠退避调度器。
  - `analytics.ts`：单遍游标聚合分析（趋势、版块占比、7×24 热力图、关键词时段诊断）并强制隔离访客隐私字段。
  - `telegram.ts`：推送去重（含 `{ force }` 手动重推）、Webhook / 长轮询切换与 `/start` 等交互命令路由。
- **路由层 (`src/routes/`)**：`auth.ts`、`api.ts`、`telegram.ts`、`pages.tsx`。
- **静态前端 (`public/`)**：`app.css`、`charts.js`、`app.js`、`sw.js`、`manifest.json`、`favicon.svg` 及 `icons/*`（Stripe Dashboard Sail UI 风格）。

## 数据与兼容硬性约束

1. **严禁破坏既有数据库兼容**：不得删除或改写 `src/database/migrations/001`–`020` 的既有 SQL，所有新表结构或索引变更必须以递增编号的幂等迁移文件追加（v2 性能索引位于 `021_performance_indexes.sql`）。
2. **访客隐私隔离不可退化**：未登录状态下，`/api/posts`、`/api/stats`、`/api/stats/analytics` 不得泄露 `push_status`、`sub_id`、`push_date`、`match_dismissed`、`bot_token`、`chat_id` 或订阅规则明细，私有筛选参数必须返回 `401`。

## 必跑验证清单

任何代码改动合并前，以下四项命令均须在仓库根目录通过且退出码为 `0`：

```bash
bun install --frozen-lockfile
bun test
bun run build
bun run scripts/verify-bundle.ts
```

## Git 与分支规范

- 本仓库默认分支为 `main`，提交信息遵循 **Conventional Commits** 并以**中文描述为主**（例如 `feat: 新增关键词时段诊断图表`、`refactor: 精简后端核心与 SQLite 索引`）。
- 禁止修改 `.github/workflows/docker-build.yml` 与历史归档分支 `codex/archive-hot-ranking`。
