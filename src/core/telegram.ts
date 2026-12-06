import { deriveWebhookSecret, verifyWebhookSecret } from './auth';
import { CADENCE, getCategoryLabel } from './config';
import type { SeekFeedDB } from './db';
import { logger } from './logger';
import type { KeywordSub, Post } from './types';

export type TelegramFetcher = (input: string, init?: RequestInit) => Promise<Response>;

export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    text?: string;
    chat: { id: number; type: string };
    from?: { id: number; username?: string; first_name?: string; last_name?: string };
  };
  callback_query?: {
    id: string;
    data?: string;
    from: { id: number; username?: string; first_name?: string };
    message?: { message_id: number; chat: { id: number } };
  };
}

export function escapeTelegramHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatRuleMatchedLabel(sub: KeywordSub | null): string {
  if (!sub) return '订阅规则';
  const kws = [sub.keyword1, sub.keyword2, sub.keyword3].filter((v): v is string => Boolean(v && v.trim()));
  if (kws.length > 0) return kws.join(' + ');
  if (sub.creator) return `作者:${sub.creator}`;
  if (sub.category) return `分类:${sub.category}`;
  return `规则 #${sub.id}`;
}

export function formatPostTelegramHtml(post: Post, sub: KeywordSub | null): string {
  const url = `https://www.nodeseek.com/post-${post.post_id}-1`;
  const title = escapeTelegramHtml(post.title);
  const category = escapeTelegramHtml(getCategoryLabel(post.category));
  const creator = escapeTelegramHtml(post.creator);
  const matched = escapeTelegramHtml(formatRuleMatchedLabel(sub));
  const memoClean = post.memo ? escapeTelegramHtml(post.memo.slice(0, 240)) : '';

  const lines = [
    `<b>${title}</b>`,
    `分类：${category} · 作者：${creator}`,
    `命中：<code>${matched}</code>`,
  ];
  if (memoClean) {
    lines.push('', memoClean + (post.memo.length > 240 ? '…' : ''));
  }
  lines.push('', `<a href="${url}">打开原帖</a>`);
  return lines.join('\n');
}

export class TelegramService {
  private inFlightPushes = new Set<number>();
  private pollingAbort: AbortController | null = null;
  private pollingRunning = false;
  private updateOffset = 0;

  constructor(
    private db: SeekFeedDB,
    private fetcher: TelegramFetcher = (url, init) => fetch(url, init)
  ) {}

