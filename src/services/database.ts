import type { Database } from 'bun:sqlite';
import { createDatabaseConnection } from '../config/database';
import cadence from '../config/cadence.json';
import type { BaseConfig, Post, KeywordSub } from '../types';
import { logger } from '../utils/logger';
import { getAnalytics } from './analytics';
import { getKeywordAnalytics } from './keywordAnalytics';
import { createFuzzyPostSearch } from '../utils/postSearch';
import { CollectionInsights } from './collectionInsights';

export class DatabaseService {
  private static instance: DatabaseService | undefined;
  private queryCache: Map<string, { data: any; timestamp: number; ttl: number }>;
  private readonly CACHE_TTL = 60000; // 1分钟缓存


  getCollectionInsights() { return new CollectionInsights(this.db); }

  syncRSSPosts(posts: import('../types').ParsedPost[]) {
    const result = this.getCollectionInsights().sync(posts, this.getAllKeywordSubs().length > 0);
    if (result.new || result.updated) this.clearCacheByPattern('posts');
    return result;
  }

  constructor(private db: Database) {
    this.queryCache = new Map();
  }

  getAnalytics(days: number, offset: number, category = '') {
    const key = this.getCacheKey('getSubscriptionsAnalytics', [days, offset, category]);
    const cached = this.getFromCache<ReturnType<typeof getAnalytics>>(key);
    if (cached) return cached;
    const data = this.db.transaction(() => getAnalytics(this.db, days, offset, new Date(), category))();
    this.setCache(key, data, 60000);
    return data;
  }

  getKeywordAnalytics(terms: string[], date: string, offset: number, scope: 'title' | 'content') {
    // Queries are user-selected; do not grow the shared cache with arbitrary terms.
    return this.db.transaction(() => getKeywordAnalytics(this.db, terms, date, offset, scope))();
  }

  // 静态工厂方法
  static create(): DatabaseService {
    return this.instance ??= new DatabaseService(createDatabaseConnection());
  }

  // 缓存助手方法
  private getCacheKey(method: string, params: any[]): string {
    return `${method}:${JSON.stringify(params)}`;
  }

  private getFromCache<T>(key: string): T | null {
    const cached = this.queryCache.get(key);
    if (cached && Date.now() - cached.timestamp < cached.ttl) {
      return cached.data as T;
    }
    this.queryCache.delete(key);
    return null;
  }

  private setCache(key: string, data: any, ttl: number = this.CACHE_TTL): void {
    // Arbitrary date/category combinations must not grow a long-lived server.
    const now = Date.now();
    if (this.queryCache.size >= 128) {
      for (const [cachedKey, entry] of this.queryCache) if (now - entry.timestamp >= entry.ttl) this.queryCache.delete(cachedKey);
      if (this.queryCache.size >= 128 && !this.queryCache.has(key)) this.queryCache.delete(this.queryCache.keys().next().value!);
    }
    this.queryCache.set(key, {
      data,
      timestamp: Date.now(),
      ttl
    });
  }

  private clearCacheByPattern(pattern: string): void {
    const normalized = pattern.toLowerCase();
    // All post-derived counters and charts must change together after a write.
    const postWrite = normalized === 'posts' || normalized === 'stats';
    const keysToDelete: string[] = [];
    this.queryCache.forEach((_, key) => {
      if (key.toLowerCase().includes(normalized) ||
          (postWrite &&
            !key.startsWith('getBaseConfig:') &&
            !key.startsWith('getAllKeywordSubs:') &&
            !key.startsWith('getSubscriptionsCount:'))) {
        keysToDelete.push(key);
      }
    });
    keysToDelete.forEach(key => this.queryCache.delete(key));
  }

  private getTodayUtcStart(): string {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    return today.toISOString();
  }

  /**
   * 检查数据库表是否存在
   */
  checkTablesExist(): boolean {
    try {
      // 检查主要表是否存在
      const tables = ['base_config', 'posts', 'keywords_sub'];
      
      for (const table of tables) {
        const result = this.db.query(`
          SELECT name FROM sqlite_master 
          WHERE type='table' AND name=?
        `).get(table);
        
        if (!result) {
          return false;
        }
      }
      
      return true;
    } catch (error) {
      logger.error('检查数据库表存在性失败:', error);
      return false;
    }
  }

