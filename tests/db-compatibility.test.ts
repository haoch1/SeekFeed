import { describe, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { configureDatabasePragmas } from '../src/database/migrate';
import { SeekFeedDB } from '../src/core/db';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'src', 'database', 'migrations');

describe('SQLite Legacy Schema Compatibility & v2 Performance Indexes', () => {
  test('migrates 001..020 DB to 021 without losing existing data or settings and uses expression indexes', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-compat-'));
    const dbPath = path.join(tmpDir, 'legacy.db');

    try {
      const legacyDb = new Database(dbPath, { create: true });
      configureDatabasePragmas(legacyDb);
      legacyDb.exec(`
        CREATE TABLE IF NOT EXISTS migrations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          filename TEXT NOT NULL UNIQUE,
          executed_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
      `);

      const legacyFiles = fs
        .readdirSync(MIGRATIONS_DIR)
        .filter((f) => f.endsWith('.sql') && !f.startsWith('021_'))
        .sort();

      for (const file of legacyFiles) {
        const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
        if (sql.trim()) legacyDb.exec(sql);
        legacyDb.query('INSERT INTO migrations (filename) VALUES (?)').run(file);
      }

      // 插入真实历史配置、订阅词、帖子与旧格式会话
      const legacyHash = await Bun.password.hash('oldpass123', { algorithm: 'bcrypt', cost: 10 });
      legacyDb
        .query(
          `INSERT INTO base_config
           (username, password, bot_token, chat_id, bound_user_username, rss_url, rss_interval_seconds, rss_proxy, telegram_mode, session_expiry_hours)
           VALUES ('legacy_admin', ?, '123456:ABCDEF_ghijklmnopqrstuvwxyz', '987654321', 'alice', 'https://rss.nodeseek.com/', 45, 'http://127.0.0.1:7890', 'polling', 72)`
        )
        .run(legacyHash);

      legacyDb
        .query(
          `INSERT INTO keywords_sub (keyword1, keyword2, creator, category, enabled, exclude_keywords)
           VALUES ('DMIT', 'LAX', NULL, 'trade', 1, '已出')`
        )
        .run();

      legacyDb
        .query(
          `INSERT INTO posts (post_id, title, memo, category, creator, push_status, sub_id, pub_date, push_date, match_dismissed)
           VALUES (10001, 'DMIT LAX Pro', '出货一台', 'trade', 'seller1', 3, 1, '2026-11-20T10:00:00.000Z', '2026-11-20T10:01:00.000Z', 0)`
        )
        .run();

      legacyDb
        .query(
          `INSERT INTO sessions (session_id, user_id, username, created_at, last_accessed_at, expires_at)
           VALUES ('expired_legacy', 1, 'legacy_admin', '2020-01-01 00:00:00', '2020-01-01 00:00:00', '2020-01-02 00:00:00')`
        )
        .run();

      legacyDb
        .query(
          `INSERT INTO sessions (session_id, user_id, username, created_at, last_accessed_at, expires_at)
           VALUES ('active_legacy', 1, 'legacy_admin', '2025-01-01 00:00:00', '2025-01-01 00:00:00', '2099-01-01 00:00:00')`
        )
        .run();

      legacyDb.close();

      // 用 v2 SeekFeedDB 打开并自动升级 020
      const v2 = new SeekFeedDB(dbPath);
      expect(v2.isInitialized()).toBe(true);
      const cfg = v2.getBaseConfig();
      expect(cfg?.username).toBe('legacy_admin');
      expect(cfg?.rss_interval_seconds).toBe(45);
      expect(cfg?.telegram_mode).toBe('polling');

      const subs = v2.getAllKeywordSubs();
      expect(subs.length).toBe(1);
      expect(subs[0].keyword1).toBe('DMIT');
      expect(subs[0].exclude_keywords).toBe('已出');

      const posts = v2.getPostsWithPagination({ page: 1, limit: 10 });
      expect(posts.total).toBe(1);
      expect(posts.posts[0].keywords).toEqual(['DMIT', 'LAX']);

      // 校验过期旧格式会话被清理，活跃会话保留
      expect(v2.getValidSession('expired_legacy')).toBeNull();
      expect(v2.getValidSession('active_legacy')?.username).toBe('legacy_admin');

      // 校验 020 与 021 索引均存在且查询计划命中表达索引
      expect(
        v2.raw.query("SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_posts_publication_time'").get()
      ).not.toBeNull();
      const plan = v2.raw
        .query('EXPLAIN QUERY PLAN SELECT * FROM posts ORDER BY julianday(pub_date) DESC, post_id DESC LIMIT 30')
        .all() as Array<{ detail: string }>;
      expect(plan.some((r) => r.detail.includes('idx_posts_pub_jd'))).toBe(true);

      // 模拟 reset-user 清空账号：旧帖子与订阅词仍完好无损，仅账号恢复未初始化状态
      v2.raw.query("UPDATE base_config SET username = '', password = '', avatar = NULL").run();
      v2.bumpConfigVersion();
      expect(v2.isInitialized()).toBe(false);
      const newHash = await Bun.password.hash('newpass999', { algorithm: 'bcrypt', cost: 10 });
      v2.initializeAdmin('fresh_admin', newHash);
      expect(v2.isInitialized()).toBe(true);
      expect(v2.getAllKeywordSubs().length).toBe(1);
      expect(v2.getBaseConfig()?.rss_proxy).toBe('http://127.0.0.1:7890');

      v2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
