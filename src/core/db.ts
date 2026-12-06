import { Database } from 'bun:sqlite';
import { applyMigrations, openAndMigrateDatabase } from '../database/migrate';
import { CADENCE, getDatabasePath } from './config';
import { logger } from './logger';
import { buildSqlSearchPredicate } from './search';
import type {
  BaseConfig,
  CollectionRun,
  ComprehensiveStats,
  KeywordSub,
  Post,
  PostListFilter,
  PostWithSub,
  RSSItem,
  SessionRecord,
} from './types';

interface CacheEntry<T> {
  version: string;
  expiresAt: number;
  value: T;
}

function normalizeIsoDate(raw?: string | null): string {
  if (!raw) return new Date().toISOString();
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

function extractKeywordsFromSubRow(row: PostWithSub): string[] | undefined {
  const kws = [row.sub_keyword1, row.sub_keyword2, row.sub_keyword3].filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0
  );
  if (kws.length > 0) return kws;
  if (row.sub_creator) return [`作者:${row.sub_creator}`];
  if (row.sub_category) return [`分类:${row.sub_category}`];
  return undefined;
}

export class SeekFeedDB {
  readonly raw: Database;
  private postsVersion = 0;
  private subsVersion = 0;
  private configVersion = 0;
  private runsVersion = 0;
  private cache = new Map<string, CacheEntry<unknown>>();
  private sessionTouchMemory = new Map<string, number>();

  constructor(dbPathOrInstance: string | Database = getDatabasePath()) {
    if (typeof dbPathOrInstance === 'string') {
      this.raw = openAndMigrateDatabase(dbPathOrInstance);
    } else {
      this.raw = dbPathOrInstance;
      applyMigrations(this.raw);
    }
  }

  close(): void {
    this.cache.clear();
    this.sessionTouchMemory.clear();
    this.raw.close();
  }

  bumpPostsVersion(): void {
    this.postsVersion++;
  }

  bumpSubsVersion(): void {
    this.subsVersion++;
  }

  bumpConfigVersion(): void {
    this.configVersion++;
  }

  bumpRunsVersion(): void {
    this.runsVersion++;
  }

  getDataVersionSnapshot(): { posts: number; subs: number; config: number; runs: number } {
    return {
      posts: this.postsVersion,
      subs: this.subsVersion,
      config: this.configVersion,
      runs: this.runsVersion,
    };
  }

