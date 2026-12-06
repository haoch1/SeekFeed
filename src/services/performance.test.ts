import { afterEach, beforeAll, beforeEach, describe, expect, it, setSystemTime, spyOn } from 'bun:test';
import { Database } from 'bun:sqlite';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import * as bcrypt from 'bcryptjs';
import { createDatabaseConnection } from '../config/database';
import { loadEnvConfig } from '../config/env';
import { DatabaseService } from './database';
import { SessionService } from './session';
import { AuthService } from './auth';
import { RSSService } from './rss';
import { SchedulerService } from './scheduler';
import { MatcherService } from './matcher';
import { getAnalytics } from './analytics';
import { getKeywordAnalytics } from './keywordAnalytics';
import type { Post } from '../types';

beforeAll(async () => {
    await loadEnvConfig();
});

const MIGRATIONS = [
    '001_initial',
    '002_add_rss_config',
    '003_add_telegram_mode',
    '004_subscription_controls',
    '005_account_preferences',
    '010_dismissed_matches',
    '012_collection_insights',
    '020_index_post_publication_time',
    '021_performance_indexes',
];

function createTestDb(): Database {
    const sqlite = new Database(':memory:');
    for (const name of MIGRATIONS) {
        sqlite.exec(readFileSync(new URL(`../database/migrations/${name}.sql`, import.meta.url), 'utf8'));
    }
    return sqlite;
}

const makePost = (id: number, overrides: Partial<Post> = {}): Post => ({
    post_id: id,
    title: 'DMIT 香港补货',
    memo: '测试内容摘要',
    category: 'trade',
    creator: 'alice',
    push_status: 0,
    pub_date: new Date().toISOString(),
    ...overrides,
});

