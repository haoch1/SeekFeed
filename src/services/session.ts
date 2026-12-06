import { DatabaseService } from './database';
import type { SessionData, SessionVerification } from '../types';
import { createHash, randomBytes } from 'crypto';
import { logger } from '../utils/logger';

// A management identifier cannot be reused as the bearer credential.
export const sessionManagementId = (sessionId: string): string => createHash('sha256').update('seekfeed-device:' + sessionId).digest('hex');

export class SessionService {
  static readonly TOUCH_THROTTLE_MS = 120_000; // 最多每120秒刷新一次数据库 last_accessed_at
  private static readonly MAX_TOUCH_CACHE_ENTRIES = 1024;
  private static readonly touchCaches = new WeakMap<DatabaseService, Map<string, number>>();
  private readonly SESSION_EXPIRY_HOURS = 24 * 7; // 7天过期
  private readonly MAX_SESSIONS_PER_USER = 5; // 每个用户最多5个活跃session
  
  constructor(private dbService: DatabaseService) {
    // session表现在通过数据库迁移创建，不需要在这里初始化
  }

  private getTouchCache(): Map<string, number> {
    let cache = SessionService.touchCaches.get(this.dbService);
    if (!cache) {
      cache = new Map();
      SessionService.touchCaches.set(this.dbService, cache);
    }
    return cache;
  }