  private async apiCall<T = unknown>(
    botToken: string,
    method: string,
    body?: Record<string, unknown>,
    signal?: AbortSignal
  ): Promise<{ ok: boolean; result?: T; description?: string; error_code?: number }> {
    const url = `https://api.telegram.org/bot${botToken}/${method}`;
    const res = await this.fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : '{}',
      signal: signal ?? AbortSignal.timeout(15_000),
    });
    return (await res.json()) as { ok: boolean; result?: T; description?: string; error_code?: number };
  }

  async verifyBotToken(botToken: string): Promise<{ ok: boolean; botUsername?: string; botName?: string; error?: string }> {
    try {
      const res = await this.apiCall<{ id: number; username: string; first_name: string }>(botToken, 'getMe');
      if (!res.ok || !res.result) {
        return { ok: false, error: res.description || '无法验证 Bot Token' };
      }
      return {
        ok: true,
        botUsername: res.result.username,
        botName: res.result.first_name,
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : '网络请求失败' };
    }
  }

  async sendMessage(
    botToken: string,
    chatId: string | number,
    text: string,
    extra: Record<string, unknown> = {}
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await this.apiCall(botToken, 'sendMessage', {
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...extra,
      });
      if (!res.ok) return { ok: false, error: res.description || '发送失败' };
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : '发送消息异常' };
    }
  }

  async pushPost(post: Post, sub: KeywordSub | null, options?: { force?: boolean }): Promise<boolean> {
    const config = this.db.getBaseConfig();
    if (!config || config.stop_push === 1 || !config.bot_token || !config.chat_id || config.telegram_mode === 'disabled') {
      return false;
    }

    if (this.inFlightPushes.has(post.post_id)) {
      return false;
    }

    const latest = this.db.getPostByPostId(post.post_id);
    if (!latest) {
      return false;
    }
    if (!options?.force && (latest.push_status === 3 || latest.match_dismissed === 1)) {
      return false;
    }

    this.inFlightPushes.add(post.post_id);
    try {
      const html = formatPostTelegramHtml(latest, sub);
      const url = `https://www.nodeseek.com/post-${latest.post_id}-1`;
      const sent = await this.sendMessage(config.bot_token, config.chat_id, html, {
        reply_markup: {
          inline_keyboard: [[{ text: '打开原帖', url }, { text: '忽略命中', callback_data: `ack:${latest.post_id}` }]],
        },
      });
      if (!sent.ok) {
        logger.warn(`Telegram 推送失败 (#${latest.post_id}): ${sent.error}`);
        return false;
      }
      this.db.updatePostPushStatus(latest.post_id, 3, latest.sub_id, new Date().toISOString());
      return true;
    } finally {
      this.inFlightPushes.delete(post.post_id);
    }
  }

  async configureWebhook(botToken: string, webhookUrl: string): Promise<{ ok: boolean; message: string }> {
    this.stopPolling();
    const secretToken = deriveWebhookSecret(botToken);
    try {
      const res = await this.apiCall(botToken, 'setWebhook', {
        url: webhookUrl,
        secret_token: secretToken,
        allowed_updates: ['message', 'callback_query'],
      });
      if (!res.ok) {
        return { ok: false, message: res.description || '设置 Webhook 失败' };
      }
      await this.registerBotCommands(botToken);
      this.db.updateBaseConfig({ bot_token: botToken, telegram_mode: 'webhook' });
      return { ok: true, message: 'Webhook 已启用并完成绑定' };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Webhook 配置异常' };
    }
  }

  async configurePolling(botToken: string): Promise<{ ok: boolean; message: string }> {
    const verification = await this.verifyBotToken(botToken);
    if (!verification.ok) {
      return { ok: false, message: verification.error || 'Bot Token 无效' };
    }
    try {
      await this.apiCall(botToken, 'deleteWebhook', { drop_pending_updates: false });
    } catch (err) {
      logger.warn('切换轮询前删除 Webhook 失败（忽略继续）:', err);
    }
    await this.registerBotCommands(botToken);
    this.db.updateBaseConfig({ bot_token: botToken, telegram_mode: 'polling' });
    this.startPolling();
    return { ok: true, message: `长轮询模式已启动 (@${verification.botUsername || 'bot'})` };
  }

  async disableTelegram(): Promise<void> {
    this.stopPolling();
    const config = this.db.getBaseConfig();
    if (config?.bot_token) {
      try {
        await this.apiCall(config.bot_token, 'deleteWebhook', { drop_pending_updates: false });
      } catch {
        // 忽略远端清理异常
      }
    }
    this.db.updateBaseConfig({ telegram_mode: 'disabled' });
  }

  async registerBotCommands(botToken: string): Promise<void> {
    try {
      await this.apiCall(botToken, 'setMyCommands', {
        commands: [
          { command: 'start', description: '绑定状态与快捷入口' },
          { command: 'status', description: '查看监控与推送状态' },
          { command: 'recent', description: '查看最新抓取帖子' },
          { command: 'sub', description: '新增关键词订阅' },
          { command: 'list', description: '查看全部订阅规则' },
          { command: 'toggle', description: '启用或暂停指定规则' },
          { command: 'del', description: '删除指定订阅规则' },
          { command: 'search', description: '检索历史帖子' },
          { command: 'stop', description: '暂停推送通知' },
          { command: 'resume', description: '恢复推送通知' },
          { command: 'help', description: '查看全部命令说明' },
        ],
      });
    } catch (err) {
      logger.debug('设置 Telegram 命令列表失败:', err);
    }
  }

  verifyWebhookSecretHeader(headerVal: string | undefined): boolean {
    const config = this.db.getBaseConfig();
    return verifyWebhookSecret(headerVal, config?.bot_token);
  }

  private isAuthorizedUser(chatId: number, username?: string): boolean {
    const config = this.db.getBaseConfig();
    if (!config) return false;
    if (config.chat_id && String(chatId) === String(config.chat_id).trim()) {
      return true;
    }
    if (config.bound_user_username && username) {
      const cleanBound = config.bound_user_username.replace(/^@/, '').trim().toLowerCase();
      return cleanBound.length > 0 && cleanBound === username.toLowerCase();
    }
    return false;
  }

  async handleUpdate(update: TelegramUpdate): Promise<void> {
    const config = this.db.getBaseConfig();
    if (!config?.bot_token) return;
    const token = config.bot_token;

    if (update.callback_query) {
      const cq = update.callback_query;
      const chatId = cq.message?.chat.id;
      const data = cq.data || '';
      if (!chatId || !this.isAuthorizedUser(chatId, cq.from.username)) {
        await this.apiCall(token, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: '未授权操作',
          show_alert: true,
        });
        return;
      }

      if (data.startsWith('ack:')) {
        const postId = Number.parseInt(data.slice(4), 10);
        if (postId > 0) this.db.dismissMatchedPost(postId);
        await this.apiCall(token, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: '已忽略该条命中通知',
        });
        return;
      }

      if (data.startsWith('hot:')) {
        await this.apiCall(token, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: '热榜功能已下线',
        });
        return;
      }

      if (data.startsWith('toggle:')) {
        const subId = Number.parseInt(data.slice(7), 10);
        const sub = this.db.getKeywordSubById(subId);
        if (sub) {
          const next = sub.enabled ? 0 : 1;
          this.db.updateKeywordSub(subId, { enabled: next });
          await this.apiCall(token, 'answerCallbackQuery', {
            callback_query_id: cq.id,
            text: next ? `已启用规则 #${subId}` : `已暂停规则 #${subId}`,
          });
        }
        return;
      }

      await this.apiCall(token, 'answerCallbackQuery', { callback_query_id: cq.id });
      return;
    }

    const msg = update.message;
    if (!msg?.text) return;

    const text = msg.text.trim();
    if (!text.startsWith('/')) return;

    const spaceIdx = text.indexOf(' ');
    const rawCmd = (spaceIdx >= 0 ? text.slice(0, spaceIdx) : text).split('@')[0].toLowerCase();
    const argsStr = spaceIdx >= 0 ? text.slice(spaceIdx + 1).trim() : '';
    const chatId = msg.chat.id;
    const username = msg.from?.username;

    if (rawCmd === '/start') {
      const bound = this.isAuthorizedUser(chatId, username);
      const reply = bound
        ? `<b>SeekFeed 机器人已绑定</b>\n当前推送状态：${config.stop_push ? '已暂停' : '运行中'}\n发送 /help 查看全部命令。`
        : `<b>SeekFeed 通知助手</b>\n您的 Chat ID：<code>${chatId}</code>\n请前往控制台「设置 → Telegram」填入上方 Chat ID 完成绑定。`;
      await this.sendMessage(token, chatId, reply);
      return;
    }

    if (rawCmd === '/help') {
      await this.sendMessage(
        token,
        chatId,
        [
          '<b>SeekFeed 命令速查</b>',
          '/status - 运行与推送统计',
          '/recent [条数] - 查看最新收录帖子',
          '/sub 关键词1 [关键词2] [关键词3] - 添加订阅',
          '/list - 列出全部订阅规则',
          '/toggle &lt;id&gt; - 启停订阅规则',
          '/del &lt;id&gt; - 删除订阅规则',
          '/search &lt;关键词&gt; - 搜索已收录帖子',
          '/stop | /resume - 暂停 / 恢复推送',
        ].join('\n')
      );
      return;
    }

    if (!this.isAuthorizedUser(chatId, username)) {
      await this.sendMessage(token, chatId, `⛔ 未授权操作，您的 Chat ID 为 <code>${chatId}</code>。`);
      return;
    }

    switch (rawCmd) {
      case '/status': {
        const stats = this.db.getComprehensiveStats();
        await this.sendMessage(
          token,
          chatId,
          [
            '<b>SeekFeed 运行状态</b>',
            `收录总数：${stats.total_posts}（今日 +${stats.today_posts}）`,
            `可见命中：${stats.visible_matched_posts} · 待推送：${stats.matched_not_pushed}`,
            `累计推送：${stats.pushed_posts}（今日 +${stats.today_pushed}）`,
            `订阅规则：${stats.total_subscriptions} 条`,
            `推送开关：${config.stop_push ? '已暂停' : '开启'} · 模式：${config.telegram_mode}`,
          ].join('\n')
        );
        break;
      }

      case '/recent': {
        const count = Math.max(1, Math.min(10, Number.parseInt(argsStr || '5', 10) || 5));
        const posts = this.db.getRecentPosts(count);
        if (posts.length === 0) {
          await this.sendMessage(token, chatId, '暂无已收录帖子。');
          return;
        }
        const lines = posts.map(
          (p, i) =>
            `${i + 1}. <a href="https://www.nodeseek.com/post-${p.post_id}-1">${escapeTelegramHtml(p.title)}</a>\n   [${escapeTelegramHtml(getCategoryLabel(p.category))}] @${escapeTelegramHtml(p.creator)}`
        );
        await this.sendMessage(token, chatId, `<b>最新 ${posts.length} 条帖子</b>\n\n${lines.join('\n\n')}`);
        break;
      }

      case '/sub': {
        const tokens = argsStr.split(/\s+/).filter(Boolean).slice(0, 3);
        if (tokens.length === 0) {
          await this.sendMessage(token, chatId, '用法：<code>/sub 关键词1 [关键词2] [关键词3]</code>');
          return;
        }
        const created = this.db.createKeywordSub({
          keyword1: tokens[0] ?? null,
          keyword2: tokens[1] ?? null,
          keyword3: tokens[2] ?? null,
          enabled: 1,
          exclude_keywords: '',
        });
        await this.sendMessage(
          token,
          chatId,
          `✅ 已添加订阅 #${created.id}：<code>${escapeTelegramHtml(tokens.join(' + '))}</code>`
        );
        break;
      }

      case '/list': {
        const subs = this.db.getAllKeywordSubs();
        if (subs.length === 0) {
          await this.sendMessage(token, chatId, '当前暂无订阅规则，使用 /sub 添加。');
          return;
        }
        const lines = subs.slice(0, 30).map((s) => {
          const state = s.enabled ? '🟢' : '⚪️';
          const label = formatRuleMatchedLabel(s);
          const extra = [
            s.creator ? `作者:${s.creator}` : '',
            s.category ? `分类:${s.category}` : '',
            s.exclude_keywords ? `屏蔽:${s.exclude_keywords}` : '',
          ]
            .filter(Boolean)
            .join(' · ');
          return `${state} <b>#${s.id}</b> ${escapeTelegramHtml(label)}${extra ? ` (${escapeTelegramHtml(extra)})` : ''}`;
        });
        await this.sendMessage(token, chatId, `<b>订阅规则 (${subs.length})</b>\n\n${lines.join('\n')}`);
        break;
      }

      case '/toggle': {
        const id = Number.parseInt(argsStr, 10);
        const sub = id > 0 ? this.db.getKeywordSubById(id) : null;
        if (!sub) {
          await this.sendMessage(token, chatId, '用法：<code>/toggle &lt;规则ID&gt;</code>，未找到对应规则。');
          return;
        }
        const next = sub.enabled ? 0 : 1;
        this.db.updateKeywordSub(id, { enabled: next });
        await this.sendMessage(token, chatId, `规则 #${id} 已${next ? '启用' : '暂停'}。`);
        break;
      }

      case '/del': {
        const id = Number.parseInt(argsStr, 10);
        if (!id || !this.db.deleteKeywordSub(id)) {
          await this.sendMessage(token, chatId, '用法：<code>/del &lt;规则ID&gt;</code>，未找到对应规则。');
          return;
        }
        await this.sendMessage(token, chatId, `🗑 已删除订阅规则 #${id}。`);
        break;
      }

      case '/search': {
        if (!argsStr) {
          await this.sendMessage(token, chatId, '用法：<code>/search &lt;关键词&gt;</code>');
          return;
        }
        const res = this.db.getPostsWithPagination({ search: argsStr, page: 1, limit: 5 });
        if (res.posts.length === 0) {
          await this.sendMessage(token, chatId, `未找到包含「${escapeTelegramHtml(argsStr)}」的帖子。`);
          return;
        }
        const lines = res.posts.map(
          (p, i) =>
            `${i + 1}. <a href="https://www.nodeseek.com/post-${p.post_id}-1">${escapeTelegramHtml(p.title)}</a>`
        );
        await this.sendMessage(
          token,
          chatId,
          `<b>搜索「${escapeTelegramHtml(argsStr)}」命中 ${res.total} 条</b>\n\n${lines.join('\n')}`
        );
        break;
      }

      case '/stop': {
        this.db.updateBaseConfig({ stop_push: 1 });
        await this.sendMessage(token, chatId, '⏸ 已暂停自动推送（发送 /resume 恢复）。');
        break;
      }

      case '/resume': {
        this.db.updateBaseConfig({ stop_push: 0 });
        await this.sendMessage(token, chatId, '▶️ 已恢复自动推送。');
        break;
      }

      default:
        await this.sendMessage(token, chatId, '未知命令，发送 /help 查看可用命令。');
    }
  }

  startPolling(): void {
    if (this.pollingRunning) return;
    const config = this.db.getBaseConfig();
    if (!config?.bot_token || config.telegram_mode !== 'polling') return;

    this.pollingRunning = true;
    const ac = new AbortController();
    this.pollingAbort = ac;

    void this.pollingLoop(ac.signal);
  }

  stopPolling(): void {
    if (this.pollingAbort) {
      this.pollingAbort.abort();
      this.pollingAbort = null;
    }
    this.pollingRunning = false;
  }

  isPolling(): boolean {
    return this.pollingRunning;
  }

  autoResumeIfConfigured(): void {
    const config = this.db.getBaseConfig();
    if (config?.telegram_mode === 'polling' && config.bot_token) {
      logger.info('检测到上次配置为 Telegram 长轮询模式，正在自动恢复...');
      this.startPolling();
    }
  }

  private async pollingLoop(signal: AbortSignal): Promise<void> {
    let errorDelayMs = 2000;
    while (!signal.aborted) {
      const config = this.db.getBaseConfig();
      if (!config?.bot_token || config.telegram_mode !== 'polling') {
        break;
      }
      try {
        const res = await this.apiCall<TelegramUpdate[]>(
          config.bot_token,
          'getUpdates',
          {
            offset: this.updateOffset,
            timeout: CADENCE.pollingTimeoutSeconds,
            allowed_updates: ['message', 'callback_query'],
          },
          signal
        );
        if (res.ok && Array.isArray(res.result)) {
          errorDelayMs = 2000;
          for (const upd of res.result) {
            this.updateOffset = Math.max(this.updateOffset, upd.update_id + 1);
            await this.handleUpdate(upd);
          }
        } else {
          logger.warn('Telegram getUpdates 返回非 OK:', res.description);
          await Bun.sleep(errorDelayMs);
          errorDelayMs = Math.min(30_000, errorDelayMs * 2);
        }
      } catch (err) {
        if (signal.aborted) break;
        logger.debug('Telegram 长轮询重试中:', err instanceof Error ? err.message : String(err));
        await Bun.sleep(errorDelayMs);
        errorDelayMs = Math.min(30_000, errorDelayMs * 2);
      }
    }
    this.pollingRunning = false;
  }
}
