import { Hono } from 'hono';
import { getCohortAnalytics, getKeywordAnalytics } from '../core/analytics';
import { requireAuthMiddleware } from '../core/auth';
import { CATEGORY_LABELS, getCategoryLabel } from '../core/config';
import type { SeekFeedDB } from '../core/db';
import type { MatcherService } from '../core/matcher';
import type { RssService } from '../core/rss';
import type { SchedulerService } from '../core/scheduler';
import type { TelegramService } from '../core/telegram';
import type { AppVariables, Post, PostWithSub, PublicPost } from '../core/types';
import {
  configUpdateSchema,
  formatZodError,
  keywordSubCreateSchema,
  keywordSubUpdateSchema,
  postListQuerySchema,
} from '../core/validation';

function sanitizePostForGuest(post: PostWithSub): PublicPost {
  return {
    id: post.id,
    post_id: post.post_id,
    title: post.title,
    memo: post.memo,
    category: post.category,
    creator: post.creator,
    pub_date: post.pub_date,
    created_at: post.created_at,
  };
}

function maskToken(token: string | null): string {
  if (!token) return '';
  const idx = token.indexOf(':');
  if (idx <= 0) return '••••';
  return `${token.slice(0, idx)}:••••${token.slice(-4)}`;
}

export function createApiRoutes(deps: {
  db: SeekFeedDB;
  rss: RssService;
  matcher: MatcherService;
  telegram: TelegramService;
  scheduler: SchedulerService;
}): Hono<{ Variables: AppVariables }> {
  const { db, rss, telegram, scheduler } = deps;
  const router = new Hono<{ Variables: AppVariables }>();

  // 已下线热榜接口固定返回 410
  router.all('/hot', (c) => c.json({ success: false, message: '热榜功能已下线' }, 410));
  router.all('/hot/*', (c) => c.json({ success: false, message: '热榜功能已下线' }, 410));

  // 公开与鉴权混合帖子列表（访客严格隔离私有状态字段）
  router.get('/posts', (c) => {
    const user = c.get('user');
    const parsed = postListQuerySchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ success: false, message: formatZodError(parsed.error) }, 400);
    }

    const q = parsed.data;
    const hasPrivateFilter =
      q.pushStatus !== undefined ||
      q.pushStatusIn !== undefined ||
      q.pushStatusNot !== undefined ||
      q.subId !== undefined;

    if (!user && hasPrivateFilter) {
      return c.json({ success: false, message: '请先登录查看推送状态与订阅过滤结果' }, 401);
    }

    let pushStatusIn: number[] | undefined;
    if (q.pushStatusIn) {
      pushStatusIn = q.pushStatusIn
        .split(',')
        .map((n) => Number.parseInt(n.trim(), 10))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 3);
    }

    const result = db.getPostsWithPagination({
      page: q.page,
      limit: q.limit,
      pushStatus: q.pushStatus,
      pushStatusIn,
      pushStatusNot: q.pushStatusNot,
      creator: q.creator,
      category: q.category,
      search: q.search,
      searchMode: q.searchMode,
      subId: q.subId,
    });

    const posts = user
      ? result.posts.map((p) => ({ ...p, categoryLabel: getCategoryLabel(p.category) }))
      : result.posts.map((p) => ({ ...sanitizePostForGuest(p), categoryLabel: getCategoryLabel(p.category) }));

    return c.json({
      success: true,
      data: {
        posts,
        total: result.total,
        page: result.page,
        limit: result.limit,
        totalPages: result.totalPages,
      },
    });
  });

  // 综合统计（访客仅返回公开计数，隐藏推送/命中与订阅统计）
  router.get('/stats', (c) => {
    const user = c.get('user');
    const full = db.getComprehensiveStats();
    if (!user) {
      return c.json({
        success: true,
        data: {
          total_posts: full.total_posts,
          today_posts: full.today_posts,
          last_update: full.last_update,
        },
      });
    }
    return c.json({ success: true, data: full });
  });

  // 全量/区间趋势与分布统计
  router.get('/stats/analytics', (c) => {
    const user = c.get('user');
    const rawDays = c.req.query('days');
    const days = rawDays !== undefined ? Math.max(0, Number.parseInt(rawDays, 10) || 0) : 30;
    const data = getCohortAnalytics(db, { days, includePrivate: Boolean(user) });
    return c.json({ success: true, data });
  });

  // 单关键词深度时段分析
  router.get('/stats/keywords', (c) => {
    const q = (c.req.query('q') || '').trim();
    const date = c.req.query('date') || undefined;
    const mode = c.req.query('mode') === 'fuzzy' ? 'fuzzy' : 'contains';
    const rawDays = c.req.query('days');
    const days = rawDays !== undefined ? Math.max(1, Math.min(365, Number.parseInt(rawDays, 10) || 30)) : 30;
    const data = getKeywordAnalytics(db, { query: q, date, days, mode, limit: 30 });
    return c.json({ success: true, data });
  });

  // RSS 调度状态（访客仅看到运行概览）
  router.get('/rss/status', (c) => {
    const user = c.get('user');
    const status = scheduler.getStatus();
    const config = db.getBaseConfig();
    return c.json({
      success: true,
      data: {
        enabled: status.enabled,
        running: status.running,
        cycleInFlight: status.cycleInFlight,
        intervalSeconds: status.intervalSeconds,
        lastRunAt: status.lastRunAt,
        lastStatus: status.lastStatus,
        nextRunAt: status.nextRunAt,
        categories: CATEGORY_LABELS,
        ...(user
          ? {
              rssUrl: config?.rss_url,
              rssProxy: config?.rss_proxy || '',
              consecutiveErrors: status.consecutiveErrors,
            }
          : {}),
      },
    });
  });

  // 以下均为受保护的管理接口，逐条显式挂载鉴权中间件
  router.get('/config', requireAuthMiddleware(), (c) => {
    const cfg = db.getBaseConfig();
    if (!cfg) return c.json({ success: false, message: '配置尚未初始化' }, 404);
    return c.json({
      success: true,
      data: {
        username: cfg.username,
        has_bot_token: Boolean(cfg.bot_token),
        bot_token_masked: maskToken(cfg.bot_token),
        chat_id: cfg.chat_id || '',
        bound_user_name: cfg.bound_user_name || '',
        bound_user_username: cfg.bound_user_username || '',
        stop_push: cfg.stop_push,
        only_title: cfg.only_title,
        rss_url: cfg.rss_url,
        rss_interval_seconds: cfg.rss_interval_seconds,
        rss_proxy: cfg.rss_proxy || '',
        telegram_mode: cfg.telegram_mode,
        session_expiry_hours: cfg.session_expiry_hours,
      },
    });
  });

  router.put('/config', requireAuthMiddleware(), async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ success: false, message: '请求格式错误' }, 400);
    }

    const parsed = configUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ success: false, message: formatZodError(parsed.error) }, 400);
    }

    const data = parsed.data;
    const prev = db.getBaseConfig();
    const updated = db.updateBaseConfig({
      telegram_mode: data.telegram_mode,
      bot_token: data.bot_token !== undefined ? data.bot_token.trim() || null : undefined,
      chat_id: data.chat_id !== undefined ? data.chat_id.trim() || null : undefined,
      bound_user_name: data.bound_user_name !== undefined ? data.bound_user_name.trim() || null : undefined,
      bound_user_username:
        data.bound_user_username !== undefined ? data.bound_user_username.replace(/^@/, '').trim() || null : undefined,
      stop_push: data.stop_push,
      only_title: data.only_title,
      rss_url: data.rss_url,
      rss_interval_seconds: data.rss_interval_seconds,
      rss_proxy: data.rss_proxy !== undefined ? data.rss_proxy.trim() || null : undefined,
    });

    if (
      (data.rss_url !== undefined && data.rss_url !== prev?.rss_url) ||
      (data.rss_proxy !== undefined && data.rss_proxy !== prev?.rss_proxy)
    ) {
      rss.clearConditionalCache();
    }
    if (data.rss_interval_seconds !== undefined) {
      scheduler.reschedule();
    }

    return c.json({
      success: true,
      message: '配置已保存',
      data: updated
        ? {
            has_bot_token: Boolean(updated.bot_token),
            bot_token_masked: maskToken(updated.bot_token),
            chat_id: updated.chat_id || '',
            bound_user_name: updated.bound_user_name || '',
            bound_user_username: updated.bound_user_username || '',
            stop_push: updated.stop_push,
            only_title: updated.only_title,
            rss_url: updated.rss_url,
            rss_interval_seconds: updated.rss_interval_seconds,
            rss_proxy: updated.rss_proxy || '',
            telegram_mode: updated.telegram_mode,
          }
        : null,
    });
  });

  const handleManualRefresh = async () => {
    const cycle = await scheduler.runCycle({ bypassConditional: true });
    return {
      success: true,
      message: cycle.alreadyRunning ? '后台采集正在进行中' : '已完成一次即时拉取与规则匹配',
      data: {
        ...cycle,
        stats: db.getComprehensiveStats(),
      },
    };
  };

  router.post('/rss/check', requireAuthMiddleware(), async (c) => c.json(await handleManualRefresh()));
  router.post('/rss/refresh', requireAuthMiddleware(), async (c) => c.json(await handleManualRefresh()));

  router.get('/subscriptions', requireAuthMiddleware(), (c) => {
    const subs = db.getAllKeywordSubs();
    return c.json({ success: true, data: subs });
  });

  router.post('/subscriptions', requireAuthMiddleware(), async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ success: false, message: '请求格式错误' }, 400);
    }
    const parsed = keywordSubCreateSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ success: false, message: formatZodError(parsed.error) }, 400);
    }

    const created = db.createKeywordSub({
      keyword1: parsed.data.keyword1 || null,
      keyword2: parsed.data.keyword2 || null,
      keyword3: parsed.data.keyword3 || null,
      creator: parsed.data.creator || null,
      category: parsed.data.category || null,
      enabled: parsed.data.enabled,
      exclude_keywords: parsed.data.exclude_keywords,
    });
    return c.json({ success: true, message: '订阅规则已创建', data: created }, 201);
  });

  router.put('/subscriptions/:id', requireAuthMiddleware(), async (c) => {
    const id = Number.parseInt(c.req.param('id'), 10);
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ success: false, message: '订阅 ID 无效' }, 400);
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ success: false, message: '请求格式错误' }, 400);
    }
    const parsed = keywordSubUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ success: false, message: formatZodError(parsed.error) }, 400);
    }
    const updated = db.updateKeywordSub(id, {
      keyword1: parsed.data.keyword1,
      keyword2: parsed.data.keyword2,
      keyword3: parsed.data.keyword3,
      creator: parsed.data.creator,
      category: parsed.data.category,
      enabled: parsed.data.enabled,
      exclude_keywords: parsed.data.exclude_keywords,
    });
    if (!updated) {
      return c.json({ success: false, message: '订阅规则不存在' }, 404);
    }
    return c.json({ success: true, message: '订阅规则已更新', data: updated });
  });

  router.delete('/subscriptions/:id', requireAuthMiddleware(), (c) => {
    const id = Number.parseInt(c.req.param('id'), 10);
    if (!Number.isInteger(id) || id <= 0) {
      return c.json({ success: false, message: '订阅 ID 无效' }, 400);
    }
    const deleted = db.deleteKeywordSub(id);
    if (!deleted) {
      return c.json({ success: false, message: '订阅规则不存在' }, 404);
    }
    return c.json({ success: true, message: '订阅规则已删除' });
  });

  router.post('/posts/:postId/dismiss', requireAuthMiddleware(), (c) => {
    const postId = Number.parseInt(c.req.param('postId'), 10);
    if (!Number.isInteger(postId) || postId <= 0) {
      return c.json({ success: false, message: '帖子 ID 无效' }, 400);
    }
    const ok = db.dismissMatchedPost(postId);
    if (!ok) {
      return c.json({ success: false, message: '未找到可忽略的命中记录' }, 404);
    }
    return c.json({ success: true, message: '已移出命中列表' });
  });

  router.post('/posts/:postId/push', requireAuthMiddleware(), async (c) => {
    const postId = Number.parseInt(c.req.param('postId'), 10);
    if (!Number.isInteger(postId) || postId <= 0) {
      return c.json({ success: false, message: '帖子 ID 无效' }, 400);
    }
    const post = db.getPostByPostId(postId) as Post | null;
    if (!post) {
      return c.json({ success: false, message: '帖子不存在' }, 404);
    }
    const sub = post.sub_id ? db.getKeywordSubById(post.sub_id) : null;
    const pushed = await telegram.pushPost(post, sub, { force: true });
    if (!pushed) {
      return c.json({ success: false, message: '推送失败，请检查 Telegram Bot 配置或推送开关' }, 400);
    }
    return c.json({ success: true, message: '已手动推送至 Telegram' });
  });

  router.get('/collection/quality', requireAuthMiddleware(), (c) => {
    const insights = db.getCollectionQualityInsights();
    return c.json({ success: true, data: insights });
  });

  return router;
}