describe('SQLite PRAGMA tuning', () => {
    it('applies WAL, NORMAL sync, MEMORY temp_store, 256MB mmap, 64MB cache, 5s busy_timeout and foreign_keys', () => {
        const dir = mkdtempSync(path.join(tmpdir(), 'seekfeed-pragma-'));
        const previousPath = process.env.DATABASE_PATH;
        process.env.DATABASE_PATH = path.join(dir, 'pragma-test.db');
        let db: Database | undefined;
        try {
            db = createDatabaseConnection();
            const journal = (db.query('PRAGMA journal_mode').get() as { journal_mode: string }).journal_mode;
            const synchronous = (db.query('PRAGMA synchronous').get() as { synchronous: number }).synchronous;
            const tempStore = (db.query('PRAGMA temp_store').get() as { temp_store: number }).temp_store;
            const cacheSize = (db.query('PRAGMA cache_size').get() as { cache_size: number }).cache_size;
            const busyTimeout = (db.query('PRAGMA busy_timeout').get() as { timeout: number }).timeout;
            const foreignKeys = (db.query('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys;
            const mmapSize = (db.query('PRAGMA mmap_size').get() as { mmap_size: number }).mmap_size;

            expect(journal.toLowerCase()).toBe('wal');
            expect(synchronous).toBe(1); // NORMAL
            expect(tempStore).toBe(2); // MEMORY
            expect(cacheSize).toBe(-64000);
            expect(busyTimeout).toBe(5000);
            expect(foreignKeys).toBe(1);
            expect(mmapSize).toBeGreaterThanOrEqual(0);
            // mmap_size may be capped by OS/SQLite compile flags, but when supported equals 268435456
            if (mmapSize > 0) expect(mmapSize).toBe(268435456);
        } finally {
            db?.close();
            if (previousPath === undefined) delete process.env.DATABASE_PATH;
            else process.env.DATABASE_PATH = previousPath;
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('Session read write-throttling & timestamp compatibility', () => {
    let db: DatabaseService;
    let sessions: SessionService;

    beforeEach(() => {
        db = new DatabaseService(createTestDb());
        db.createBaseConfig({ username: 'tester', password: 'unused', chat_id: '', stop_push: 0, only_title: 0 });
        sessions = new SessionService(db);
    });

    afterEach(() => {
        setSystemTime();
        db.close();
    });

    it('throttles last_accessed_at DB writes to at most once every 120s and invalidates cache on logout/delete', () => {
        const baseTime = Date.now();
        setSystemTime(baseTime);
        const created = sessions.createSession(1, 'tester', '127.0.0.1', 'test-agent');

        const prepareSpy = spyOn(db.db, 'prepare');
        const countTouchUpdates = () =>
            prepareSpy.mock.calls.filter(([sql]: [unknown]) => String(sql).includes('UPDATE sessions') && String(sql).includes('last_accessed_at')).length;

        try {
            // Within 120s of creation, repeated verifySession calls should not trigger DB UPDATEs
            expect(sessions.verifySession(created.sessionId).valid).toBe(true);
            setSystemTime(baseTime + 60_000);
            expect(sessions.verifySession(created.sessionId).valid).toBe(true);
            expect(countTouchUpdates()).toBe(0);

            // After 120s, verifySession triggers exactly one DB UPDATE and then throttles again
            setSystemTime(baseTime + 121_000);
            expect(sessions.verifySession(created.sessionId).valid).toBe(true);
            expect(countTouchUpdates()).toBe(1);

            setSystemTime(baseTime + 150_000);
            expect(sessions.verifySession(created.sessionId).valid).toBe(true);
            expect(countTouchUpdates()).toBe(1);

            // Clearing/destroying session invalidates the touch throttle map entry
            expect(sessions.destroySession(created.sessionId)).toBe(true);
            expect(sessions.verifySession(created.sessionId).valid).toBe(false);
        } finally {
            prepareSpy.mockRestore();
        }
    });

    it('handles both ISO-T and space-separated timestamps for expiry checks', () => {
        const s1 = sessions.createSession(1, 'tester').sessionId;
        const s2 = sessions.createSession(1, 'tester').sessionId;

        const pastSpace = new Date(Date.now() - 60_000).toISOString().replace('T', ' ').slice(0, 19);
        const futureSpace = new Date(Date.now() + 3_600_000).toISOString().replace('T', ' ').slice(0, 19);

        db.db.query('UPDATE sessions SET expires_at = ? WHERE session_id = ?').run(pastSpace, s1);
        db.db.query('UPDATE sessions SET expires_at = ? WHERE session_id = ?').run(futureSpace, s2);

        expect(sessions.verifySession(s1).valid).toBe(false);
        expect(sessions.verifySession(s2).valid).toBe(true);
        expect(sessions.cleanupExpiredSessions(1)).toBe(1);
    });
});

describe('Native Bun.password bcrypt compatibility', () => {
    let db: DatabaseService;
    let auth: AuthService;

    beforeEach(() => {
        db = new DatabaseService(createTestDb());
        auth = new AuthService(db);
    });

    afterEach(() => db.close());

    it('hashes with bcrypt cost 10 compatible with bcryptjs and verifies existing $2a$ production hashes', async () => {
        const reg = await auth.register({ username: 'admin', password: 'Password123!', confirmPassword: 'Password123!' });
        expect(reg.success).toBe(true);
        const storedHash = db.getBaseConfig()!.password;
        expect(storedHash).toMatch(/^\$2[ab]\$10\$/);
        expect(await bcrypt.compare('Password123!', storedHash)).toBe(true);
        expect((await auth.login({ username: 'admin', password: 'Password123!' })).success).toBe(true);
        expect((await auth.login({ username: 'admin', password: 'WrongPassword!' })).success).toBe(false);

        // Verify compatibility with legacy bcryptjs $2a$ hashes stored in production SQLite
        const legacyHash = await bcrypt.hash('LegacyPass99!', 10);
        expect(legacyHash.startsWith('$2a$')).toBe(true);
        db.updateBaseConfig({ password: legacyHash });
        expect((await auth.login({ username: 'admin', password: 'LegacyPass99!' })).success).toBe(true);

        // Non-bcrypt malformed hashes must safely return false instead of throwing
        db.updateBaseConfig({ password: 'not-a-valid-hash' });
        expect((await auth.login({ username: 'admin', password: 'anything' })).success).toBe(false);
    });
});

describe('Database cache consistency, stats optimization & julianday index plans', () => {
    let db: DatabaseService;

    beforeEach(() => {
        db = new DatabaseService(createTestDb());
        db.createBaseConfig({ username: 'tester', password: 'unused', chat_id: '', stop_push: 0, only_title: 0 });
    });

    afterEach(() => db.close());

    it('keeps comprehensive stats consistent across post and subscription writes and uses covering indexes', () => {
        const sub = db.createKeywordSub({ keyword1: 'DMIT' });
        expect(db.getComprehensiveStats()).toMatchObject({
            total_posts: 0,
            visible_matched_posts: 0,
            pushed_posts: 0,
            matched_not_pushed: 0,
            total_subscriptions: 1,
            today_posts: 0,
            today_pushed: 0,
        });

        const nowIso = new Date().toISOString();
        const yesterdayIso = new Date(Date.now() - 2 * 86400_000).toISOString();
        db.batchCreatePosts([
            makePost(1, { push_status: 3, sub_id: sub.id, pub_date: nowIso, push_date: nowIso }),
            makePost(2, { push_status: 1, sub_id: sub.id, pub_date: nowIso }),
            makePost(3, { push_status: 2, pub_date: yesterdayIso }),
        ]);

        expect(db.getComprehensiveStats()).toMatchObject({
            total_posts: 3,
            visible_matched_posts: 2,
            pushed_posts: 1,
            matched_not_pushed: 1,
            total_subscriptions: 1,
            today_posts: 2,
            today_pushed: 1,
        });

        // Dismissing a matched post invalidates cached stats immediately
        expect(db.dismissMatchedPost(2)).toBe(true);
        expect(db.getComprehensiveStats()).toMatchObject({
            total_posts: 3,
            visible_matched_posts: 1,
            pushed_posts: 1,
            matched_not_pushed: 1,
        });

        // Adding another subscription updates total_subscriptions immediately
        db.createKeywordSub({ keyword1: 'VPS' });
        expect(db.getComprehensiveStats().total_subscriptions).toBe(2);

        // Verify pagination uses idx_posts_pub_jd / idx_posts_matched_pub_jd
        const unfilteredPlan = (db.db.query(`
            EXPLAIN QUERY PLAN
            SELECT p.* FROM posts p ORDER BY julianday(p.pub_date) DESC, p.post_id DESC LIMIT 30 OFFSET 0
        `).all() as Array<{ detail: string }>).map(r => r.detail).join(' | ');
        expect(unfilteredPlan).toContain('idx_posts_pub_jd');

        const matchedPlan = (db.db.query(`
            EXPLAIN QUERY PLAN
            SELECT p.* FROM posts p WHERE p.match_dismissed = 0 AND p.push_status IN (1, 3) ORDER BY julianday(p.pub_date) DESC, p.post_id DESC LIMIT 30 OFFSET 0
        `).all() as Array<{ detail: string }>).map(r => r.detail).join(' | ');
        expect(matchedPlan).toContain('idx_posts_matched_pub_jd');
    });
});

describe('RSS conditional HTTP 304 caching', () => {
    let db: DatabaseService;

    beforeEach(() => {
        RSSService.clearConditionalCache();
        db = new DatabaseService(createTestDb());
        db.createBaseConfig({
            username: 'tester',
            password: 'unused',
            chat_id: '',
            stop_push: 0,
            only_title: 0,
            rss_url: 'https://rss.example.test/feed.xml',
        });
    });

    afterEach(() => {
        RSSService.clearConditionalCache();
        db.close();
    });

    it('sends ETag/Last-Modified on scheduled polls, skips XML parsing on 304, and bypasses cache on force check', async () => {
        const pubDate = new Date().toUTCString();
        const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <item>
      <title><![CDATA[DMIT 补货]]></title>
      <link>https://www.nodeseek.com/post-1001-1</link>
      <pubDate>${pubDate}</pubDate>
      <dc:creator><![CDATA[alice]]></dc:creator>
      <category><![CDATA[trade]]></category>
      <description><![CDATA[测试内容]]></description>
    </item>
  </channel>
</rss>`;

        const seenHeaders: Array<Record<string, string>> = [];
        const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async (_input: string | URL | Request, init?: RequestInit) => {
            const headers = (init?.headers || {}) as Record<string, string>;
            seenHeaders.push({ ...headers });
            if (headers['If-None-Match'] === '"etag-v1"') {
                return new Response(null, { status: 304, headers: { ETag: '"etag-v1"' } });
            }
            return new Response(rssXml, {
                status: 200,
                headers: {
                    ETag: '"etag-v1"',
                    'Last-Modified': 'Sun, 06 Dec 2026 12:00:00 GMT',
                },
            });
        }) as typeof fetch);
        const parseSpy = spyOn(RSSService.prototype as any, 'parseRSSXML');

        try {
            // 1. Cold scheduled poll: fetches 200 and caches ETag / Last-Modified
            const first = await new RSSService(db).processNewRSSData();
            expect(first).toEqual({ new: 1, updated: 0, skipped: 0 });
            expect(parseSpy).toHaveBeenCalledTimes(1);
            expect(seenHeaders[0]['If-None-Match']).toBeUndefined();

            // 2. Next scheduled poll (new RSSService instance, as in SchedulerService): sends validators and receives 304 with zero XML parsing
            const second = await new RSSService(db).processNewRSSData();
            expect(second).toEqual({ new: 0, updated: 0, skipped: 0 });
            expect(parseSpy).toHaveBeenCalledTimes(1);
            expect(seenHeaders[1]['If-None-Match']).toBe('"etag-v1"');
            expect(seenHeaders[1]['If-Modified-Since']).toBe('Sun, 06 Dec 2026 12:00:00 GMT');
            expect(db.getCollectionInsights().quality().recent[0]).toMatchObject({ status: 'success', http_status: 304 });

            // 3. Manual force refresh via SchedulerService skips conditional headers
            const scheduler = new SchedulerService(db);
            const manual = await scheduler.manualRSSTask();
            expect(manual.success).toBe(true);
            expect(seenHeaders[2]['If-None-Match']).toBeUndefined();
            expect(seenHeaders[2]['If-Modified-Since']).toBeUndefined();
            expect(parseSpy).toHaveBeenCalledTimes(2);
        } finally {
            fetchSpy.mockRestore();
            parseSpy.mockRestore();
        }
    });
});

describe('Pre-compiled matcher rules cache', () => {
    let db: DatabaseService;

    beforeEach(() => {
        db = new DatabaseService(createTestDb());
        db.createBaseConfig({ username: 'tester', password: 'unused', chat_id: '', stop_push: 0, only_title: 0 });
    });

    afterEach(() => db.close());

    it('reuses compiled rules across posts and recompiles immediately when a subscription changes', () => {
        const sub = db.createKeywordSub({
            keyword1: '/DMIT-\\d+/i',
            keyword2: '香港',
            category: 'trade,info',
            exclude_keywords: '已出,求购',
        });
        const matcher = new MatcherService(db);
        const regexDetectSpy = spyOn(MatcherService.prototype as any, 'isRegexKeyword');

        try {
            for (let i = 1; i <= 25; i++) {
                const res = matcher.checkPostMatches(makePost(i, { title: `DMIT-${i} 香港补货` }));
                expect(res).toHaveLength(1);
            }
            // Only the first post compiles the 2 keywords; all subsequent posts reuse the compiled rule
            expect(regexDetectSpy).toHaveBeenCalledTimes(2);

            // Updating the subscription changes its signature and recompiles cleanly
            db.updateKeywordSub(sub.id!, { keyword1: '/VMISS-\\d+/' });
            expect(matcher.checkPostMatches(makePost(26, { title: 'DMIT-26 香港补货' }))).toHaveLength(0);
            expect(matcher.checkPostMatches(makePost(27, { title: 'VMISS-27 香港补货' }))).toHaveLength(1);
            expect(regexDetectSpy).toHaveBeenCalledTimes(4);
        } finally {
            regexDetectSpy.mockRestore();
        }
    });
});

describe('Analytics & keyword analytics index-backed queries', () => {
    let sqlite: Database;

    beforeEach(() => {
        sqlite = createTestDb();
    });

    afterEach(() => sqlite.close());

    it('uses julianday(pub_date) index cleanly and preserves exact response shapes across cohorts', () => {
        const now = new Date('2026-10-20T05:30:00Z');
        sqlite.exec("INSERT INTO keywords_sub (id, keyword1, enabled) VALUES (1, 'DMIT', 1), (2, 'VPS', 0)");
        const ins = sqlite.query('INSERT INTO posts (post_id, title, memo, category, creator, push_status, sub_id, pub_date, push_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
        ins.run(1, 'DMIT 香港补货', '详细描述内容', 'trade', 'alice', 3, 1, '2026-10-20T01:00:00Z', '2026-10-20T01:01:30Z');
        ins.run(2, 'DMIT 评测', '另一篇详细内容', 'tech', 'bob', 2, null, '2026-10-20T02:00:00Z', null);
        ins.run(3, '香港线路', '包含 DMIT 的摘要', 'trade', 'alice', 1, 1, '2026-10-19T02:00:00Z', null);

        const analytics = getAnalytics(sqlite, 7, 480, now);
        expect(analytics.totals).toEqual({ posts: 3, matched: 2, pushed: 1, pending: 1, unmatched: 1, unprocessed: 0, authors: 2 });
        expect(analytics.delivery).toMatchObject({ samples: 1, average: 90, median: 90, p90: 90, underFive: 1 });
        expect(analytics.ruleStats).toEqual({ active: 1, withHits: 1 });

        const kwTitle = getKeywordAnalytics(sqlite, ['DMIT', '香港'], '2026-10-20', 480, 'title', now);
        expect(kwTitle.totalPosts).toBe(2);
        expect(kwTitle.series.map(s => s.total)).toEqual([2, 1]);
        expect(kwTitle.overlaps).toEqual([{ terms: ['DMIT', '香港'], count: 1 }]);
        expect(kwTitle.series[0].previous).toBe(0);

        const kwContent = getKeywordAnalytics(sqlite, ['DMIT', '香港'], '2026-10-20', 480, 'content', now);
        expect(kwContent.series[0].previous).toBe(1);
    });
});