  // 基础配置相关操作
  getBaseConfig(): BaseConfig | null {
    const cacheKey = this.getCacheKey('getBaseConfig', []);
    const cached = this.getFromCache<BaseConfig | null>(cacheKey);
    if (cached !== null) return cached;

    const result = this.db.query('SELECT * FROM base_config LIMIT 1').get() as BaseConfig | null;
    
    // 缓存120秒，配置变化不频繁
    this.setCache(cacheKey, result, 120000);
    return result;
  }

  createBaseConfig(config: Omit<BaseConfig, 'id' | 'created_at' | 'updated_at'>): BaseConfig {
    const stmt = this.db.query(`
      INSERT INTO base_config (username, password, bot_token, chat_id, bound_user_name, bound_user_username, stop_push, only_title, rss_url, rss_interval_seconds, rss_proxy)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      RETURNING *
    `);
    
    const result = stmt.get(
      config.username,
      config.password,
      config.bot_token || null,
      config.chat_id,
      config.bound_user_name || null,
      config.bound_user_username || null,
      config.stop_push,
      config.only_title,
      config.rss_url || 'https://rss.nodeseek.com/',
      config.rss_interval_seconds || cadence.rssIntervalSeconds,
      config.rss_proxy || null
    ) as BaseConfig;
    
    // 清理相关缓存
    this.clearCacheByPattern('baseconfig');
    
    return result;
  }

  updateBaseConfig(config: Partial<BaseConfig>): BaseConfig | null {
    const updates: string[] = [];
    const values: any[] = [];

    if (config.username !== undefined) {
      updates.push('username = ?');
      values.push(config.username);
    }
    if (config.password !== undefined) {
      updates.push('password = ?');
      values.push(config.password);
    }
    if (config.bot_token !== undefined) {
      updates.push('bot_token = ?');
      values.push(config.bot_token);
    }
    if (config.chat_id !== undefined) {
      updates.push('chat_id = ?');
      values.push(config.chat_id);
    }
    if (config.bound_user_name !== undefined) {
      updates.push('bound_user_name = ?');
      values.push(config.bound_user_name);
    }
    if (config.bound_user_username !== undefined) {
      updates.push('bound_user_username = ?');
      values.push(config.bound_user_username);
    }
    if (config.stop_push !== undefined) {
      updates.push('stop_push = ?');
      values.push(config.stop_push);
    }
    if (config.only_title !== undefined) {
      updates.push('only_title = ?');
      values.push(config.only_title);
    }
    if (config.rss_url !== undefined) {
      updates.push('rss_url = ?');
      values.push(config.rss_url);
    }
    if (config.rss_interval_seconds !== undefined) {
      updates.push('rss_interval_seconds = ?');
      values.push(config.rss_interval_seconds);
    }
    if (config.rss_proxy !== undefined) {
      updates.push('rss_proxy = ?');
      values.push(config.rss_proxy);
    }
    if (config.telegram_mode !== undefined) {
      updates.push('telegram_mode = ?');
      values.push(config.telegram_mode);
    }
    if (config.session_expiry_hours !== undefined) {
      updates.push('session_expiry_hours = ?');
      values.push(config.session_expiry_hours);
    }
    if (config.avatar !== undefined) {
      updates.push('avatar = ?');
      values.push(config.avatar);
    }

    if (updates.length === 0) {
      return this.getBaseConfig();
    }

    updates.push('updated_at = CURRENT_TIMESTAMP');

    const stmt = this.db.query(`
      UPDATE base_config 
      SET ${updates.join(', ')}
      WHERE id = (SELECT id FROM base_config LIMIT 1)
      RETURNING *
    `);

    const result = stmt.get(...values) as BaseConfig | null;

    // 清理相关缓存
    this.clearCacheByPattern('baseconfig');

    return result;
  }

  // 文章相关操作
  createPost(post: Omit<Post, 'id' | 'created_at'>): Post {
    const stmt = this.db.query(`
      INSERT INTO posts (post_id, title, memo, category, creator, push_status, sub_id, pub_date, push_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      RETURNING *
    `);

    const result = stmt.get(
      post.post_id,
      post.title,
      post.memo,
      post.category,
      post.creator,
      post.push_status,
      post.sub_id || null,
      post.pub_date,
      post.push_date || null
    ) as Post;

    // 清除相关缓存
    this.clearCacheByPattern('posts');

    return result;
  }

