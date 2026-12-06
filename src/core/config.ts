import path from 'node:path';
import fs from 'node:fs';

function resolveProjectRoot(): string {
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, 'src', 'database', 'migrations'))) {
    return cwd;
  }
  // 回退至打包脚本上一级或两级目录
  const candidates = [
    path.resolve(import.meta.dir, '..', '..'),
    path.resolve(import.meta.dir, '..'),
    cwd,
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'src', 'database', 'migrations'))) {
      return dir;
    }
  }
  return cwd;
}

export const PROJECT_ROOT = resolveProjectRoot();

export function getPort(): number {
  const n = Number(process.env.PORT ?? 3010);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 3010;
}

export function getHost(): string {
  return process.env.HOST || '0.0.0.0';
}

export function getDatabasePath(): string {
  const envPath = process.env.DATABASE_PATH?.trim();
  if (envPath) {
    return path.resolve(envPath);
  }
  return path.join(PROJECT_ROOT, 'data', 'seekfeed.db');
}

export function getMigrationsDir(): string {
  const envDir = process.env.MIGRATIONS_DIR?.trim();
  if (envDir) {
    return path.resolve(envDir);
  }
  return path.join(PROJECT_ROOT, 'src', 'database', 'migrations');
}

export function getPublicDir(): string {
  return path.join(PROJECT_ROOT, 'public');
}

export function isRssCheckEnabled(): boolean {
  return process.env.RSS_CHECK_ENABLED !== 'false';
}

export function getDefaultRssUrl(): string {
  return process.env.RSS_URL?.trim() || 'https://rss.nodeseek.com/';
}

export function getRssFetchTimeoutMs(): number {
  const ms = Number(process.env.RSS_TIMEOUT ?? 10000);
  return Number.isFinite(ms) && ms >= 1000 ? Math.min(60000, Math.trunc(ms)) : 10000;
}

export function isSecureCookieEnv(): boolean {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (process.env.COOKIE_SECURE === 'false') return false;
  return false;
}

export const SESSION_COOKIE_NAME = 'seekfeed_session';
export const DEFAULT_SESSION_EXPIRY_HOURS = 168;
export const GITHUB_URL = 'https://github.com/haoch1/SeekFeed';

export const CADENCE = {
  rssMinSeconds: 10,
  rssMaxSeconds: 3600,
  rssDefaultSeconds: 60,
  rssErrorBackoffBaseSeconds: 30,
  rssErrorBackoffMaxSeconds: 300,
  sessionTouchThrottleMs: 120_000,
  analyticsCacheTtlMs: 300_000,
  pollingTimeoutSeconds: 25,
} as const;

export const CATEGORY_LABELS: Record<string, string> = {
  daily: '日常',
  tech: '技术',
  info: '情报',
  review: '测评',
  trade: '交易',
  carpool: '拼车',
  promotion: '推广',
  life: '生活',
  dev: 'Dev',
  inside: '内板',
  sandbox: '沙盒',
  'photo-share': '贴图',
  meaningless: '无意义',
  afk: '暂离',
  notice: '公告',
};

export function getCategoryLabel(category: string | null | undefined): string {
  if (!category) return '其他';
  return CATEGORY_LABELS[category] ?? category;
}
