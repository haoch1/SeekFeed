# SeekFeed

面向 NodeSeek 社区的轻量级高性能 RSS 订阅监控、关键词智能匹配与 Telegram 实时推送控制台。

## 核心特性

- **极简高性能后端**：仅保留 `hono` 与 `zod` 两个生产依赖；使用 Bun 原生 `Bun.password`（完整兼容历史 `$2a$` bcrypt 哈希）与零依赖原生 `fetch` Telegram 客户端（构建产物约 `158 KB`）。
- **SQLite 极致优化**：开启 WAL + 内存映射，保留既有 `020_index_post_publication_time.sql` 并新增 `021_performance_indexes.sql` 覆盖与表达式索引，采用版本号 O(1) 缓存与会话写节流策略；完全兼容旧版 `seekfeed.db` 中的账号、订阅规则、历史帖子与配置。
- **高效采集与公平匹配**：RSS 抓取支持 HTTP 条件请求（`ETag` / `Last-Modified` → `304 Not Modified` 零解析省流），预编译规则引擎按单规则关键词「与（AND）」+ 屏蔽词 + 作者 + 版块多选快速匹配，多规则间轮询公平推送。
- **单遍流式统计分析**：一次数据库游标扫描即可生成区间趋势折线面积图、版块甜甜圈占比、周时段 7×24 热力图、高频作者排行、订阅规则效率与关键词 24 小时时段诊断。
- **Stripe Dashboard（Sail UI）前端**：无前端框架手写单页控制台，内置 Stripe Blurple (`#635BFF`) 品牌视觉、浅色 / 跟随系统 / 深色三态主题、自定义圆角悬浮下拉菜单与自适应移动端抽屉布局。
- **完善权限隔离**：支持访客只读浏览与管理员控制面板隔离（访客响应严格剥离推送状态、订阅规则与敏感配置）；Bot 支持 Webhook（HMAC-SHA256 验签）与长轮询双模式及完整交互命令。

## 技术栈

- **运行时**：Bun (`bun:sqlite` / `Bun.serve` / `Bun.password`)
- **后端**：Hono、Zod
- **前端**：原生 HTML5 SSR 壳 + ES6 SPA（History API）+ 手写轻量 SVG 图表

## 快速开始

### 本地开发

```bash
bun install
bun run dev
```

默认监听 `http://0.0.0.0:3010`，首次打开会自动引导创建管理员账号（`/init`）。

### 生产构建与校验

```bash
bun install --frozen-lockfile
bun test
bun run build
bun run scripts/verify-bundle.ts
bun run start
```

### 数据库迁移与管理员工具

```bash
# 对已有或新数据库执行全部增量迁移（含 020/021 索引优化）
bun run db:migrate

# 仅清空管理员账号凭据与会话，保留订阅与历史帖子以重新进入 /init
bun run db:resetuser -- --clear

# 直接重设管理员用户名与密码
bun run db:resetuser -- --username admin --password your_new_password
```

## 常用环境变量

| 变量名 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3010` | HTTP 服务端口 |
| `HOST` | `0.0.0.0` | 监听主机地址 |
| `DATABASE_PATH` | `./data/seekfeed.db` | SQLite 数据库文件路径 |
| `RSS_URL` | `https://rss.nodeseek.com/` | 默认 RSS 订阅源 |
| `RSS_CHECK_ENABLED` | `true` | 是否开启后台定时 RSS 采集 |
| `RSS_TIMEOUT` | `10000` | 单次 RSS 请求超时（毫秒） |
| `LOG_LEVEL` | `info` | 日志级别（`debug` / `info` / `warn` / `error` / `silent`） |