  /**
   * 批量创建文章
   */
  batchCreatePosts(posts: Array<Omit<Post, 'id' | 'created_at'>>): number {
    if (posts.length === 0) {
      return 0;
    }

    const stmt = this.db.query(`
      INSERT INTO posts (post_id, title, memo, category, creator, push_status, sub_id, pub_date, push_date)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM posts WHERE post_id = ?)
    `);

    // 使用事务进行批量插入
    const transaction = this.db.transaction((posts: Array<Omit<Post, 'id' | 'created_at'>>) => {
      let insertedCount = 0;
      for (const post of posts) {
        try {
          const inserted = stmt.run(
            post.post_id,
            post.title,
            post.memo,
            post.category,
            post.creator,
            post.push_status,
            post.sub_id || null,
            post.pub_date,
            post.push_date || null,
            post.post_id
          );
          insertedCount += inserted.changes;
        } catch (error) {
          logger.error(`插入文章失败 (post_id: ${post.post_id}):`, error);
          throw error;
        }
      }
      return insertedCount;
    });

    const insertedCount = transaction(posts);
    
    // 清除相关缓存
    if (insertedCount > 0) {
      this.clearCacheByPattern('posts');
    }
    
    return insertedCount;
  }

  getPostByPostId(postId: number): Post | null {
    const stmt = this.db.query('SELECT * FROM posts WHERE post_id = ?');
    return stmt.get(postId) as Post | null;
  }

  dismissMatchedPost(postId: number): boolean {
    const result = this.db.query(`
      UPDATE posts SET match_dismissed = 1
      WHERE post_id = ? AND push_status IN (1, 3)
    `).run(postId);
    if (result.changes) this.clearCacheByPattern('posts');
    return result.changes > 0;
  }

  getVisibleMatchedPostsCount(): number {
    const cacheKey = this.getCacheKey('getVisibleMatchedPostsCount', []);
    const cached = this.getFromCache<number>(cacheKey);
    if (cached !== null) return cached;

    const count = (this.db.query(`
      SELECT COUNT(*) AS count FROM posts
      WHERE match_dismissed = 0 AND push_status IN (1, 3)
    `).get() as { count: number }).count;
    this.setCache(cacheKey, count, 30000);
    return count;
  }

  /**
   * 批量查询文章，根据 post_id 数组
   */
  getPostsByPostIds(postIds: number[]): Map<number, Post> {
    if (postIds.length === 0) {
      return new Map();
    }

    // 构建 IN 查询的占位符
    const placeholders = postIds.map(() => '?').join(',');
    const query = `SELECT * FROM posts WHERE post_id IN (${placeholders})`;
    
    const stmt = this.db.query(query);
    const results = stmt.all(...postIds) as Post[];
    
    // 将结果转换为 Map，以 post_id 为键
    const postMap = new Map<number, Post>();
    results.forEach(post => {
      postMap.set(post.post_id, post);
    });
    
    return postMap;
  }

  updatePostPushStatus(postId: number, pushStatus: number, subId?: number, pushDate?: string): void {
    const stmt = this.db.query(`
      UPDATE posts 
      SET push_status = ?, sub_id = ?, push_date = ?
      WHERE post_id = ?
    `);
    
    stmt.run(pushStatus, subId || null, pushDate || null, postId);
    this.clearCacheByPattern('posts');
  }

  getRecentPosts(limit: number = 10): Post[] {
    const stmt = this.db.query(`
      SELECT * FROM posts 
      ORDER BY julianday(pub_date) DESC, post_id DESC 
      LIMIT ?
    `);
    
    return stmt.all(limit) as Post[];
  }

  getUnpushedPosts(): Post[] {
    const stmt = this.db.query(`
      SELECT * FROM posts 
      WHERE match_dismissed = 0 AND push_status IN (0, 1)
      ORDER BY julianday(pub_date) ASC, post_id ASC
    `);
    
    return stmt.all() as Post[];
  }

