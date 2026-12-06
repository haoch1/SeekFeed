import { Hono } from 'hono';
import { buildAvatarPublicUrl } from '../core/auth';
import { CATEGORY_LABELS, GITHUB_URL, getCategoryLabel } from '../core/config';
import type { SeekFeedDB } from '../core/db';
import type { AppVariables } from '../core/types';

export const ASSET_VERSION = '2.0.2';

const THEME_INIT_SCRIPT = `(function(){try{var k='seekfeed-theme';var m=localStorage.getItem(k)||'system';var d=m==='dark'||(m==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light';document.documentElement.dataset.themeMode=m;document.documentElement.style.colorScheme=d?'dark':'light';}catch(e){document.documentElement.dataset.theme='light';document.documentElement.dataset.themeMode='system';}})();`;

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderSsrPostsSnapshot(db: SeekFeedDB): string {
  try {
    const initial = db.getPostsWithPagination({ page: 1, limit: 15 });
    const rowsHtml = initial.posts
      .map(
        (post) => `<article class="ssr-post-item" data-post-id="${post.post_id}">
          <a href="https://www.nodeseek.com/post-${post.post_id}-1" target="_blank" rel="noopener noreferrer">${escapeHtml(post.title)}</a>
          ${post.memo ? `<p>${escapeHtml(post.memo.slice(0, 200))}</p>` : ''}
          <div><span>${escapeHtml(getCategoryLabel(post.category))}</span> · <span>${escapeHtml(post.creator)}</span> · <time>${escapeHtml(post.pub_date)}</time></div>
        </article>`
      )
      .join('\n');
    return `<section class="ssr-feed" data-initial-total="${initial.total}" aria-hidden="true">${rowsHtml}</section>`;
  } catch {
    return '<section class="ssr-feed" data-initial-total="0"></section>';
  }
}

function renderShellHtml(params: {
  title: string;
  bootJson: string;
  ssrSnapshot?: string;
}): string {
  return `<!DOCTYPE html>
<html lang="zh-CN" data-theme="light" data-theme-mode="system">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="theme-color" content="#f6f9fc" media="(prefers-color-scheme: light)" />
  <meta name="theme-color" content="#0b111e" media="(prefers-color-scheme: dark)" />
  <title>${escapeHtml(params.title)}</title>
  <meta name="description" content="SeekFeed NodeSeek RSS 实时订阅监控与数据分析控制台" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="icon" type="image/png" sizes="32x32" href="/icons/favicons/favicon-32x32.png" />
  <link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon/apple-touch-icon-180x180.png" />
  <link rel="manifest" href="/manifest.json" />
  <script>${THEME_INIT_SCRIPT}</script>
  <link rel="stylesheet" href="/app.css?v=${ASSET_VERSION}" />
</head>
<body>
  <div id="app" class="app-root">
    <div class="boot-splash" aria-busy="true">
      <div class="boot-mark">S</div>
    </div>
    ${params.ssrSnapshot || ''}
  </div>
  <script id="seekfeed-boot" type="application/json">${params.bootJson}</script>
  <script src="/charts.js?v=${ASSET_VERSION}" defer></script>
  <script src="/app.js?v=${ASSET_VERSION}" defer></script>
</body>
</html>`;
}

export function createPageRoutes(db: SeekFeedDB): Hono<{ Variables: AppVariables }> {
  const router = new Hono<{ Variables: AppVariables }>();

  const serveShell = (title: string, includeSsrPosts = false) => (c: any) => {
    const user = c.get('user');
    const initialized = db.isInitialized();
    const boot = {
      initialized,
      authenticated: Boolean(user),
      user: user
        ? {
            username: user.username,
            avatarUrl: buildAvatarPublicUrl(user.avatar),
          }
        : null,
      githubUrl: GITHUB_URL,
      categories: CATEGORY_LABELS,
    };
    const bootJson = JSON.stringify(boot).replace(/</g, '\\u003c');
    const ssrSnapshot = includeSsrPosts ? renderSsrPostsSnapshot(db) : '';
    c.header('Cache-Control', 'no-store');
    return c.html(renderShellHtml({ title, bootJson, ssrSnapshot }), 200);
  };

  router.get('/', serveShell('SeekFeed · 最新帖子', true));
  router.get('/posts', serveShell('SeekFeed · 最新帖子', true));
  router.get('/matched', serveShell('SeekFeed · 命中订阅'));
  router.get('/subscriptions', serveShell('SeekFeed · 订阅管理'));
  router.get('/statistics', serveShell('SeekFeed · 统计分析'));
  router.get('/settings', serveShell('SeekFeed · 系统设置'));
  router.get('/settings/rss', serveShell('SeekFeed · RSS 配置'));
  router.get('/settings/telegram', serveShell('SeekFeed · Telegram 推送'));
  router.get('/settings/account', serveShell('SeekFeed · 账号与安全'));
  router.get('/init', serveShell('SeekFeed · 初始化向导'));

  return router;
}
