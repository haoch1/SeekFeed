import { FieldInput } from './Controls';
import { PostSkeleton } from './Skeleton';
import { raw } from 'hono/html';
import type { FC, PropsWithChildren } from 'hono/jsx';
import type { Post } from '../types';
import iconPaths from './icons.json';

export const Icon: FC<{ name: string }> = ({ name }) => (
    <svg data-icon={name} viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">{raw(iconPaths[name as keyof typeof iconPaths] || iconPaths.info)}</svg>
);

export const BrandMark: FC = () => (
    <svg viewBox="0 0 1024 1024" width="30" height="30" fill="none" class="brand-mark" aria-hidden="true" focusable="false"><defs><linearGradient id="stripeBlurple" x1="120" y1="80" x2="904" y2="944" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#6B63FF" /><stop offset="55%" stop-color="#635BFF" /><stop offset="100%" stop-color="#483EE4" /></linearGradient><linearGradient id="stripeRim" x1="512" y1="32" x2="512" y2="992" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.28" /><stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.06" /></linearGradient></defs><rect x="32" y="32" width="960" height="960" rx="224" fill="url(#stripeBlurple)" /><rect x="40" y="40" width="944" height="944" rx="216" stroke="url(#stripeRim)" stroke-width="16" /><path d="M640 288H404C334 288 282 338 282 398C282 458 334 508 404 508H620C690 508 742 558 742 618C742 678 690 736 620 736H384" stroke="#FFFFFF" stroke-width="104" stroke-linecap="round" stroke-linejoin="round" /></svg>
);

const categories = [
    ['daily', '日常'], ['tech', '技术'], ['info', '情报'], ['review', '测评'],
    ['trade', '交易'], ['carpool', '拼车'], ['promotion', '推广'], ['life', '生活'],
    ['dev', 'Dev'], ['photo-share', '贴图'], ['expose', '曝光'], ['inside', '内版'], ['sandbox', '沙盒'],
] as const;

type PublicPost = Pick<Post, 'post_id' | 'title' | 'memo' | 'category' | 'creator' | 'pub_date'>;

export interface InitialFeed {
    posts: PublicPost[];
    total: number;
    totalPages: number;
}

const categoryNames = new Map<string, string>(categories);
const initialPostDate = new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai',
});

const PublicPostCard: FC<{ post: PublicPost }> = ({ post }) => {
    const href = 'https://www.nodeseek.com/post-' + Number(post.post_id) + '-1';
    const category = post.category ? post.category.split(',').map(value => categoryNames.get(value.trim()) || value.trim()).join('、') : '未分类';
    const date = new Date(post.pub_date);
    return (
        <article class="post-card" data-post-id={post.post_id}>
            <div class="post-content">
                <div class="post-header"><h3 class="post-title"><a href={href} target="_blank" rel="noopener noreferrer" title={post.title}>{post.title}</a></h3></div>
                <p class="post-memo">{post.memo}</p>
                <div class="post-meta"><span class="post-category">{category}</span><span class="post-author">{post.creator}</span><time class="post-date" datetime={post.pub_date}>{Number.isNaN(date.getTime()) ? '时间未知' : initialPostDate.format(date)}</time></div>
            </div>
            <div class="post-actions"><div class="post-action-buttons"><a class="icon-btn" href={href} target="_blank" rel="noopener noreferrer" aria-label="打开帖子"><Icon name="external" /></a></div></div>
        </article>
    );
};

const navAttributes = (path: string, target: string) => ({
    class: path === target ? 'nav-item selected' : 'nav-item',
    'aria-current': path === target ? 'page' : undefined,
});