  // 新增：带分页的文章查询（包含匹配的关键词信息）
  getPostsWithPagination(
    page: number = 1, 
    limit: number = 30, 
    filters?: {
      pushStatus?: number;
      pushStatusIn?: number[];  // 新增：IN 查询
      pushStatusNot?: number;
      creator?: string;
      category?: string;
      search?: string;
      searchMode?: 'contains' | 'fuzzy';
      subId?: number;
    }
  ): {
    posts: Array<Post & { keywords?: string[] }>;
    total: number;
    page: number;
    totalPages: number;
  } {
    const offset = (page - 1) * limit;
    
    // 构建查询条件
    const conditions: string[] = [];
    const params: any[] = [];
    

    if (filters) {
      if (filters.pushStatusIn?.some(status => status === 1 || status === 3) ||
          filters.pushStatus === 1 || filters.pushStatus === 3 || filters.subId !== undefined) {
        conditions.push('p.match_dismissed = 0');
      }
      if (filters.pushStatusIn && filters.pushStatusIn.length > 0) {
        const placeholders = filters.pushStatusIn.map(() => '?').join(',');
        conditions.push(`p.push_status IN (${placeholders})`);
        params.push(...filters.pushStatusIn);
      } else if (filters.pushStatus !== undefined && filters.pushStatus !== null && filters.pushStatus.toString() !== '') {
        conditions.push('p.push_status = ?');
        params.push(filters.pushStatus);
      }
      
      if (filters.pushStatusNot !== undefined && filters.pushStatusNot !== null && filters.pushStatusNot.toString() !== '') {
        conditions.push('p.push_status != ?');
        params.push(filters.pushStatusNot);
      }
      
      if (filters.creator) {
        conditions.push('p.creator LIKE ?');
        params.push(`%${filters.creator}%`);
      }
      
      if (filters.category) {
        const categories = filters.category.split(',').map(value => value.trim()).filter(Boolean);
        if (categories.length) {
          conditions.push(`p.category IN (${categories.map(() => '?').join(',')})`);
          params.push(...categories);
        }
      }
      
      if (filters.search && filters.searchMode !== 'fuzzy') {
        conditions.push('(p.title LIKE ? OR p.creator LIKE ?)');
        params.push(`%${filters.search}%`, `%${filters.search}%`);
      }
      
      // Show recorded matches, including regex, exclusion and only-title semantics.
      if (filters.subId !== undefined) {
        conditions.push('p.sub_id = ?');
        params.push(filters.subId);
      }
    }
    
    let whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    let fuzzyTotal: number | undefined;
    if (filters?.search && filters.searchMode === 'fuzzy') {
      const matches = createFuzzyPostSearch(filters.search);
      const ids: number[] = [];
      fuzzyTotal = 0;
      // Stream only searchable fields; preserve private filters before evaluating search.
      const candidates = this.db.query(`SELECT p.post_id, p.title, p.creator FROM posts p ${whereClause} ORDER BY julianday(p.pub_date) DESC, p.post_id DESC`);
      for (const row of candidates.iterate(...params) as Iterable<Pick<Post, 'post_id' | 'title' | 'creator'>>) {
        if (!matches(row.title) && !matches(row.creator || '')) continue;
        if (fuzzyTotal >= offset && ids.length < limit) ids.push(row.post_id);
        fuzzyTotal++;
      }
      if (!ids.length) return { posts: [], total: fuzzyTotal, page, totalPages: Math.ceil(fuzzyTotal / limit) };
      conditions.push(`p.post_id IN (${ids.map(() => '?').join(',')})`);
      params.push(...ids);
      whereClause = `WHERE ${conditions.join(' AND ')}`;
    }
    
    // 查询文章，LEFT JOIN 订阅表以获取匹配的订阅详情
    const postsStmt = this.db.query(`
      SELECT p.*,
             ks.keyword1 AS sub_keyword1,
             ks.keyword2 AS sub_keyword2,
             ks.keyword3 AS sub_keyword3,
             ks.creator  AS sub_creator,
             ks.category AS sub_category
      FROM posts p
      LEFT JOIN keywords_sub ks ON p.sub_id = ks.id
      ${whereClause}
      ORDER BY julianday(p.pub_date) DESC, p.post_id DESC
      LIMIT ? OFFSET ?
    `);
    const posts = postsStmt.all(...params, limit, fuzzyTotal === undefined ? offset : 0) as Post[];
    
    // 无筛选时复用总数。筛选只依赖帖子字段，无需查询订阅表。
    const total = fuzzyTotal ?? (whereClause
      ? (this.db.query(`SELECT COUNT(*) as count FROM posts p ${whereClause}`).get(...params) as { count: number }).count
      : this.getPostsCount());
    const totalPages = Math.ceil(total / limit);
    
    return {
      posts,
      total,
      page,
      totalPages
    };
  }

