import crypto from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { DEFAULT_SESSION_EXPIRY_HOURS, isSecureCookieEnv, SESSION_COOKIE_NAME } from './config';
import type { SeekFeedDB } from './db';
import type { AppVariables, AuthContextUser } from './types';

interface RateLimitBucket {
  failedCount: number;
  windowStartMs: number;
  lockedUntilMs: number;
}

const MAX_FAILED_ATTEMPTS = 8;
const WINDOW_MS = 15 * 60_000;
const LOCK_MS = 15 * 60_000;

export class AuthService {
  private rateLimits = new Map<string, RateLimitBucket>();

  constructor(private db: SeekFeedDB) {}

  async hashPassword(password: string): Promise<string> {
    return Bun.password.hash(password, { algorithm: 'bcrypt', cost: 10 });
  }

  async verifyPassword(password: string, hash: string): Promise<boolean> {
    if (!password || !hash) return false;
    try {
      return await Bun.password.verify(password, hash);
    } catch {
      return false;
    }
  }

  checkRateLimit(ip: string): { allowed: boolean; retryAfterSeconds?: number } {
    const now = Date.now();
    const bucket = this.rateLimits.get(ip);
    if (!bucket) return { allowed: true };

    if (bucket.lockedUntilMs > now) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.lockedUntilMs - now) / 1000)),
      };
    }

    if (now - bucket.windowStartMs > WINDOW_MS) {
      this.rateLimits.delete(ip);
    }
    return { allowed: true };
  }

  recordFailedAttempt(ip: string): void {
    const now = Date.now();
    if (this.rateLimits.size > 2048) {
      this.rateLimits.clear();
    }
    const existing = this.rateLimits.get(ip);
    if (!existing || now - existing.windowStartMs > WINDOW_MS) {
      this.rateLimits.set(ip, { failedCount: 1, windowStartMs: now, lockedUntilMs: 0 });
      return;
    }
    existing.failedCount += 1;
    if (existing.failedCount >= MAX_FAILED_ATTEMPTS) {
      existing.lockedUntilMs = now + LOCK_MS;
    }
  }

  clearFailedAttempts(ip: string): void {
    this.rateLimits.delete(ip);
  }

  async initializeSystem(
    username: string,
    password: string
  ): Promise<{ success: boolean; message: string; sessionId?: string }> {
    if (this.db.isInitialized()) {
      return { success: false, message: '系统已初始化，请直接登录' };
    }
    const hash = await this.hashPassword(password);
    const config = this.db.initializeAdmin(username.trim(), hash);
    const sessionId = crypto.randomBytes(32).toString('hex');
    const expiryHours = config.session_expiry_hours || DEFAULT_SESSION_EXPIRY_HOURS;
    const expiresAt = new Date(Date.now() + expiryHours * 3600_000).toISOString();
    this.db.createSession({
      sessionId,
      userId: config.id,
      username: config.username,
      expiresAt,
    });
    return { success: true, message: '系统初始化成功', sessionId };
  }

  async login(
    username: string,
    password: string,
    clientMeta: { ip: string; userAgent?: string }
  ): Promise<{ success: boolean; message: string; sessionId?: string; statusCode?: 401 | 429 | 400 }> {
    if (!this.db.isInitialized()) {
      return { success: false, message: '系统尚未初始化', statusCode: 400 };
    }

    const rate = this.checkRateLimit(clientMeta.ip);
    if (!rate.allowed) {
      return {
        success: false,
        message: `登录尝试过于频繁，请 ${rate.retryAfterSeconds} 秒后再试`,
        statusCode: 429,
      };
    }

    const config = this.db.getBaseConfig();
    if (!config || config.username !== username.trim()) {
      this.recordFailedAttempt(clientMeta.ip);
      return { success: false, message: '用户名或密码错误', statusCode: 401 };
    }

    const ok = await this.verifyPassword(password, config.password);
    if (!ok) {
      this.recordFailedAttempt(clientMeta.ip);
      return { success: false, message: '用户名或密码错误', statusCode: 401 };
    }

    this.clearFailedAttempts(clientMeta.ip);
    const sessionId = crypto.randomBytes(32).toString('hex');
    const expiryHours = config.session_expiry_hours || DEFAULT_SESSION_EXPIRY_HOURS;
    const expiresAt = new Date(Date.now() + expiryHours * 3600_000).toISOString();
    this.db.createSession({
      sessionId,
      userId: config.id,
      username: config.username,
      expiresAt,
      ipAddress: clientMeta.ip,
      userAgent: clientMeta.userAgent ?? null,
    });
    return { success: true, message: '登录成功', sessionId };
  }

  resolveUserFromToken(token: string | null | undefined): AuthContextUser | null {
    if (!token) return null;
    const config = this.db.getBaseConfig();
    if (!config || !config.username) return null;

    const session = this.db.getValidSession(token, config.session_expiry_hours || DEFAULT_SESSION_EXPIRY_HOURS);
    if (!session) return null;

    return {
      sessionId: session.session_id,
      userId: session.user_id,
      username: config.username,
      expiresAt: session.expires_at,
      avatar: config.avatar ?? null,
    };
  }
}

