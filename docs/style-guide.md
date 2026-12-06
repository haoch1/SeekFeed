# SeekFeed 界面规范（v2 · Stripe Dashboard Sail UI）

## 设计语言与品牌系统

SeekFeed v2 前端完全参照 **Stripe Dashboard（Sail UI）** 视觉标准从零实现，采用零框架原生 ES6 + 自定义设计令牌 CSS 构建：

| 类别 | 浅色模式 (Stripe Sail Light) | 深色模式 (Stripe Developer Dark) |
| --- | --- | --- |
| 品牌强调色 | Blurple `#635BFF`（悬停 `#544CE6`） | Luminous Blurple `#7A73FF` |
| 主画布与侧栏 | 主区 `#FFFFFF` · 侧栏 `#F7F9FC` | 主区 `#0B111E` · 侧栏 `#0F172A` |
| 卡片与边框 | 卡片 `#FFFFFF` · 边框 `#E3E8EE` | 卡片 `#111B2E` · 边框 `#1E2D45` |
| 文字层级 | Deep Navy `#0A2540` / Slate `#425466` / `#697386` | `#F1F5F9` / `#94A3B8` / `#64748B` |
| 语义胶囊徽章 | 柔和浅底 + 高对比深色前景文字（成功绿/待推靛蓝/告警琥珀/危险玫红） | 低饱和度通透半透明底 + 亮色前景字 |
| 严格字号台阶 | 5 档：`12px` / `13.5px` / `14.5px` / `18px` / `24px` | 统一启用 `font-variant-numeric: tabular-nums` |

## 图标与多媒体资产

- 浏览器站点图标与 PWA 图标全部统一为对角 **Stripe Blurple** 渐变圆角矩形底座 + 几何白色 `S` 字形（`public/favicon.svg`、`public/icons/seekfeed.svg` 与全套 `16px`–`512px` PNG / `favicon.ico`）。
- 界面正文与导航完全禁用 emoji 装饰，统一采用简洁的 `1.75px` 线性 SVG 图标。

## 交互与控件细节

- **自定义圆角悬浮下拉框（`createStripeSelect`）**：全站彻底替代系统原生方角 `<select>`，提供 `8px` 触发器圆角、`10px` 悬浮面板、Stripe 多层阴影、选中对勾标识、防右侧溢出对齐以及 `ArrowUp`/`ArrowDown`/`Enter`/`Escape` 键盘导航。
- **刷新动效与弹窗系统**：采集/列表刷新按钮支持悬停微旋与最短 `450ms` 旋转动画反馈；所有模态弹窗与删除确认框均采用 Stripe 居中对话框并支持 `Escape` 退出。
- **自适应主题与无闪烁加载**：首屏同步脚本在绘制前读取 `seekfeed-theme`（`light` / `system` / `dark`），自动设定 `data-theme` 与 `color-scheme` 并支持跨标签页 `storage` 同步。
- **移动端适配**：`< 1024px` 切换抽屉式侧边栏，`< 640px` 自动精简顶栏面包屑避免挤压状态灯；图表 SVG 自适应等比缩放（`width: 100%; height: auto`）。