  // 新增：批量更新文章推送状态
  batchUpdatePostPushStatus(updates: Array<{
    postId: number;
    pushStatus: number;
    subId?: number;
    pushDate?: string;
  }>): void {
    if (updates.length === 0) return;
    
    const stmt = this.db.query(`
      UPDATE posts 
      SET push_status = ?, sub_id = ?, push_date = ?
      WHERE post_id = ?
    `);
    
    // 使用事务进行批量更新
    const transaction = this.db.transaction((updates) => {
      for (const update of updates) {
        stmt.run(
          update.pushStatus,
          update.subId || null,
          update.pushDate || null,
          update.postId
        );
      }
    });
    
    transaction(updates);
    this.clearCacheByPattern('posts');
  }

  // 关键词订阅相关操作
  createKeywordSub(sub: Omit<KeywordSub, 'id' | 'created_at' | 'updated_at'>): KeywordSub {
    const stmt = this.db.query(`
      INSERT INTO keywords_sub (keyword1, keyword2, keyword3, creator, category, enabled, exclude_keywords)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      RETURNING *
    `);

    const result = stmt.get(
      sub.keyword1 || null,
      sub.keyword2 || null,
      sub.keyword3 || null,
      sub.creator || null,
      sub.category || null,
      sub.enabled ?? 1,
      sub.exclude_keywords || ''
    ) as KeywordSub;

    // 清理相关缓存
    this.clearCacheByPattern('keywordsubs');
    this.clearCacheByPattern('subscriptions');

    return result;
  }

  getAllKeywordSubs(): KeywordSub[] {
    const cacheKey = this.getCacheKey('getAllKeywordSubs', []);
    const cached = this.getFromCache<KeywordSub[]>(cacheKey);
    if (cached !== null) return cached;

    const stmt = this.db.query('SELECT * FROM keywords_sub ORDER BY created_at DESC');
    const subscriptions = stmt.all() as KeywordSub[];
    
    // 缓存60秒，因为订阅变化不频繁
    this.setCache(cacheKey, subscriptions, 60000);
    return subscriptions;
  }

  deleteKeywordSub(id: number): boolean {
    const stmt = this.db.query('DELETE FROM keywords_sub WHERE id = ?');
    const result = stmt.run(id);
    
    // 清理相关缓存
    this.clearCacheByPattern('keywordsubs');
    this.clearCacheByPattern('subscriptions');
    
    return result.changes > 0;
  }

  updateKeywordSub(id: number, sub: Partial<Omit<KeywordSub, 'id' | 'created_at' | 'updated_at'>>): KeywordSub | null {
    const updates: string[] = [];
    const values: any[] = [];

    if (sub.enabled !== undefined) {
      updates.push('enabled = ?');
      values.push(sub.enabled);
    }
    if (sub.exclude_keywords !== undefined) {
      updates.push('exclude_keywords = ?');
      values.push(sub.exclude_keywords);
    }

    if (sub.keyword1 !== undefined) {
      updates.push('keyword1 = ?');
      values.push(sub.keyword1 || null);
    }
    if (sub.keyword2 !== undefined) {
      updates.push('keyword2 = ?');
      values.push(sub.keyword2 || null);
    }
    if (sub.keyword3 !== undefined) {
      updates.push('keyword3 = ?');
      values.push(sub.keyword3 || null);
    }
    if (sub.creator !== undefined) {
      updates.push('creator = ?');
      values.push(sub.creator || null);
    }
    if (sub.category !== undefined) {
      updates.push('category = ?');
      values.push(sub.category || null);
    }

    if (updates.length === 0) {
      return this.getKeywordSubById(id);
    }

    updates.push('updated_at = CURRENT_TIMESTAMP');
    values.push(id);

    const stmt = this.db.query(`
      UPDATE keywords_sub 
      SET ${updates.join(', ')}
      WHERE id = ?
      RETURNING *
    `);

    const result = stmt.get(...values) as KeywordSub | null;
    this.clearCacheByPattern('keywordsubs');
    this.clearCacheByPattern('subscriptions');
    return result;
  }

  getKeywordSubById(id: number): KeywordSub | null {
    const stmt = this.db.query('SELECT * FROM keywords_sub WHERE id = ?');
    return stmt.get(id) as KeywordSub | null;
  }

  // 数据库初始化检查：只要用户存在即视为已初始化
  isInitialized(): boolean {
    try {
      const config = this.getBaseConfig();
      return config !== null;
    } catch (error) {
      return false;
    }
  }