export function extractSessionToken(c: Context): string | null {
  const cookieToken = getCookie(c, SESSION_COOKIE_NAME);
  if (cookieToken && cookieToken.trim().length > 0) return cookieToken.trim();

  const authHeader = c.req.header('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token.length > 0) return token;
  }
  return null;
}

export function resolveRequestClientInfo(c: Context): { ip: string; userAgent: string; isHttps: boolean } {
  const cfIp = c.req.header('cf-connecting-ip');
  const realIp = c.req.header('x-real-ip');
  const forwarded = c.req.header('x-forwarded-for');
  const firstHop = forwarded?.split(',')[0]?.trim();
  const ip = (cfIp || realIp || firstHop || '127.0.0.1').slice(0, 64);
  const userAgent = (c.req.header('user-agent') || '').slice(0, 256);
  const proto = c.req.header('x-forwarded-proto') || (c.req.url.startsWith('https://') ? 'https' : 'http');
  return { ip, userAgent, isHttps: proto.toLowerCase() === 'https' };
}

export function setSessionCookie(c: Context, sessionId: string, maxAgeSeconds: number, isHttps: boolean): void {
  setCookie(c, SESSION_COOKIE_NAME, sessionId, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: maxAgeSeconds,
    secure: isHttps || isSecureCookieEnv(),
  });
}

export function clearSessionCookie(c: Context, isHttps: boolean): void {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    secure: isHttps || isSecureCookieEnv(),
  });
}

export function sanitizeAvatarDataUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 1_000_000) return null;
  if (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function buildAvatarPublicUrl(avatar: string | null | undefined): string | null {
  if (!avatar) return null;
  const hash = crypto.createHash('sha1').update(avatar).digest('hex').slice(0, 12);
  return `/auth/avatar?v=${hash}`;
}

export function deriveWebhookSecret(botToken: string): string {
  return crypto.createHmac('sha256', botToken).update('SeekFeed webhook authentication v1').digest('hex');
}

export function verifyWebhookSecret(providedSecret: string | undefined, botToken: string | null | undefined): boolean {
  if (!providedSecret || !botToken) return false;
  const expected = deriveWebhookSecret(botToken);
  const a = Buffer.from(providedSecret, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function attachAuthMiddleware(authService: AuthService): MiddlewareHandler<{ Variables: AppVariables }> {
  return async (c, next) => {
    const token = extractSessionToken(c);
    c.set('user', authService.resolveUserFromToken(token));
    await next();
  };
}

export function requireAuthMiddleware(): MiddlewareHandler<{ Variables: AppVariables }> {
  return async (c, next) => {
    if (!c.get('user')) {
      return c.json({ success: false, message: '未登录或会话已过期' }, 401);
    }
    await next();
  };
}
