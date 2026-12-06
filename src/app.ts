import { Hono } from 'hono';
import path from 'node:path';
import fs from 'node:fs';
import { attachAuthMiddleware, AuthService } from './core/auth';
import { getPublicDir, isRssCheckEnabled } from './core/config';
import { SeekFeedDB } from './core/db';
import { MatcherService } from './core/matcher';
import { RssService } from './core/rss';
import { SchedulerService } from './core/scheduler';
import { TelegramService, type TelegramFetcher } from './core/telegram';
import type { AppVariables } from './core/types';
import { createApiRoutes } from './routes/api';
import { createAuthRoutes } from './routes/auth';
import { createPageRoutes } from './routes/pages';
import { createTelegramRoutes } from './routes/telegram';

export interface SeekFeedAppBundle {
  app: Hono<{ Variables: AppVariables }>;
  db: SeekFeedDB;
  auth: AuthService;
  rss: RssService;
  matcher: MatcherService;
  telegram: TelegramService;
  scheduler: SchedulerService;
  shutdown: () => void;
}

const MIME_MAP: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

export function createSeekFeedApp(options?: {
  db?: SeekFeedDB;
  dbPath?: string;
  rssEnabled?: boolean;
  startBackground?: boolean;
  telegramFetcher?: TelegramFetcher;
  publicDir?: string;
}): SeekFeedAppBundle {
  const db = options?.db ?? new SeekFeedDB(options?.dbPath);
  const auth = new AuthService(db);
  const rss = new RssService(db);
  const matcher = new MatcherService(db);
  const telegram = new TelegramService(db, options?.telegramFetcher);
  const rssEnabled = options?.rssEnabled ?? isRssCheckEnabled();
  const scheduler = new SchedulerService(db, rss, matcher, telegram, rssEnabled);

  const app = new Hono<{ Variables: AppVariables }>();

  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'SAMEORIGIN');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  });

  app.use('*', attachAuthMiddleware(auth));

  app.get('/health', (c) =>
    c.json({
      status: 'ok',
      version: '2.0.0',
      initialized: db.isInitialized(),
      scheduler: scheduler.getStatus(),
      timestamp: new Date().toISOString(),
    })
  );

  app.route('/auth', createAuthRoutes(db, auth));
  app.route('/api', createApiRoutes({ db, rss, matcher, telegram, scheduler }));
  app.route('/telegram', createTelegramRoutes(db, telegram));
  app.route('/', createPageRoutes(db));

  // 静态文件安全分发（防目录穿越）
  const publicRoot = path.resolve(options?.publicDir || getPublicDir());
  app.get('/*', async (c) => {
    const reqPath = c.req.path;
    if (reqPath.startsWith('/api/') || reqPath.startsWith('/auth/') || reqPath.startsWith('/telegram/')) {
      return c.json({ success: false, message: '接口不存在' }, 404);
    }
    const cleanRel = reqPath.replace(/^\/+/, '');
    if (!cleanRel || cleanRel.includes('..')) {
      return c.notFound();
    }
    const targetPath = path.resolve(publicRoot, cleanRel);
    if (!targetPath.startsWith(publicRoot + path.sep) && targetPath !== publicRoot) {
      return c.notFound();
    }
    if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
      return c.notFound();
    }

    const ext = path.extname(targetPath).toLowerCase();
    const contentType = MIME_MAP[ext] || 'application/octet-stream';
    const isImmutableVersioned = Boolean(c.req.query('v')) && (ext === '.css' || ext === '.js');
    const cacheControl =
      cleanRel === 'sw.js'
        ? 'no-cache'
        : isImmutableVersioned
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=3600';

    const file = Bun.file(targetPath);
    return new Response(file, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': cacheControl,
      },
    });
  });

  if (options?.startBackground) {
    if (rssEnabled) scheduler.start();
    telegram.autoResumeIfConfigured();
  }

  let didShutdown = false;
  const shutdown = () => {
    if (didShutdown) return;
    didShutdown = true;
    scheduler.stop();
    telegram.stopPolling();
    db.close();
  };

  return { app, db, auth, rss, matcher, telegram, scheduler, shutdown };
}