  // 统计查询方法（使用 COUNT 提高效率和缓存）
  getPostsCount(): number {
    const cacheKey = this.getCacheKey('getPostsCount', []);
    const cached = this.getFromCache<number>(cacheKey);
    if (cached !== null) return cached;

    const stmt = this.db.query(`
      SELECT COUNT(*) as count FROM posts
    `);
    const result = stmt.get() as { count: number };
    const count = result?.count || 0;
    this.setCache(cacheKey, count, 30000); // 30秒缓存
    return count;
  }

  getPostsCountByStatus(pushStatus: number): number {
    const cacheKey = this.getCacheKey('getPostsCountByStatus', [pushStatus]);
    const cached = this.getFromCache<number>(cacheKey);
    if (cached !== null) return cached;

    const stmt = this.db.query(`
      SELECT COUNT(*) as count FROM posts
      WHERE push_status = ?
    `);
    const result = stmt.get(pushStatus) as { count: number };
    const count = result?.count || 0;
    this.setCache(cacheKey, count, 30000); // 30秒缓存
    return count;
  }

  getSubscriptionsCount(): number {
    const cacheKey = this.getCacheKey('getSubscriptionsCount', []);
    const cached = this.getFromCache<number>(cacheKey);
    if (cached !== null) return cached;

    const stmt = this.db.query(`SELECT COUNT(*) as count FROM keywords_sub`);
    const result = stmt.get() as { count: number };
    const count = result?.count || 0;
    this.setCache(cacheKey, count, 60000); // 1分钟缓存（关键词变化较少）
    return count;
  }

  /**
   * 单次覆盖索引聚合统计帖子状态分布，避免多次重复 COUNT 扫描
   */
  getPostStatusCounts(): {
    total: number;
    pending: number;
    matchedNotPushed: number;
    skipped: number;
    pushed: number;
    visibleMatched: number;
  } {
    const cacheKey = this.getCacheKey('getPostStatusCounts', []);
    const cached = this.getFromCache<{
      total: number;
      pending: number;
      matchedNotPushed: number;
      skipped: number;
      pushed: number;
      visibleMatched: number;
    }>(cacheKey);
    if (cached !== null) return cached;

    const rows = this.db.query(`
      SELECT push_status, match_dismissed, COUNT(*) AS count
      FROM posts
      GROUP BY match_dismissed, push_status
    `).all() as Array<{ push_status: number; match_dismissed: number; count: number }>;

    const counts = {
      total: 0,
      pending: 0,
      matchedNotPushed: 0,
      skipped: 0,
      pushed: 0,
      visibleMatched: 0,
    };

    for (const row of rows) {
      counts.total += row.count;
      if (row.push_status === 0) counts.pending += row.count;
      else if (row.push_status === 1) counts.matchedNotPushed += row.count;
      else if (row.push_status === 2) counts.skipped += row.count;
      else if (row.push_status === 3) counts.pushed += row.count;
      if (row.match_dismissed === 0 && (row.push_status === 1 || row.push_status === 3)) {
        counts.visibleMatched += row.count;
      }
    }

    this.setCache(cacheKey, counts, 30000);
    return counts;
  }

  getTodayPostsCount(): number {
    const todayStart = this.getTodayUtcStart();
    const cacheKey = this.getCacheKey('getTodayPostsCount', [todayStart]);
    const cached = this.getFromCache<number>(cacheKey);
    if (cached !== null) return cached;

    const stmt = this.db.query(`
      SELECT COUNT(*) as count FROM posts
      WHERE julianday(pub_date) >= julianday(?)
    `);
    const result = stmt.get(todayStart) as { count: number };
    const count = result?.count || 0;
    this.setCache(cacheKey, count, 60000);
    return count;
  }

  getTodayPushedCount(): number {
    const todayStart = this.getTodayUtcStart();
    const cacheKey = this.getCacheKey('getTodayMatchedCount', [todayStart]);
    const cached = this.getFromCache<number>(cacheKey);
    if (cached !== null) return cached;

    const stmt = this.db.query(`
      SELECT COUNT(*) as count FROM posts
      WHERE push_status IN (1, 3) AND julianday(pub_date) >= julianday(?)
    `);
    const result = stmt.get(todayStart) as { count: number };
    const count = result?.count || 0;
    this.setCache(cacheKey, count, 60000);
    return count;
  }

  getTodayMessagesCount(): number {
    const todayStart = this.getTodayUtcStart();
    const cacheKey = this.getCacheKey('getTodayMessagesCount', [todayStart]);
    const cached = this.getFromCache<number>(cacheKey);
    if (cached !== null) return cached;

    const stmt = this.db.query(`
      SELECT COUNT(*) as count FROM posts
      WHERE push_status = 3 AND julianday(push_date) >= julianday(?)
    `);
    const result = stmt.get(todayStart) as { count: number };
    const count = result?.count || 0;
    this.setCache(cacheKey, count, 60000);
    return count;
  }