export const DashboardSurface: FC<PropsWithChildren<{ path?: string; initialFeed?: InitialFeed }>> = ({ children, path = "/posts", initialFeed }) => (
    <div class="workspace-shell">
        <button id="sidebarBackdrop" class="sidebar-backdrop" aria-label="关闭导航" hidden></button>
        <aside class="workspace-sidebar" id="workspaceSidebar" aria-label="主导航">
            <div class="sidebar-brand-row"><a href="/posts" data-route class="workspace-brand"><span class="brand-icon"><BrandMark /></span><span><strong>SeekFeed</strong></span></a><button id="sidebarClose" type="button" class="icon-btn mobile-menu" aria-label="关闭导航"><Icon name="close" /></button></div>
            <nav class="workspace-nav">
                <p class="nav-section-label">社区动态</p>
                <a href="/posts" id="navLatest" {...navAttributes(path, '/posts')} data-route><Icon name="posts" />最新帖子</a>
                <a href="/matched" id="navMatched" {...navAttributes(path, '/matched')} data-route data-auth-only><Icon name="bell" />命中订阅</a>
                <a href="/subscriptions" {...navAttributes(path, '/subscriptions')} data-route data-auth-only><Icon name="list" />订阅管理</a>
                <a href="/statistics" {...navAttributes(path, '/statistics')} data-route><Icon name="chart" />统计信息</a>
                <div class="nav-divider" data-auth-only></div>
                <p class="nav-section-label" data-auth-only>设置</p><a href="/settings/account" {...navAttributes(path, '/settings/account')} data-route data-auth-only><Icon name="settings" />账号与安全</a>
                <a href="/settings/rss" {...navAttributes(path, '/settings/rss')} data-route data-auth-only><Icon name="rss" />RSS 配置</a>
                <a href="/settings/telegram" {...navAttributes(path, '/settings/telegram')} data-route data-auth-only><Icon name="send" />Telegram</a>
            </nav>
            <div class="workspace-account"><span class="account-avatar-wrap"><button id="accountAvatarButton" type="button" class="account-avatar" aria-label="登录" aria-describedby="accountAvatarHint"><span data-account-avatar style="visibility:hidden">S</span></button><span id="accountAvatarHint" class="account-avatar-hint" role="tooltip">点击登录</span></span><span><strong id="accountLabel" style="visibility:hidden">账户</strong><small>本地控制台</small></span><button id="logoutBtn" type="button" class="icon-btn" title="退出登录" aria-label="退出登录" data-auth-only><Icon name="logout" /></button></div>
            <script dangerouslySetInnerHTML={{ __html: 'window.SeekFeedIdentity.render();' }} />
        </aside>
        <div class="workspace-main">
            <header class="workspace-topbar">
                <div class="breadcrumb"><button id="sidebarToggle" class="icon-btn mobile-menu" aria-label="打开导航" aria-expanded="false" aria-controls="workspaceSidebar"><Icon name="menu" /></button><span id="breadcrumbSection">{path.startsWith('/settings') ? '设置' : '社区动态'}</span><span class="breadcrumb-divider">/</span><strong id="breadcrumbCurrent">{({ "/": "最新帖子", "/posts": "最新帖子", "/matched": "命中订阅", "/subscriptions": "订阅管理", "/statistics": "统计信息", "/settings/account": "账号与安全", "/settings/rss": "RSS 配置", "/settings/telegram": "Telegram" } as Record<string, string>)[path]}</strong></div>
                <div class="header-actions">
                    <a href="https://github.com/haoch1/SeekFeed" target="_blank" rel="noopener noreferrer" class="icon-btn github-link header-tooltip-trigger" aria-label="查看 GitHub 源码（新窗口打开）" aria-describedby="githubLinkHint"><Icon name="github" /><span id="githubLinkHint" class="header-tooltip" role="tooltip">GitHub</span></a>
                    <div class="theme-mode-control"><button id="themeToggleBtn" class="icon-btn header-tooltip-trigger" type="button" aria-label="选择主题" aria-describedby="themeToggleHint" aria-haspopup="menu" aria-expanded="false" aria-controls="themeOptions"><span class="theme-toggle-icon theme-icon-sun"><Icon name="sun" /></span><span class="theme-toggle-icon theme-icon-moon"><Icon name="moon" /></span><span class="theme-toggle-icon theme-icon-system"><Icon name="monitor" /></span><span id="themeToggleHint" class="header-tooltip" role="tooltip">选择主题</span></button><div id="themeOptions" class="theme-options" role="menu" aria-label="外观主题" hidden>{[['system', '跟随系统', 'monitor'], ['light', '浅色模式', 'sun'], ['dark', '深色模式', 'moon']].map(([value, label, icon]) => <button type="button" role="menuitemradio" aria-checked="false" data-theme-option={value} tabindex="-1"><Icon name={icon} /><span>{label}</span><span class="theme-option-check"><Icon name="check" /></span></button>)}</div></div>
                </div>
            </header>
            <main class="workspace-content" id="mainContent"><section id="feedPage" class="route-page" hidden={path !== "/posts" && path !== "/matched"}>
                <div class="workspace-heading"><div><h1 id="pageTitle"><Icon name={path === "/matched" ? "bell" : "posts"} /><span>{path === "/matched" ? "命中订阅" : "最新帖子"}</span></h1></div><div class="heading-actions" data-auth-only><a href="/subscriptions" data-route class="btn btn-secondary manage-subscriptions" aria-label="管理订阅" title="管理订阅"><Icon name="list" /><span>管理订阅</span></a><button id="syncNowBtn" class="btn btn-primary"><Icon name="sync" /><span>立即刷新</span></button></div></div>
                <section class="metric-strip" aria-label="监控统计">
                    <div class="metric"><Icon name="posts" /><div><span>已收录帖子</span><strong id="overviewTotal" class="skeleton-value" aria-busy={initialFeed ? 'false' : 'true'}>{initialFeed?.total.toLocaleString('zh-CN')}</strong></div></div>
                    <div class="metric" data-auth-only><Icon name="target" /><div><span>命中订阅</span><strong id="overviewMatched" class="skeleton-value" aria-busy="true"></strong></div></div>
                    <div class="metric" data-auth-only><Icon name="send" /><div><span>已成功推送</span><strong id="overviewPushed" class="skeleton-value" aria-busy="true"></strong></div></div>
                </section>
                <section class="feed-panel" aria-label="帖子动态">
                    <div class="feed-panel-heading"><h2>帖子动态</h2><div class="feed-live-actions"><button type="button" id="newPostsBtn" class="btn btn-secondary btn-xs" hidden><Icon name="arrow-up" />有新帖，查看最新</button><span id="monitorStatus" class="monitor-status" data-auth-only><i></i><span class="skeleton-value" aria-busy="true"></span></span></div></div>
                    <div class="feed-toolbar">
                        <div class="search-box"><Icon name="search" /><FieldInput type="search" id="searchInput" placeholder="搜索标题、作者…" aria-label="搜索标题、作者" class="search-input" /><button id="clearSearchBtn" class="search-clear" aria-label="清除搜索" style="display:none"><Icon name="close" /></button></div>
                        <select data-1p-ignore="true" data-op-ignore="true" id="filterCategory" class="filter-select" aria-label="分类筛选"><option value="">全部分类</option>{categories.map(([value, label]) => <option value={value}>{label}</option>)}</select>
                        <span data-auth-only><select data-1p-ignore="true" data-op-ignore="true" id="filterStatus" class="filter-select" aria-label="推送状态筛选"><option value="">全部状态</option><option value="0">待匹配</option><option value="1">待推送</option><option value="3">已推送</option><option value="2">未命中</option></select></span>
                        <button id="filterToggleBtn" class="btn btn-secondary" aria-expanded="false" aria-controls="filterPanel"><Icon name="filter" />筛选</button>
                        <button id="refreshBtn" class="icon-btn" title="立即刷新" aria-label="立即刷新"><Icon name="sync" /></button>
                        <nav id="paginationTop" class="feed-pagination-compact" data-feed-pagination="top" aria-label="上方帖子分页" style="display:none"><button type="button" class="pagination-btn" data-page-step="-1" aria-label="上一页"><Icon name="chevron-left" /></button><span class="pagination-position" data-page-position tabindex="-1"></span><button type="button" class="pagination-btn" data-page-step="1" aria-label="下一页"><Icon name="chevron-right" /></button></nav>
                    </div>
                    <div id="filterPanel" class="filter-panel" style="display:none"><div class="filter-panel-inner"><button id="subscribedOnlyChip" class="toggle-chip" type="button" aria-pressed="false" style="display:none"><span class="toggle-chip-label">只看订阅</span></button><select data-1p-ignore="true" data-op-ignore="true" id="filterSubscription" class="filter-select" aria-label="订阅筛选" style="display:none"><option value="">全部订阅</option></select><select data-1p-ignore="true" data-op-ignore="true" id="filterSearchMode" class="filter-select" aria-label="搜索匹配方式" title="仅影响标题与作者搜索；订阅命中和推送规则保持精准匹配"><option value="contains">包含匹配</option><option value="fuzzy">容错匹配</option></select><FieldInput type="text" id="filterCreator" placeholder="作者筛选" aria-label="作者筛选" class="filter-input" /><button id="clearFiltersBtn" class="btn btn-text">清除筛选</button></div></div>
                    <div id="feedError" class="inline-error" role="alert" hidden>列表更新失败，已保留当前内容。请点击刷新重试。</div>
                    <div id="feedResults" aria-busy={initialFeed ? 'false' : 'true'} aria-live="polite">
                        <PostSkeleton />
                        <div id="postsList" class="posts-list" data-loading-content data-initial-total={initialFeed?.total} data-initial-pages={initialFeed?.totalPages}>
                            {initialFeed?.posts.map(post => <PublicPostCard post={post} />)}
                        </div>
                        <div id="emptyState" class="empty-state" data-loading-content style={initialFeed && !initialFeed.posts.length ? '' : 'display:none'}><Icon name="search" /><div class="empty-title">暂无文章</div><div class="empty-desc">同步 RSS 或调整筛选条件后再试。</div></div>
                    </div>
                    <div id="pagination" class="pagination-wrapper" data-feed-pagination="bottom" style="display:none"><span id="paginationInfo" class="pagination-info"></span><nav class="pagination-controls" aria-label="下方帖子分页"><button type="button" id="prevPageBtn" class="pagination-btn" data-page-step="-1" aria-label="上一页"><Icon name="chevron-left" /></button><div id="pageNumbers" class="page-numbers"></div><button type="button" id="nextPageBtn" class="pagination-btn" data-page-step="1" aria-label="下一页"><Icon name="chevron-right" /></button></nav></div>
                </section>
                <p id="syncDetail" class="sync-detail" aria-live="polite" data-auth-only></p>
            </section><div id="routePages">{children}</div></main>
        </div>
    </div>
);
