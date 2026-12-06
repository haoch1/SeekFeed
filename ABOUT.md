# 关于 SeekFeed

**SeekFeed** 是一款面向 NodeSeek 社区的轻量级自托管监控与分析平台，集成了 RSS 实时采集、关键词组合订阅、Telegram 即时通知以及多维社区统计分析。

## 项目定位

- **单管理员自托管**：面向个人或小团队的私有部署场景。访客可浏览公开帖子与聚合统计；订阅规则、命中记录、推送状态、系统配置与设备会话仅对管理员开放。
- **独立开源项目**：SeekFeed 为社区独立工具，与 NodeSeek 官方无隶属关系。所有帖子数据来自配置的 RSS 源，统计结果基于本地已收录记录。

## 技术架构

| 层级 | 实现方式 |
| --- | --- |
| **服务端** | Bun + Hono + TypeScript + 服务端 JSX，原生 `Bun.password` 密码哈希、120 秒会话活跃度写入节流、响应压缩、安全头与可信代理校验 |
| **数据存储** | SQLite（`bun:sqlite` WAL 模式、`NORMAL` 同步、`256 MiB` 内存映射、`-64000` 页缓存、`021_performance_indexes.sql` 覆盖/表达式索引与有界查询缓存），单文件持久化 |
| **前端界面** | 原生 JavaScript、语义化 CSS 变量与原生 SVG 图表，无客户端框架依赖；遵循 Apple 极简风 HIG 材质层级，内置毛玻璃圆角下拉菜单与刷新微动效，支持明暗主题与 PWA |
| **采集与匹配** | 原生 HTTP 非重叠调度器、定时 `ETag` / `Last-Modified`（HTTP `304` 零解析跳过）、失败指数退避、预编译规则缓存匹配、单遍流式统计与持久化推送队列 |
| **容器镜像** | Bun slim 单容器、多架构（`amd64` / `arm64`）原生构建，运行镜像仅含压缩产物、静态资源与迁移 SQL |

## 设计理念

- **界面配色与极简美学**：采用 Apple 极简风 HIG 表面层级（浅色 `#f5f5f7` / `#ffffff`，深色 `#161618` / `#1c1c1e`）搭配**靛蓝紫（浅色 `#635bff` / 深色 `#7a73ff`）**作为品牌与主要交互主题色，图表与语义状态融合 Apple HIG 调色板，兼顾清晰层次与高对比度。参考 [Apple 色彩指南](https://developer.apple.com/design/human-interface-guidelines/color) 与 [界面规范](docs/style-guide.md)。
- **低开销运行**：无需常驻浏览器或外部消息队列，在 256 MiB 内存与 0.5 CPU 限制下即可稳定运行。
- **数据可追溯**：支持 RSS 采集质量记录与内容更新同步，内容更新不影响已推送或已忽略的命中状态。

## 相关链接

- [快速开始与完整文档](README.md)
- [统计口径说明](docs/analytics.md)
- [采集与数据质量](docs/collection-insights.md)
- [开发指南](CONTRIBUTING.md)
- [MIT 许可证](LICENSE)