  getPostsCountByDateRange(startDate: string, endDate: string): number {
    const cacheKey = this.getCacheKey('getPostsCountByDateRange', [startDate, endDate]);
    const cached = this.getFromCache<number>(cacheKey);
    if (cached !== null) return cached;
    
    const stmt = this.db.query(`
      SELECT COUNT(*) as count FROM posts 
      WHERE julianday(pub_date) >= julianday(?) AND julianday(pub_date) < julianday(?, '+1 day')
    `);
    const result = stmt.get(startDate, endDate) as { count: number };
    const count = result?.count || 0;
    this.setCache(cacheKey, count, 60000); // 1分钟缓存
    return count;
  }

  getLastUpdateTime(): string | null {
    const stmt = this.db.query(`
      SELECT created_at as last_update FROM posts order by id desc limit 1
    `);
    const result = stmt.get() as { last_update: string } | null;
    return result?.last_update || null; // 返回最后更新时间
  }

  // 获取综合统计信息（合并状态聚合 + 索引友好时间范围查询）
  getComprehensiveStats(): {
    total_posts: number;
    visible_matched_posts: number;
    pushed_posts: number; // 已推送成功 (状态 3)
    matched_not_pushed: number; // 已匹配但未推送 (状态 1)
    total_subscriptions: number;
    today_pushed: number;
    today_posts: number;
    last_update: string | null;
  } {
    try {
      const todayStart = this.getTodayUtcStart();
      const postStatsKey = this.getCacheKey('getComprehensivePostStats', [todayStart]);
      let postStats = this.getFromCache<{
        total_posts: number;
        visible_matched_posts: number;
        pushed_posts: number;
        matched_not_pushed: number;
        today_pushed: number;
        today_posts: number;
        last_update: string | null;
      }>(postStatsKey);

      if (postStats === null) {
        const statusCounts = this.getPostStatusCounts();
        postStats = {
          total_posts: statusCounts.total,
          visible_matched_posts: statusCounts.visibleMatched,
          pushed_posts: statusCounts.pushed,
          matched_not_pushed: statusCounts.matchedNotPushed,
          today_pushed: this.getTodayMessagesCount(),
          today_posts: this.getTodayPostsCount(),
          last_update: this.getLastUpdateTime(),
        };
        this.setCache(postStatsKey, postStats, 30000);
      }

      return {
        ...postStats,
        total_subscriptions: this.getSubscriptionsCount(),
      };
    } catch (error) {
      logger.error('获取综合统计信息失败:', error);
      return {
        total_posts: 0,
        visible_matched_posts: 0,
        pushed_posts: 0,
        matched_not_pushed: 0,
        total_subscriptions: 0,
        today_pushed: 0,
        today_posts: 0,
        last_update: null
      };
    }
  }

  /**
   * 最近 24 小时发帖趋势：按小时统计过去 24 小时内每小时的发帖数
   * 返回 24 个桶，index 0 = 24h 前，index 23 = 1h 前（时间顺序从左到右）
   */
  getLast24HoursPostStats(): Array<{ hour: number; count: number }> {
    const cacheKey = this.getCacheKey('getLast24HoursPostStats', []);
    const cached = this.getFromCache<Array<{ hour: number; count: number }>>(cacheKey);
    if (cached !== null) return cached;

    // hours_ago: 0=最近1小时, 23=24小时前（使用 julianday(pub_date) 命中索引）
    const rows = this.db.query(`
      SELECT
        CAST((julianday('now') - julianday(pub_date)) * 24 AS INTEGER) AS hours_ago,
        COUNT(*) AS count
      FROM posts
      WHERE julianday(pub_date) >= julianday('now', '-24 hours')
      GROUP BY hours_ago
    `).all() as Array<{ hours_ago: number; count: number }>;

    const countByHoursAgo = new Map<number, number>();
    rows.forEach((r) => {
      const h = Math.max(0, Math.min(23, r.hours_ago));
      countByHoursAgo.set(h, (countByHoursAgo.get(h) || 0) + r.count);
    });

    // 转为时间顺序：index 0 = 24h 前，index 23 = 1h 前
    const result = Array.from({ length: 24 }, (_, i) => ({
      hour: i,
      count: countByHoursAgo.get(23 - i) || 0,
    }));

    this.setCache(cacheKey, result, 60000);
    return result;
  }

