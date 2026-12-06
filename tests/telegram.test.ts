import { describe, expect, test } from 'bun:test';
import { deriveWebhookSecret } from '../src/core/auth';
import { SeekFeedDB } from '../src/core/db';
import { TelegramService } from '../src/core/telegram';

describe('Zero-Dependency Telegram Client, Webhook Auth, Commands & Push Dedup', () => {
  test('verifies webhook HMAC secret, handles all commands, and deduplicates concurrent pushes', async () => {
    const db = new SeekFeedDB(':memory:');
    const botToken = '123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ1234';
    db.updateBaseConfig({
      bot_token: botToken,
      chat_id: '777888',
      bound_user_username: 'owner',
      telegram_mode: 'webhook',
    });

    const sentCalls: Array<{ method: string; body: Record<string, unknown> }> = [];
    const mockFetcher = async (url: string, init?: RequestInit) => {
      const method = url.split('/').pop() || '';
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      sentCalls.push({ method, body });
      if (method === 'sendMessage') {
        await Bun.sleep(15);
      }
      return new Response(JSON.stringify({ ok: true, result: { message_id: 1, username: 'seekfeed_bot' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const tg = new TelegramService(db, mockFetcher);

    // Webhook 验签校验
    expect(tg.verifyWebhookSecretHeader(undefined)).toBe(false);
    expect(tg.verifyWebhookSecretHeader('wrong-secret')).toBe(false);
    expect(tg.verifyWebhookSecretHeader(deriveWebhookSecret(botToken))).toBe(true);

    // /sub 创建订阅
    await tg.handleUpdate({
      update_id: 1,
      message: { message_id: 10, text: '/sub 瓦工 GIA', chat: { id: 777888, type: 'private' }, from: { id: 1, username: 'owner' } },
    });
    expect(db.getAllKeywordSubs().length).toBe(1);

    // /stop 暂停 & /resume 恢复
    await tg.handleUpdate({
      update_id: 2,
      message: { message_id: 11, text: '/stop', chat: { id: 777888, type: 'private' } },
    });
    expect(db.getBaseConfig()?.stop_push).toBe(1);

    await tg.handleUpdate({
      update_id: 3,
      message: { message_id: 12, text: '/resume', chat: { id: 777888, type: 'private' } },
    });
    expect(db.getBaseConfig()?.stop_push).toBe(0);

    // 未授权访客禁止操作 /sub
    await tg.handleUpdate({
      update_id: 4,
      message: { message_id: 13, text: '/sub hack', chat: { id: 999999, type: 'private' }, from: { id: 2, username: 'stranger' } },
    });
    expect(db.getAllKeywordSubs().length).toBe(1);

    // 并发 pushPost 去重：同时调用两次只会真正发一次请求
    const post = db.createPost({
      post_id: 88001,
      title: '瓦工 GIA DC6 补货',
      memo: '测速正常',
      category: 'info',
      creator: 'alice',
      push_status: 1,
      sub_id: 1,
      pub_date: new Date().toISOString(),
      push_date: null,
    });

    const beforeCount = sentCalls.filter((c) => c.method === 'sendMessage').length;
    const [r1, r2] = await Promise.all([tg.pushPost(post, null), tg.pushPost(post, null)]);
    expect([r1, r2].filter(Boolean).length).toBe(1);
    const afterCount = sentCalls.filter((c) => c.method === 'sendMessage').length;
    expect(afterCount - beforeCount).toBe(1);
    expect(db.getPostByPostId(88001)?.push_status).toBe(3);

    // 管理员强制重推允许触发
    const forceRes = await tg.pushPost(post, null, { force: true });
    expect(forceRes).toBe(true);

    // ack 回调忽略命中
    await tg.handleUpdate({
      update_id: 5,
      callback_query: {
        id: 'cb1',
        data: 'ack:88001',
        from: { id: 1, username: 'owner' },
        message: { message_id: 20, chat: { id: 777888 } },
      },
    });
    expect(db.getPostByPostId(88001)?.match_dismissed).toBe(1);

    db.close();
  });
});
