import { describe, expect, test } from 'bun:test';
import { AuthService, sanitizeAvatarDataUrl } from '../src/core/auth';
import { SeekFeedDB } from '../src/core/db';

describe('Authentication, Sessions & Avatar Security', () => {
  test('supports init, bcrypt $2a$ verification, rate limit, credential update, and session isolation', async () => {
    const db = new SeekFeedDB(':memory:');
    const auth = new AuthService(db);

    expect(db.isInitialized()).toBe(false);
    const initRes = await auth.initializeSystem('admin', 'secret123');
    expect(initRes.success).toBe(true);
    expect(db.isInitialized()).toBe(true);

    // 校验 bcryptjs 常见的 $2a$ 历史前缀兼容性
    const nativeHash = await auth.hashPassword('compatPass!');
    const legacyPrefixHash = nativeHash.replace(/^\$2[by]\$/, '$2a$');
    expect(await auth.verifyPassword('compatPass!', legacyPrefixHash)).toBe(true);

    // 登录成功创建第二个会话
    const login1 = await auth.login('admin', 'secret123', { ip: '10.0.0.1', userAgent: 'UA1' });
    const login2 = await auth.login('admin', 'secret123', { ip: '10.0.0.2', userAgent: 'UA2' });
    expect(login1.success).toBe(true);
    expect(login2.success).toBe(true);
    expect(auth.resolveUserFromToken(login1.sessionId)?.username).toBe('admin');
    expect(auth.resolveUserFromToken(login2.sessionId)?.username).toBe('admin');

    // 修改密码后撤销其他会话，仅保留当前会话
    db.updateBaseConfig({ password: await auth.hashPassword('newSecret123') });
    db.deleteOtherSessions(login1.sessionId!);
    expect(auth.resolveUserFromToken(login1.sessionId)).not.toBeNull();
    expect(auth.resolveUserFromToken(login2.sessionId)).toBeNull();

    // 频率限制拦截连续错误登录
    for (let i = 0; i < 8; i++) {
      const fail = await auth.login('admin', 'wrong', { ip: '192.168.1.99' });
      expect(fail.statusCode).toBe(401);
    }
    const locked = await auth.login('admin', 'secret123', { ip: '192.168.1.99' });
    expect(locked.success).toBe(false);
    expect(locked.statusCode).toBe(429);

    db.close();
  });

  test('strictly sanitizes uploaded avatars', () => {
    const validPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    expect(sanitizeAvatarDataUrl(validPng)).toBe(validPng);
    expect(sanitizeAvatarDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull();
    expect(sanitizeAvatarDataUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeAvatarDataUrl('   ')).toBeNull();
  });
});
