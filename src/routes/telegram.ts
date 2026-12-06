import { Hono } from 'hono';
import { requireAuthMiddleware } from '../core/auth';
import type { SeekFeedDB } from '../core/db';
import type { TelegramService, TelegramUpdate } from '../core/telegram';
import type { AppVariables } from '../core/types';
import { formatZodError, telegramTokenSchema } from '../core/validation';

export function createTelegramRoutes(db: SeekFeedDB, telegram: TelegramService): Hono<{ Variables: AppVariables }> {
  const router = new Hono<{ Variables: AppVariables }>();

  router.post('/webhook', async (c) => {
    const secretHeader = c.req.header('x-telegram-bot-api-secret-token');
    if (!telegram.verifyWebhookSecretHeader(secretHeader)) {
      return c.json({ success: false, message: 'Webhook 签名验证失败' }, 401);
    }

    let update: TelegramUpdate;
    try {
      update = (await c.req.json()) as TelegramUpdate;
    } catch {
      return c.json({ success: false, message: '无效的更新载荷' }, 400);
    }

    await telegram.handleUpdate(update);
    return c.json({ ok: true });
  });

  router.use('/status', requireAuthMiddleware());
  router.use('/verify', requireAuthMiddleware());
  router.use('/setup-webhook', requireAuthMiddleware());
  router.use('/setup-polling', requireAuthMiddleware());
  router.use('/disable', requireAuthMiddleware());
  router.use('/test-push', requireAuthMiddleware());

  router.get('/status', (c) => {
    const cfg = db.getBaseConfig();
    const urlObj = new URL(c.req.url);
    return c.json({
      success: true,
      data: {
        telegram_mode: cfg?.telegram_mode || 'disabled',
        has_bot_token: Boolean(cfg?.bot_token),
        polling_active: telegram.isPolling(),
        chat_id: cfg?.chat_id || '',
        bound_user_name: cfg?.bound_user_name || '',
        bound_user_username: cfg?.bound_user_username || '',
        stop_push: Boolean(cfg?.stop_push),
        only_title: Boolean(cfg?.only_title),
        suggested_webhook_url: `${urlObj.origin}/telegram/webhook`,
      },
    });
  });

  router.post('/verify', async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ success: false, message: '请求格式错误' }, 400);
    }
    const tokenInput = (body as { bot_token?: string })?.bot_token?.trim() || db.getBaseConfig()?.bot_token || '';
    const parsed = telegramTokenSchema.safeParse({ bot_token: tokenInput });
    if (!parsed.success) {
      return c.json({ success: false, message: formatZodError(parsed.error) }, 400);
    }

    const res = await telegram.verifyBotToken(parsed.data.bot_token);
    if (!res.ok) {
      return c.json({ success: false, message: res.error || 'Bot 验证失败' }, 400);
    }
    return c.json({
      success: true,
      message: `Bot 连接正常 (@${res.botUsername})`,
      data: { botUsername: res.botUsername, botName: res.botName },
    });
  });

  router.post('/setup-webhook', async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ success: false, message: '请求格式错误' }, 400);
    }
    const payload = body as { bot_token?: string; webhook_url?: string };
    const tokenInput = payload.bot_token?.trim() || db.getBaseConfig()?.bot_token || '';
    const parsed = telegramTokenSchema.safeParse({
      bot_token: tokenInput,
      webhook_url: payload.webhook_url,
    });
    if (!parsed.success || !parsed.data.webhook_url) {
      return c.json(
        { success: false, message: parsed.success ? '请填写有效的 Webhook URL' : formatZodError(parsed.error) },
        400
      );
    }

    const res = await telegram.configureWebhook(parsed.data.bot_token, parsed.data.webhook_url);
    if (!res.ok) {
      return c.json({ success: false, message: res.message }, 400);
    }
    return c.json({ success: true, message: res.message });
  });

  router.post('/setup-polling', async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      body = {};
    }
    const tokenInput = (body as { bot_token?: string })?.bot_token?.trim() || db.getBaseConfig()?.bot_token || '';
    const parsed = telegramTokenSchema.safeParse({ bot_token: tokenInput });
    if (!parsed.success) {
      return c.json({ success: false, message: formatZodError(parsed.error) }, 400);
    }

    const res = await telegram.configurePolling(parsed.data.bot_token);
    if (!res.ok) {
      return c.json({ success: false, message: res.message }, 400);
    }
    return c.json({ success: true, message: res.message });
  });

  router.post('/disable', async (c) => {
    await telegram.disableTelegram();
    return c.json({ success: true, message: 'Telegram Bot 已停用' });
  });

  router.post('/test-push', async (c) => {
    const cfg = db.getBaseConfig();
    if (!cfg?.bot_token || !cfg?.chat_id) {
      return c.json({ success: false, message: '请先填写并保存 Bot Token 与 Chat ID' }, 400);
    }
    const res = await telegram.sendMessage(
      cfg.bot_token,
      cfg.chat_id,
      `<b>SeekFeed 测试推送</b>\n通道连通正常 · 当前模式：<code>${cfg.telegram_mode}</code>`
    );
    if (!res.ok) {
      return c.json({ success: false, message: res.error || '测试消息发送失败' }, 400);
    }
    return c.json({ success: true, message: '测试消息已发送至 Telegram' });
  });

  return router;
}