  private recordTouch(sessionId: string, nowMs: number): void {
    const cache = this.getTouchCache();
    if (cache.size >= SessionService.MAX_TOUCH_CACHE_ENTRIES && !cache.has(sessionId)) {
      for (const [id, touchedAt] of cache) {
        if (nowMs - touchedAt >= SessionService.TOUCH_THROTTLE_MS) {
          cache.delete(id);
        }
      }
      if (cache.size >= SessionService.MAX_TOUCH_CACHE_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
    }
    cache.set(sessionId, nowMs);
  }

  /**
   * 清理内存中的 session 活跃写入节流缓存（在批量清空/注销会话时调用）
   */
  static clearTouchCache(dbService: DatabaseService, sessionId?: string): void {
    const cache = SessionService.touchCaches.get(dbService);
    if (!cache) return;
    if (sessionId !== undefined) {
      cache.delete(sessionId);
    } else {
      cache.clear();
    }
  }

  /**
   * 生成安全的session ID
   */
  private generateSessionId(): string {
    // 生成128位随机数，转换为hex字符串
    return randomBytes(16).toString('hex');
  }

  /**
   * 计算过期时间
   */
  private calculateExpiryDate(): string {
    const expiry = new Date();
    expiry.setHours(expiry.getHours() + (this.dbService.getBaseConfig()?.session_expiry_hours || this.SESSION_EXPIRY_HOURS));
    return expiry.toISOString();
  }

  /**
   * 创建新的session
   */
  createSession(
    userId: number, 
    username: string, 
    ipAddress?: string, 
    userAgent?: string
  ): SessionData {
    try {
      // 清理该用户的过期session
      this.cleanupExpiredSessions(userId);
      
      // 检查并限制用户的活跃session数量
      this.limitUserSessions(userId);

      const sessionId = this.generateSessionId();
      const now = new Date().toISOString();
      const expiresAt = this.calculateExpiryDate();

      const sessionData: SessionData = {
        sessionId,
        userId,
        username,
        createdAt: now,
        lastAccessedAt: now,
        expiresAt,
        ipAddress,
        userAgent
      };

      // 插入新session
      const stmt = this.dbService.db.prepare(`
        INSERT INTO sessions (
          session_id, user_id, username, created_at, 
          last_accessed_at, expires_at, ip_address, user_agent
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);

      stmt.run(
        sessionId, userId, username, now, 
        now, expiresAt, ipAddress, userAgent
      );

      this.recordTouch(sessionId, Date.now());

      logger.debug(`创建新session: ${sessionId} for user: ${username}`);
      return sessionData;
    } catch (error) {
      logger.error('创建session失败:', error);
      throw new Error(`创建session失败: ${error}`);
    }
  }

  /**
   * 验证session
   */
  verifySession(sessionId: string, ipAddress?: string): SessionVerification {
    try {
      if (!sessionId || sessionId.trim().length === 0) {
        return { valid: false, message: 'Session ID不能为空' };
      }

      // 查询session
      const stmt = this.dbService.db.prepare(`
        SELECT * FROM sessions 
        WHERE session_id = ? AND julianday(expires_at) > julianday('now')
      `);

      const row = stmt.get(sessionId) as any;
      
      if (!row) {
        this.getTouchCache().delete(sessionId);
        return { valid: false, message: 'Session不存在或已过期' };
      }

      // 可选：检查IP地址是否匹配（增强安全性）
      if (row.ip_address && ipAddress && row.ip_address !== ipAddress) {
        logger.warn(`登录设备的请求 IP 已变化: ${row.ip_address} vs ${ipAddress}`);
        // 可以选择是否严格检查IP，这里仅记录警告
      }

      // 节流更新最后访问时间（每120秒最多写库一次）
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      this.updateLastAccessed(sessionId, nowMs, nowIso);

      const sessionData: SessionData = {
        sessionId: row.session_id,
        userId: row.user_id,
        username: row.username,
        createdAt: row.created_at,
        lastAccessedAt: nowIso, // 使用当前时间
        expiresAt: row.expires_at,
        ipAddress: row.ip_address,
        userAgent: row.user_agent
      };

      return { valid: true, sessionData };
    } catch (error) {
      logger.error('验证session失败:', error);
      return { valid: false, message: `验证session失败: ${error}` };
    }
  }

  /**
   * 更新session的最后访问时间（带120秒内存节流，避免每次读请求触发 SQLite 写入）
   */
  private updateLastAccessed(sessionId: string, nowMs = Date.now(), nowIso = new Date(nowMs).toISOString()): void {
    const cache = this.getTouchCache();
    const lastTouched = cache.get(sessionId);
    if (lastTouched !== undefined && nowMs - lastTouched < SessionService.TOUCH_THROTTLE_MS) {
      return;
    }

    try {
      const stmt = this.dbService.db.prepare(`
        UPDATE sessions 
        SET last_accessed_at = ? 
        WHERE session_id = ?
      `);
      stmt.run(nowIso, sessionId);
      this.recordTouch(sessionId, nowMs);
    } catch (error) {
      logger.error('更新session访问时间失败:', error);
    }
  }

  /**
   * 刷新session（延长过期时间）
   */
  refreshSession(sessionId: string): SessionVerification {
    try {
      const verification = this.verifySession(sessionId);
      if (!verification.valid || !verification.sessionData) {
        return verification;
      }

      const newExpiresAt = this.calculateExpiryDate();
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      
      const stmt = this.dbService.db.prepare(`
        UPDATE sessions 
        SET expires_at = ?, last_accessed_at = ?
        WHERE session_id = ?
      `);
      
      stmt.run(newExpiresAt, nowIso, sessionId);
      this.recordTouch(sessionId, nowMs);

      // 返回更新后的session数据
      verification.sessionData.expiresAt = newExpiresAt;
      verification.sessionData.lastAccessedAt = nowIso;

      logger.debug(`刷新session: ${sessionId}`);
      return verification;
    } catch (error) {
      logger.error('刷新session失败:', error);
      return { valid: false, message: `刷新session失败: ${error}` };
    }
  }

  /**
   * 销毁指定session
   */
  destroySession(sessionId: string): boolean {
    try {
      this.getTouchCache().delete(sessionId);
      const stmt = this.dbService.db.prepare(`
        DELETE FROM sessions WHERE session_id = ?
      `);
      
      const result = stmt.run(sessionId);
      const destroyed = result.changes > 0;
      
      if (destroyed) {
        logger.debug(`销毁session: ${sessionId}`);
      }
      
      return destroyed;
    } catch (error) {
      logger.error('销毁session失败:', error);
      return false;
    }
  }

  /**
   * 销毁用户的所有session（登出所有设备）
   */
  destroyAllUserSessions(userId: number): number {
    try {
      const stmt = this.dbService.db.prepare(`
        DELETE FROM sessions WHERE user_id = ? RETURNING session_id
      `);
      
      const deleted = stmt.all(userId) as Array<{ session_id: string }>;
      const cache = this.getTouchCache();
      for (const row of deleted) {
        cache.delete(row.session_id);
      }
      const destroyedCount = deleted.length;
      
      logger.debug(`销毁用户 ${userId} 的 ${destroyedCount} 个session`);
      return destroyedCount;
    } catch (error) {
      logger.error('销毁用户session失败:', error);
      return 0;
    }
  }

  /**
   * 清理过期的session
   */
  cleanupExpiredSessions(userId?: number): number {
    try {
      let sql = `DELETE FROM sessions WHERE julianday(expires_at) <= julianday('now')`;
      const params: any[] = [];
      
      if (userId) {
        sql += ` AND user_id = ?`;
        params.push(userId);
      }
      sql += ` RETURNING session_id`;
      
      const stmt = this.dbService.db.prepare(sql);
      const deleted = stmt.all(...params) as Array<{ session_id: string }>;
      const cache = this.getTouchCache();
      for (const row of deleted) {
        cache.delete(row.session_id);
      }
      const cleanedCount = deleted.length;
      
      if (cleanedCount > 0) {
        logger.debug(`清理了 ${cleanedCount} 个过期session`);
      }
      
      return cleanedCount;
    } catch (error) {
      logger.error('清理过期session失败:', error);
      return 0;
    }
  }

  /**
   * 限制用户的活跃session数量
   */
  private limitUserSessions(userId: number): void {
    try {
      // 获取用户当前活跃session数量
      const countStmt = this.dbService.db.prepare(`
        SELECT COUNT(*) as count FROM sessions 
        WHERE user_id = ? AND julianday(expires_at) > julianday('now')
      `);
      
      const { count } = countStmt.get(userId) as { count: number };
      
      if (count >= this.MAX_SESSIONS_PER_USER) {
        // 删除最旧的session
        const deleteStmt = this.dbService.db.prepare(`
          DELETE FROM sessions 
          WHERE session_id IN (
            SELECT session_id FROM sessions WHERE user_id = ?
            ORDER BY julianday(last_accessed_at) ASC, rowid ASC LIMIT ?
          )
          RETURNING session_id
        `);
        
        const toDelete = count - this.MAX_SESSIONS_PER_USER + 1;
        const deleted = deleteStmt.all(userId, toDelete) as Array<{ session_id: string }>;
        const cache = this.getTouchCache();
        for (const row of deleted) {
          cache.delete(row.session_id);
        }
        
        logger.debug(`用户 ${userId} session数量超限，删除了 ${deleted.length} 个旧session`);
      }
    } catch (error) {
      logger.error('限制用户session数量失败:', error);
    }
  }

  /**
   * 获取用户的活跃session列表
   */
  getUserSessions(userId: number): SessionData[] {
    try {
      const stmt = this.dbService.db.prepare(`
        SELECT * FROM sessions 
        WHERE user_id = ? AND julianday(expires_at) > julianday('now')
        ORDER BY julianday(last_accessed_at) DESC, rowid DESC
      `);
      
      const rows = stmt.all(userId) as any[];
      
      return rows.map(row => ({
        sessionId: row.session_id,
        userId: row.user_id,
        username: row.username,
        createdAt: row.created_at,
        lastAccessedAt: row.last_accessed_at,
        expiresAt: row.expires_at,
        ipAddress: row.ip_address,
        userAgent: row.user_agent
      }));
    } catch (error) {
      logger.error('获取用户session列表失败:', error);
      return [];
    }
  }

  /**
   * 获取session统计信息
   */
  getSessionStats(): { 
    totalSessions: number; 
    activeSessions: number; 
    expiredSessions: number; 
  } {
    try {
      const row = this.dbService.db.prepare(`
        SELECT
          COUNT(*) AS totalSessions,
          COALESCE(SUM(CASE WHEN julianday(expires_at) > julianday('now') THEN 1 ELSE 0 END), 0) AS activeSessions
        FROM sessions
      `).get() as { totalSessions: number; activeSessions: number };

      const totalSessions = row?.totalSessions || 0;
      const activeSessions = row?.activeSessions || 0;
      const expiredSessions = totalSessions - activeSessions;

      return { totalSessions, activeSessions, expiredSessions };
    } catch (error) {
      logger.error('获取session统计信息失败:', error);
      return { totalSessions: 0, activeSessions: 0, expiredSessions: 0 };
    }
  }
}
