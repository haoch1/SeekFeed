import { Hono } from 'hono';
import {
  clearSessionCookie,
  extractSessionToken,
  requireAuthMiddleware,
  resolveRequestClientInfo,
  sanitizeAvatarDataUrl,
  setSessionCookie,
  buildAvatarPublicUrl,
  type AuthService,
} from '../core/auth';
import { DEFAULT_SESSION_EXPIRY_HOURS } from '../core/config';
import type { SeekFeedDB } from '../core/db';
import type { AppVariables } from '../core/types';
import {
  avatarUploadSchema,
  formatZodError,
  initSchema,
  loginSchema,
  updateCredentialsSchema,
  updateSessionExpirySchema,
} from '../core/validation';

export function createAuthRoutes(db: SeekFeedDB, auth: AuthService): Hono<{ Variables: AppVariables }> {
  const router = new Hono<{ Variables: AppVariables }>();

  router.get('/status', (c) => {
    const user = c.get('user');
    return c.json({
      success: true,
      initialized: db.isInitialized(),
      authenticated: Boolean(user),
      user: user
        ? {
            username: user.username,
            avatarUrl: buildAvatarPublicUrl(user.avatar),
            expiresAt: user.expiresAt,
          }
        : null,
    });
  });

  router.post('/init', async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ success: false, message: '请求格式错误' }, 400);
    }

    const parsed = initSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ success: false, message: formatZodError(parsed.error) }, 400);
    }

    const result = await auth.initializeSystem(parsed.data.username, parsed.data.password);
    if (!result.success || !result.sessionId) {
      return c.json({ success: false, message: result.message }, 400);
    }

    const client = resolveRequestClientInfo(c);
    setSessionCookie(c, result.sessionId, DEFAULT_SESSION_EXPIRY_HOURS * 3600, client.isHttps);
    return c.json({
      success: true,
      message: result.message,
      sessionId: result.sessionId,
      user: {
        username: parsed.data.username.trim(),
        avatarUrl: null,
      },
    });
  });

  router.post('/login', async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ success: false, message: '请求格式错误' }, 400);
    }

    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ success: false, message: formatZodError(parsed.error) }, 400);
    }

    const client = resolveRequestClientInfo(c);
    const result = await auth.login(parsed.data.username, parsed.data.password, {
      ip: client.ip,
      userAgent: client.userAgent,
    });

    if (!result.success || !result.sessionId) {
      return c.json({ success: false, message: result.message }, result.statusCode || 401);
    }

    const config = db.getBaseConfig();
    const expiryHours = config?.session_expiry_hours || DEFAULT_SESSION_EXPIRY_HOURS;
    setSessionCookie(c, result.sessionId, expiryHours * 3600, client.isHttps);

    return c.json({
      success: true,
      message: result.message,
      sessionId: result.sessionId,
      user: {
        username: config?.username || parsed.data.username.trim(),
        avatarUrl: buildAvatarPublicUrl(config?.avatar),
      },
    });
  });

  router.post('/logout', (c) => {
    const token = extractSessionToken(c);
    if (token) {
      db.deleteSession(token);
    }
    const client = resolveRequestClientInfo(c);
    clearSessionCookie(c, client.isHttps);
    return c.json({ success: true, message: '已退出登录' });
  });

  router.get('/avatar', (c) => {
    const config = db.getBaseConfig();
    const dataUrl = sanitizeAvatarDataUrl(config?.avatar);
    if (!dataUrl) {
      return c.json({ success: false, message: '未设置头像' }, 404);
    }
    const commaIdx = dataUrl.indexOf(',');
    const meta = dataUrl.slice(5, commaIdx);
    const mimeType = meta.split(';')[0] || 'image/png';
    const buffer = Buffer.from(dataUrl.slice(commaIdx + 1), 'base64');
    return new Response(buffer, {
      status: 200,
      headers: {
        'Content-Type': mimeType,
        'Cache-Control': 'public, max-age=86400',
      },
    });
  });

  router.post('/avatar', requireAuthMiddleware(), async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ success: false, message: '请求格式错误' }, 400);
    }
    const parsed = avatarUploadSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ success: false, message: formatZodError(parsed.error) }, 400);
    }

    if (parsed.data.avatar === null || parsed.data.avatar === '') {
      db.updateBaseConfig({ avatar: null });
      return c.json({ success: true, message: '已恢复默认头像', avatarUrl: null });
    }

    const clean = sanitizeAvatarDataUrl(parsed.data.avatar);
    if (!clean) {
      return c.json({ success: false, message: '头像图片格式不支持或超出大小限制 (最大 1MB)' }, 400);
    }

    db.updateBaseConfig({ avatar: clean });
    return c.json({
      success: true,
      message: '头像已更新',
      avatarUrl: buildAvatarPublicUrl(clean),
    });
  });

  router.put('/credentials', requireAuthMiddleware(), async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ success: false, message: '请求格式错误' }, 400);
    }
    const parsed = updateCredentialsSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ success: false, message: formatZodError(parsed.error) }, 400);
    }

    const config = db.getBaseConfig();
    if (!config) {
      return c.json({ success: false, message: '系统尚未初始化' }, 400);
    }

    const validCurrent = await auth.verifyPassword(parsed.data.currentPassword, config.password);
    if (!validCurrent) {
      return c.json({ success: false, message: '当前密码验证失败' }, 401);
    }

    const patch: { username?: string; password?: string } = {};
    if (parsed.data.newUsername) patch.username = parsed.data.newUsername;
    if (parsed.data.newPassword) patch.password = await auth.hashPassword(parsed.data.newPassword);

    const updated = db.updateBaseConfig(patch);
    const currentUser = c.get('user');
    if (parsed.data.newPassword && currentUser) {
      db.deleteOtherSessions(currentUser.sessionId);
    }
    return c.json({
      success: true,
      message: '账户安全信息已更新',
      user: {
        username: updated?.username || config.username,
        avatarUrl: buildAvatarPublicUrl(updated?.avatar),
      },
    });
  });

  router.get('/session-config', requireAuthMiddleware(), (c) => {
    const config = db.getBaseConfig();
    return c.json({
      success: true,
      data: {
        sessionExpiryHours: config?.session_expiry_hours || DEFAULT_SESSION_EXPIRY_HOURS,
      },
    });
  });

  router.put('/session-config', requireAuthMiddleware(), async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ success: false, message: '请求格式错误' }, 400);
    }
    const parsed = updateSessionExpirySchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ success: false, message: formatZodError(parsed.error) }, 400);
    }
    db.updateBaseConfig({ session_expiry_hours: parsed.data.sessionExpiryHours });
    return c.json({
      success: true,
      message: '会话有效期已保存',
      data: { sessionExpiryHours: parsed.data.sessionExpiryHours },
    });
  });

  return router;
}