  /**
   * 按小时统计最近 N 天的发帖数量（已弃用，保留供兼容）
   * days=-1 → 仅今日（从 0 点开始）；days=0 → 全部；days>0 → 最近 N 天
   */
  getHourlyPostStats(days: number = 7): Array<{ hour: number; count: number }> {
    const cacheKey = this.getCacheKey('getHourlyPostStats', [days]);
    const cached = this.getFromCache<Array<{ hour: number; count: number }>>(cacheKey);
    if (cached !== null) return cached;

    let rows: Array<{ hour: number; count: number }>;

    if (days === -1) {
      // 仅今日：从当天 0 点（UTC）开始
      const todayStart = this.getTodayUtcStart();

      rows = this.db.query(`
        SELECT CAST(strftime('%H', pub_date) AS INTEGER) AS hour, COUNT(*) AS count
        FROM posts
        WHERE julianday(pub_date) >= julianday(?)
        GROUP BY hour
        ORDER BY hour
      `).all(todayStart) as Array<{ hour: number; count: number }>;
    } else if (days === 0) {
      rows = this.db.query(`
        SELECT CAST(strftime('%H', pub_date) AS INTEGER) AS hour, COUNT(*) AS count
        FROM posts
        GROUP BY hour
        ORDER BY hour
      `).all() as Array<{ hour: number; count: number }>;
    } else {
      // 最近 N 天：从 N 天前的 0 点开始
      const startDate = new Date();
      startDate.setUTCDate(startDate.getUTCDate() - days);
      startDate.setUTCHours(0, 0, 0, 0);
      const startTime = startDate.toISOString();

      rows = this.db.query(`
        SELECT CAST(strftime('%H', pub_date) AS INTEGER) AS hour, COUNT(*) AS count
        FROM posts
        WHERE julianday(pub_date) >= julianday(?)
        GROUP BY hour
        ORDER BY hour
      `).all(startTime) as Array<{ hour: number; count: number }>;
    }

    // 填充缺失的小时（保证 0-23 都有值）
    const hourMap = new Map<number, number>();
    rows.forEach(r => hourMap.set(r.hour, r.count));
    const result = Array.from({ length: 24 }, (_, i) => ({
      hour: i,
      count: hourMap.get(i) || 0,
    }));

    this.setCache(cacheKey, result, 60000);
    return result;
  }

  /**
   * 统计最近 N 天各分类的帖子数量
   * days=-1 → 仅今日（从 0 点开始）；days=0 → 全部；days>0 → 最近 N 天
   */
  getCategoryDistribution(days: number = 7): Array<{ category: string; count: number }> {
    const cacheKey = this.getCacheKey('getCategoryDistribution', [days]);
    const cached = this.getFromCache<Array<{ category: string; count: number }>>(cacheKey);
    if (cached !== null) return cached;

    let result: Array<{ category: string; count: number }>;

    if (days === -1) {
      // 仅今日：从当天 0 点（UTC）开始
      const todayStart = this.getTodayUtcStart();

      result = this.db.query(`
        SELECT category, COUNT(*) AS count
        FROM posts
        WHERE julianday(pub_date) >= julianday(?)
        GROUP BY category
        ORDER BY count DESC
      `).all(todayStart) as Array<{ category: string; count: number }>;
    } else if (days === 0) {
      result = this.db.query(`
        SELECT category, COUNT(*) AS count
        FROM posts
        GROUP BY category
        ORDER BY count DESC
      `).all() as Array<{ category: string; count: number }>;
    } else {
      // 最近 N 天：从 N 天前的 0 点开始
      const startDate = new Date();
      startDate.setUTCDate(startDate.getUTCDate() - days);
      startDate.setUTCHours(0, 0, 0, 0);
      const startTime = startDate.toISOString();

      result = this.db.query(`
        SELECT category, COUNT(*) AS count
        FROM posts
        WHERE julianday(pub_date) >= julianday(?)
        GROUP BY category
        ORDER BY count DESC
      `).all(startTime) as Array<{ category: string; count: number }>;
    }

    this.setCache(cacheKey, result, 60000);
    return result;
  }


  // 关闭数据库连接
  close(): void {
    this.db.close();
    if (DatabaseService.instance === this) DatabaseService.instance = undefined;
  }
}