  private getCached<T>(key: string, version: string): T | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (entry.version !== version || Date.now() >= entry.expiresAt) {
      this.cache.delete(key);
      return null;
    }
    return entry.value as T;
  }

  private setCached<T>(key: string, version: string, value: T, ttlMs: number): T {
    if (this.cache.size > 256) {
      this.cache.clear();
    }
    this.cache.set(key, { version, value, expiresAt: Date.now() + ttlMs });
    return value;
  }

  // ===================== BaseConfig & Auth Init =====================

  getBaseConfig(): BaseConfig | null {
    const version = String(this.configVersion);
    const cached = this.getCached<BaseConfig | null>('base_config', version);
    if (cached !== null) return cached;
    const row = this.raw.query('SELECT * FROM base_config ORDER BY id ASC LIMIT 1').get() as BaseConfig | null;
    if (row) {
      this.setCached('base_config', version, row, 60_000);
    }
    return row;
  }

  isInitialized(): boolean {
    const row = this.getBaseConfig();
    return Boolean(row && row.username && row.username.trim().length > 0 && row.password && row.password.length > 0);
  }

  initializeAdmin(username: string, passwordHash: string): BaseConfig {
    const result = this.raw.transaction(() => {
      const existing = this.raw.query('SELECT id FROM base_config ORDER BY id ASC LIMIT 1').get() as { id: number } | null;
      if (existing) {
        return this.raw
          .query(
            `UPDATE base_config
             SET username = ?, password = ?, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?
             RETURNING *`
          )
          .get(username, passwordHash, existing.id) as BaseConfig;
      }
      return this.raw
        .query(
          `INSERT INTO base_config (username, password, bot_token, chat_id, bound_user_name, bound_user_username, stop_push, only_title)
           VALUES (?, ?, NULL, '', '', '', 0, 0)
           RETURNING *`
        )
        .get(username, passwordHash) as BaseConfig;
    })();
    this.configVersion++;
    return result;
  }

  updateBaseConfig(patch: Partial<Omit<BaseConfig, 'id' | 'created_at' | 'updated_at'>>): BaseConfig | null {
    const allowed: Array<keyof typeof patch> = [
      'username',
      'password',
      'bot_token',
      'chat_id',
      'bound_user_name',
      'bound_user_username',
      'stop_push',
      'only_title',
      'rss_url',
      'rss_interval_seconds',
      'rss_proxy',
      'telegram_mode',
      'session_expiry_hours',
      'avatar',
    ];

    let existing = this.raw.query('SELECT id FROM base_config ORDER BY id ASC LIMIT 1').get() as { id: number } | null;
    if (!existing) {
      existing = this.raw
        .query(
          `INSERT INTO base_config (username, password, bot_token, chat_id, bound_user_name, bound_user_username, stop_push, only_title)
           VALUES ('', '', NULL, '', '', '', 0, 0)
           RETURNING id`
        )
        .get() as { id: number };
      this.configVersion++;
    }

    const sets: string[] = [];
    const values: unknown[] = [];
    for (const key of allowed) {
      if (patch[key] !== undefined) {
        sets.push(`${key} = ?`);
        values.push(patch[key]);
      }
    }

    if (sets.length === 0) {
      return this.getBaseConfig();
    }

    sets.push('updated_at = CURRENT_TIMESTAMP');
    values.push(existing.id);
    const updated = this.raw
      .query(`UPDATE base_config SET ${sets.join(', ')} WHERE id = ? RETURNING *`)
      .get(...(values as [string])) as BaseConfig | null;
    this.configVersion++;
    return updated;
  }

  // ===================== Sessions =====================

  createSession(input: {
    sessionId: string;
    userId: number;
    username: string;
    expiresAt: string;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): SessionRecord {
    const nowIso = new Date().toISOString();
    const record = this.raw
      .query(
        `INSERT INTO sessions (session_id, user_id, username, created_at, last_accessed_at, expires_at, ip_address, user_agent)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING *`
      )
      .get(
        input.sessionId,
        input.userId,
        input.username,
        nowIso,
        nowIso,
        input.expiresAt,
        input.ipAddress ?? null,
        input.userAgent ?? null
      ) as SessionRecord;

    this.sessionTouchMemory.set(input.sessionId, Date.now());
    this.cleanupExpiredSessions();
    return record;
  }

  getValidSession(sessionId: string, expiryHours?: number): SessionRecord | null {
    const session = this.raw.query('SELECT * FROM sessions WHERE session_id = ?').get(sessionId) as SessionRecord | null;
    if (!session) {
      this.sessionTouchMemory.delete(sessionId);
      return null;
    }

    const nowMs = Date.now();
    const expiresMs = new Date(session.expires_at).getTime();
    if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
      this.deleteSession(sessionId);
      return null;
    }

    const lastTouch = this.sessionTouchMemory.get(sessionId) ?? 0;
    if (nowMs - lastTouch >= CADENCE.sessionTouchThrottleMs) {
      const hours = expiryHours && expiryHours > 0 ? expiryHours : 168;
      const nowIso = new Date(nowMs).toISOString();
      const nextExpiresIso = new Date(nowMs + hours * 3600_000).toISOString();
      this.raw
        .query('UPDATE sessions SET last_accessed_at = ?, expires_at = ? WHERE session_id = ?')
        .run(nowIso, nextExpiresIso, sessionId);
      this.sessionTouchMemory.set(sessionId, nowMs);
      session.last_accessed_at = nowIso;
      session.expires_at = nextExpiresIso;
    }

    return session;
  }

  deleteSession(sessionId: string): boolean {
    this.sessionTouchMemory.delete(sessionId);
    const res = this.raw.query('DELETE FROM sessions WHERE session_id = ?').run(sessionId);
    return res.changes > 0;
  }

  deleteAllSessions(): number {
    this.sessionTouchMemory.clear();
    return this.raw.query('DELETE FROM sessions').run().changes;
  }

  deleteOtherSessions(keepSessionId: string): number {
    for (const key of this.sessionTouchMemory.keys()) {
      if (key !== keepSessionId) {
        this.sessionTouchMemory.delete(key);
      }
    }
    return this.raw.query('DELETE FROM sessions WHERE session_id != ?').run(keepSessionId).changes;
  }

  cleanupExpiredSessions(): number {
    const nowIso = new Date().toISOString();
    const res = this.raw.query('DELETE FROM sessions WHERE julianday(expires_at) <= julianday(?)').run(nowIso);
    if (this.sessionTouchMemory.size > 1000) {
      this.sessionTouchMemory.clear();
    }
    return res.changes;
  }

  // ===================== Posts =====================

  createPost(post: Omit<Post, 'id' | 'created_at' | 'match_dismissed'> & { match_dismissed?: number }): Post {
    const row = this.raw
      .query(
        `INSERT INTO posts (post_id, title, memo, category, creator, push_status, sub_id, pub_date, push_date, match_dismissed)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING *`
      )
      .get(
        post.post_id,
        post.title,
        post.memo,
        post.category,
        post.creator,
        post.push_status,
        post.sub_id ?? null,
        normalizeIsoDate(post.pub_date),
        post.push_date ?? null,
        post.match_dismissed ?? 0
      ) as Post;
    this.postsVersion++;
    return row;
  }

  batchCreatePosts(posts: Array<Omit<Post, 'id' | 'created_at' | 'match_dismissed'>>): number {
    if (posts.length === 0) return 0;
    const stmt = this.raw.query(
      `INSERT INTO posts (post_id, title, memo, category, creator, push_status, sub_id, pub_date, push_date)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM posts WHERE post_id = ?)`
    );
    const inserted = this.raw.transaction((rows: Array<Omit<Post, 'id' | 'created_at' | 'match_dismissed'>>) => {
      let count = 0;
      for (const p of rows) {
        const res = stmt.run(
          p.post_id,
          p.title,
          p.memo,
          p.category,
          p.creator,
          p.push_status,
          p.sub_id ?? null,
          normalizeIsoDate(p.pub_date),
          p.push_date ?? null,
          p.post_id
        );
        count += res.changes;
      }
      return count;
    })(posts);
    if (inserted > 0) this.postsVersion++;
    return inserted;
  }

  getPostByPostId(postId: number): Post | null {
    return this.raw.query('SELECT * FROM posts WHERE post_id = ? LIMIT 1').get(postId) as Post | null;
  }

  getPostsByPostIds(postIds: number[]): Map<number, Post> {
    const map = new Map<number, Post>();
    if (postIds.length === 0) return map;
    const placeholders = postIds.map(() => '?').join(',');
    const rows = this.raw.query(`SELECT * FROM posts WHERE post_id IN (${placeholders})`).all(...postIds) as Post[];
    for (const row of rows) {
      map.set(row.post_id, row);
    }
    return map;
  }

  syncRSSPosts(items: RSSItem[], options: { hasSubscriptions: boolean }): { inserted: number; updated: number } {
    if (items.length === 0) return { inserted: 0, updated: 0 };

    const existingMap = this.getPostsByPostIds(items.map((item) => item.postId));
    const insertStmt = this.raw.query(
      `INSERT INTO posts (post_id, title, memo, category, creator, push_status, sub_id, pub_date, push_date)
       SELECT ?, ?, ?, ?, ?, 0, NULL, ?, NULL
       WHERE NOT EXISTS (SELECT 1 FROM posts WHERE post_id = ?)`
    );
    const updateStmt = this.raw.query(
      `UPDATE posts
       SET title = ?, memo = ?, category = ?, creator = ?, push_status = ?, sub_id = ?
       WHERE post_id = ?`
    );

    const summary = this.raw.transaction(() => {
      let inserted = 0;
      let updated = 0;
      for (const item of items) {
        const existing = existingMap.get(item.postId);
        if (!existing) {
          const res = insertStmt.run(
            item.postId,
            item.title,
            item.memo,
            item.category,
            item.creator,
            normalizeIsoDate(item.pubDate),
            item.postId
          );
          inserted += res.changes;
          continue;
        }

        const contentChanged =
          existing.title !== item.title ||
          existing.memo !== item.memo ||
          existing.category !== item.category ||
          existing.creator !== item.creator;

        if (!contentChanged) continue;

        let nextPushStatus = existing.push_status;
        let nextSubId = existing.sub_id;
        if (options.hasSubscriptions && existing.push_status === 2 && existing.match_dismissed === 0) {
          nextPushStatus = 0;
          nextSubId = null;
        }

        const res = updateStmt.run(
          item.title,
          item.memo,
          item.category,
          item.creator,
          nextPushStatus,
          nextSubId,
          item.postId
        );
        updated += res.changes;
      }
      return { inserted, updated };
    })();

    if (summary.inserted > 0 || summary.updated > 0) {
      this.postsVersion++;
    }
    return summary;
  }

  getUnpushedPosts(): Post[] {
    return this.raw
      .query(
        `SELECT * FROM posts
         WHERE push_status IN (0, 1) AND match_dismissed = 0
         ORDER BY julianday(pub_date) ASC, id ASC`
      )
      .all() as Post[];
  }

  getRecentPosts(limit = 10): Post[] {
    return this.raw
      .query('SELECT * FROM posts ORDER BY julianday(pub_date) DESC, post_id DESC LIMIT ?')
      .all(limit) as Post[];
  }

  updatePostPushStatus(postId: number, pushStatus: number, subId?: number | null, pushDate?: string | null): void {
    this.raw
      .query('UPDATE posts SET push_status = ?, sub_id = ?, push_date = ? WHERE post_id = ?')
      .run(pushStatus, subId ?? null, pushDate ?? null, postId);
    this.postsVersion++;
  }

  markPostsMatchStatusBatch(
    updates: Array<{ postId: number; pushStatus: number; subId: number | null; pushDate?: string | null }>
  ): void {
    if (updates.length === 0) return;
    const stmt = this.raw.query('UPDATE posts SET push_status = ?, sub_id = ?, push_date = ? WHERE post_id = ?');
    this.raw.transaction(() => {
      for (const u of updates) {
        stmt.run(u.pushStatus, u.subId, u.pushDate ?? null, u.postId);
      }
    })();
    this.postsVersion++;
  }

  dismissMatchedPost(postId: number): boolean {
    const res = this.raw
      .query('UPDATE posts SET match_dismissed = 1 WHERE post_id = ? AND push_status IN (1, 3)')
      .run(postId);
    if (res.changes > 0) {
      this.postsVersion++;
      return true;
    }
    return false;
  }

  getPostsWithPagination(filter: PostListFilter = {}): {
    posts: PostWithSub[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  } {
    const page = Math.max(1, Math.trunc(filter.page ?? 1));
    const limit = Math.max(1, Math.min(100, Math.trunc(filter.limit ?? 30)));
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (
      filter.pushStatusIn?.some((s) => s === 1 || s === 3) ||
      filter.pushStatus === 1 ||
      filter.pushStatus === 3 ||
      filter.subId !== undefined
    ) {
      conditions.push('p.match_dismissed = 0');
    }

    if (filter.pushStatus !== undefined) {
      conditions.push('p.push_status = ?');
      params.push(filter.pushStatus);
    } else if (filter.pushStatusIn && filter.pushStatusIn.length > 0) {
      const ph = filter.pushStatusIn.map(() => '?').join(',');
      conditions.push(`p.push_status IN (${ph})`);
      params.push(...filter.pushStatusIn);
    }

    if (filter.pushStatusNot !== undefined) {
      conditions.push('p.push_status != ?');
      params.push(filter.pushStatusNot);
    }

    if (filter.creator) {
      conditions.push('p.creator = ?');
      params.push(filter.creator);
    }

    if (filter.category) {
      const cats = filter.category
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      if (cats.length === 1) {
        conditions.push('p.category = ?');
        params.push(cats[0]);
      } else if (cats.length > 1) {
        const ph = cats.map(() => '?').join(',');
        conditions.push(`p.category IN (${ph})`);
        params.push(...cats);
      }
    }

    if (filter.subId !== undefined) {
      conditions.push('p.sub_id = ?');
      params.push(filter.subId);
    }

    if (filter.search) {
      const searchPred = buildSqlSearchPredicate(filter.search, filter.searchMode ?? 'contains', 'p');
      if (searchPred) {
        conditions.push(searchPred.sql);
        params.push(...searchPred.params);
      }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const totalRow = this.raw
      .query(`SELECT COUNT(*) AS total FROM posts p ${whereClause}`)
      .get(...params) as { total: number };
    const total = totalRow?.total ?? 0;

    const rows = this.raw
      .query(
        `SELECT p.*,
                s.keyword1 AS sub_keyword1,
                s.keyword2 AS sub_keyword2,
                s.keyword3 AS sub_keyword3,
                s.creator AS sub_creator,
                s.category AS sub_category,
                s.exclude_keywords AS sub_exclude_keywords
         FROM posts p
         LEFT JOIN keywords_sub s ON p.sub_id = s.id
         ${whereClause}
         ORDER BY julianday(p.pub_date) DESC, p.post_id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as PostWithSub[];

    const posts = rows.map((row) => ({
      ...row,
      keywords: extractKeywordsFromSubRow(row),
    }));

    return {
      posts,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  getComprehensiveStats(): ComprehensiveStats {
    const todayUtc = new Date();
    todayUtc.setUTCHours(0, 0, 0, 0);
    const dayKey = todayUtc.toISOString().slice(0, 10);
    const todayStartIso = todayUtc.toISOString();
    const todayStartSql = todayStartIso.replace('T', ' ').slice(0, 19);
    const cacheVersion = `${this.postsVersion}:${this.subsVersion}:${dayKey}`;

    const cached = this.getCached<ComprehensiveStats>('comprehensive_stats', cacheVersion);
    if (cached) return cached;

    try {
      const counts = this.raw
        .query(
          `SELECT
             COUNT(*) AS total_posts,
             COALESCE(SUM(CASE WHEN push_status = 3 THEN 1 ELSE 0 END), 0) AS pushed_posts,
             COALESCE(SUM(CASE WHEN push_status = 1 THEN 1 ELSE 0 END), 0) AS matched_not_pushed,
             COALESCE(SUM(CASE WHEN push_status IN (1, 3) AND match_dismissed = 0 THEN 1 ELSE 0 END), 0) AS visible_matched_posts
           FROM posts`
        )
        .get() as {
          total_posts: number;
          pushed_posts: number;
          matched_not_pushed: number;
          visible_matched_posts: number;
        };

      const todayPostsRow = this.raw
        .query('SELECT COUNT(*) AS count FROM posts WHERE julianday(pub_date) >= julianday(?)')
        .get(todayStartSql) as { count: number };

      const todayPushedRow = this.raw
        .query('SELECT COUNT(*) AS count FROM posts WHERE push_status = 3 AND julianday(push_date) >= julianday(?)')
        .get(todayStartSql) as { count: number };

      const subsRow = this.raw.query('SELECT COUNT(*) AS count FROM keywords_sub').get() as { count: number };
      const lastUpdateRow = this.raw
        .query('SELECT created_at AS last_update FROM posts ORDER BY id DESC LIMIT 1')
        .get() as { last_update: string } | null;

      const result: ComprehensiveStats = {
        total_posts: counts?.total_posts ?? 0,
        visible_matched_posts: counts?.visible_matched_posts ?? 0,
        pushed_posts: counts?.pushed_posts ?? 0,
        matched_not_pushed: counts?.matched_not_pushed ?? 0,
        total_subscriptions: subsRow?.count ?? 0,
        today_pushed: todayPushedRow?.count ?? 0,
        today_posts: todayPostsRow?.count ?? 0,
        last_update: lastUpdateRow?.last_update ?? null,
      };
      return this.setCached('comprehensive_stats', cacheVersion, result, 60_000);
    } catch (err) {
      logger.error('获取综合统计失败:', err);
      return {
        total_posts: 0,
        visible_matched_posts: 0,
        pushed_posts: 0,
        matched_not_pushed: 0,
        total_subscriptions: 0,
        today_pushed: 0,
        today_posts: 0,
        last_update: null,
      };
    }
  }

  getTodayMatchedCount(): number {
    const todayUtc = new Date();
    todayUtc.setUTCHours(0, 0, 0, 0);
    const todayStartSql = todayUtc.toISOString().replace('T', ' ').slice(0, 19);
    const row = this.raw
      .query('SELECT COUNT(*) AS count FROM posts WHERE push_status IN (1, 3) AND julianday(pub_date) >= julianday(?)')
      .get(todayStartSql) as { count: number };
    return row?.count ?? 0;
  }

  getAllPostsByKeyword(keyword: string, limit = 100): Post[] {
    const escaped = `%${keyword.replace(/[\\%_]/g, '\\$&')}%`;
    return this.raw
      .query(
        `SELECT * FROM posts
         WHERE title LIKE ? ESCAPE '\\' OR memo LIKE ? ESCAPE '\\'
         ORDER BY julianday(pub_date) DESC, post_id DESC
         LIMIT ?`
      )
      .all(escaped, escaped, limit) as Post[];
  }

  // ===================== Keyword Subscriptions =====================

  getAllKeywordSubs(): KeywordSub[] {
    const version = String(this.subsVersion);
    const cached = this.getCached<KeywordSub[]>('all_subs', version);
    if (cached) return cached;
    const rows = this.raw.query('SELECT * FROM keywords_sub ORDER BY id DESC').all() as KeywordSub[];
    return this.setCached('all_subs', version, rows, 300_000);
  }

  getEnabledKeywordSubs(): KeywordSub[] {
    return this.getAllKeywordSubs().filter((s) => s.enabled !== 0);
  }

  getKeywordSubById(id: number): KeywordSub | null {
    return this.raw.query('SELECT * FROM keywords_sub WHERE id = ?').get(id) as KeywordSub | null;
  }

  createKeywordSub(sub: {
    keyword1?: string | null;
    keyword2?: string | null;
    keyword3?: string | null;
    creator?: string | null;
    category?: string | null;
    enabled?: number;
    exclude_keywords?: string;
  }): KeywordSub {
    const row = this.raw
      .query(
        `INSERT INTO keywords_sub (keyword1, keyword2, keyword3, creator, category, enabled, exclude_keywords)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         RETURNING *`
      )
      .get(
        sub.keyword1 || null,
        sub.keyword2 || null,
        sub.keyword3 || null,
        sub.creator || null,
        sub.category || null,
        sub.enabled ?? 1,
        sub.exclude_keywords ?? ''
      ) as KeywordSub;
    this.subsVersion++;
    return row;
  }

  updateKeywordSub(
    id: number,
    patch: Partial<{
      keyword1: string | null;
      keyword2: string | null;
      keyword3: string | null;
      creator: string | null;
      category: string | null;
      enabled: number;
      exclude_keywords: string;
    }>
  ): KeywordSub | null {
    const updates: string[] = [];
    const values: Array<string | number | null> = [];

    if (patch.keyword1 !== undefined) {
      updates.push('keyword1 = ?');
      values.push(patch.keyword1 || null);
    }
    if (patch.keyword2 !== undefined) {
      updates.push('keyword2 = ?');
      values.push(patch.keyword2 || null);
    }
    if (patch.keyword3 !== undefined) {
      updates.push('keyword3 = ?');
      values.push(patch.keyword3 || null);
    }
    if (patch.creator !== undefined) {
      updates.push('creator = ?');
      values.push(patch.creator || null);
    }
    if (patch.category !== undefined) {
      updates.push('category = ?');
      values.push(patch.category || null);
    }
    if (patch.enabled !== undefined) {
      updates.push('enabled = ?');
      values.push(patch.enabled ? 1 : 0);
    }
    if (patch.exclude_keywords !== undefined) {
      updates.push('exclude_keywords = ?');
      values.push(patch.exclude_keywords ?? '');
    }

    if (updates.length === 0) return this.getKeywordSubById(id);

    updates.push('updated_at = CURRENT_TIMESTAMP');
    values.push(id);
    const updated = this.raw
      .query(`UPDATE keywords_sub SET ${updates.join(', ')} WHERE id = ? RETURNING *`)
      .get(...values) as KeywordSub | null;
    if (updated) this.subsVersion++;
    return updated;
  }

  deleteKeywordSub(id: number): boolean {
    const res = this.raw.query('DELETE FROM keywords_sub WHERE id = ?').run(id);
    if (res.changes > 0) {
      this.subsVersion++;
      return true;
    }
    return false;
  }

  // ===================== Collection Runs & Quality Insights =====================

  recordCollectionRun(run: {
    source: string;
    started_at: string;
    duration_ms: number;
    status: 'ok' | 'not_modified' | 'error';
    received: number;
    accepted: number;
    inserted: number;
    updated: number;
    invalid: number;
    pages: number;
    error_code?: string | null;
    http_status?: number | null;
  }): CollectionRun {
    const row = this.raw
      .query(
        `INSERT INTO collection_runs
         (source, started_at, duration_ms, status, received, accepted, inserted, updated, invalid, pages, error_code, http_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING *`
      )
      .get(
        run.source,
        run.started_at,
        Math.max(0, Math.round(run.duration_ms)),
        run.status,
        run.received,
        run.accepted,
        run.inserted,
        run.updated,
        run.invalid,
        run.pages,
        run.error_code ?? null,
        run.http_status ?? null
      ) as CollectionRun;
    this.runsVersion++;
    return row;
  }

  getCollectionQualityInsights(): {
    latestRun: CollectionRun | null;
    windows: {
      last24h: {
        totalRuns: number;
        okRuns: number;
        notModifiedRuns: number;
        errorRuns: number;
        successRate: number;
        avgDurationMs: number;
        totalReceived: number;
        totalAccepted: number;
        totalInserted: number;
        totalUpdated: number;
        totalInvalid: number;
      };
      last7d: {
        totalRuns: number;
        okRuns: number;
        notModifiedRuns: number;
        errorRuns: number;
        successRate: number;
        avgDurationMs: number;
        totalInserted: number;
        totalUpdated: number;
      };
    };
    recentRuns: CollectionRun[];
  } {
    const version = String(this.runsVersion);
    const cached = this.getCached<ReturnType<SeekFeedDB['getCollectionQualityInsights']>>('collection_insights', version);
    if (cached) return cached;

    const nowMs = Date.now();
    const h24Iso = new Date(nowMs - 24 * 3600_000).toISOString();
    const d7Iso = new Date(nowMs - 7 * 86400_000).toISOString();

    const summarize = (sinceIso: string) =>
      this.raw
        .query(
          `SELECT
             COUNT(*) AS totalRuns,
             COALESCE(SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END), 0) AS okRuns,
             COALESCE(SUM(CASE WHEN status = 'not_modified' THEN 1 ELSE 0 END), 0) AS notModifiedRuns,
             COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS errorRuns,
             COALESCE(AVG(duration_ms), 0) AS avgDurationMs,
             COALESCE(SUM(received), 0) AS totalReceived,
             COALESCE(SUM(accepted), 0) AS totalAccepted,
             COALESCE(SUM(inserted), 0) AS totalInserted,
             COALESCE(SUM(updated), 0) AS totalUpdated,
             COALESCE(SUM(invalid), 0) AS totalInvalid
           FROM collection_runs
           WHERE started_at >= ?`
        )
        .get(sinceIso) as {
          totalRuns: number;
          okRuns: number;
          notModifiedRuns: number;
          errorRuns: number;
          avgDurationMs: number;
          totalReceived: number;
          totalAccepted: number;
          totalInserted: number;
          totalUpdated: number;
          totalInvalid: number;
        };

    const s24 = summarize(h24Iso);
    const s7d = summarize(d7Iso);
    const recentRuns = this.raw
      .query('SELECT * FROM collection_runs ORDER BY started_at DESC, id DESC LIMIT 12')
      .all() as CollectionRun[];

    const calcRate = (ok: number, nm: number, total: number) =>
      total === 0 ? 100 : Math.round(((ok + nm) / total) * 1000) / 10;

    const result = {
      latestRun: recentRuns[0] ?? null,
      windows: {
        last24h: {
          ...s24,
          avgDurationMs: Math.round(s24.avgDurationMs),
          successRate: calcRate(s24.okRuns, s24.notModifiedRuns, s24.totalRuns),
        },
        last7d: {
          totalRuns: s7d.totalRuns,
          okRuns: s7d.okRuns,
          notModifiedRuns: s7d.notModifiedRuns,
          errorRuns: s7d.errorRuns,
          avgDurationMs: Math.round(s7d.avgDurationMs),
          totalInserted: s7d.totalInserted,
          totalUpdated: s7d.totalUpdated,
          successRate: calcRate(s7d.okRuns, s7d.notModifiedRuns, s7d.totalRuns),
        },
      },
      recentRuns,
    };

    return this.setCached('collection_insights', version, result, 30_000);
  }
}

let defaultDbInstance: SeekFeedDB | null = null;

export function getDB(): SeekFeedDB {
  if (!defaultDbInstance) {
    defaultDbInstance = new SeekFeedDB(getDatabasePath());
  }
  return defaultDbInstance;
}

export function resetDBSingleton(): void {
  if (defaultDbInstance) {
    defaultDbInstance.close();
    defaultDbInstance = null;
  }
}
