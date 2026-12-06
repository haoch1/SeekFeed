import { describe, expect, test } from 'bun:test';
import { createSeekFeedApp } from '../src/app';

describe('SeekFeed v2 End-to-End HTTP App & Security Contracts', () => {
  test('enforces guest isolation, auth cookies, subscription CRUD, retired 410 routes, and static safety', async () => {
    const bundle = createSeekFeedApp({ dbPath: ':memory:', rssEnabled: false, startBackground: false });
    const { app, db } = bundle;

    try {
      // 1. /health 与页面壳正常响应
      const healthRes = await app.request('/health');
      expect(healthRes.status).toBe(200);
      const htmlRes = await app.request('/posts');
      expect(htmlRes.status).toBe(200);
      const htmlText = await htmlRes.text();
      expect(htmlText).toContain('seekfeed-boot');
      expect(htmlText).toContain('/app.css');

      // 2. 初始化管理员并获得 sessionId 与 Cookie
      const initRes = await app.request('/auth/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'password123', confirmPassword: 'password123' }),
      });
      expect(initRes.status).toBe(200);
      const initJson = (await initRes.json()) as { sessionId: string };
      expect(initJson.sessionId.length).toBeGreaterThan(20);

      // 3. 种子帖子与访客隔离测试（包含特殊字符作者，校验首屏 SSR 转义与 no-store）
      const sub = db.createKeywordSub({ keyword1: 'DMIT', enabled: 1 });
      db.createPost({
        post_id: 7001,
        title: 'DMIT 优惠发布',
        memo: '正文内容',
        category: 'trade',
        creator: '<Alice & Co>',
        push_status: 3,
        sub_id: sub.id,
        pub_date: new Date().toISOString(),
        push_date: new Date().toISOString(),
      });

      const ssrPostsRes = await app.request('/posts');
      expect(ssrPostsRes.status).toBe(200);
      expect(ssrPostsRes.headers.get('Cache-Control')).toBe('no-store');
      const ssrPostsHtml = await ssrPostsRes.text();
      expect(ssrPostsHtml).toContain('data-initial-total="1"');
      expect(ssrPostsHtml).toContain('DMIT 优惠发布');
      expect(ssrPostsHtml).toContain('&lt;Alice &amp; Co&gt;');
      expect(ssrPostsHtml).not.toContain('class="delivery-status"');

      const guestPosts = await app.request('/api/posts');
      expect(guestPosts.status).toBe(200);
      const guestPostsJson = (await guestPosts.json()) as { data: { posts: Array<Record<string, unknown>> } };
      expect(guestPostsJson.data.posts.length).toBe(1);
      expect(guestPostsJson.data.posts[0].push_status).toBeUndefined();
      expect(guestPostsJson.data.posts[0].sub_id).toBeUndefined();

      // 访客带私有过滤参数返回 401
      const guestPrivateFilter = await app.request('/api/posts?pushStatus=3');
      expect(guestPrivateFilter.status).toBe(401);

      const guestQual = await app.request('/api/collection/quality');
      expect(guestQual.status).toBe(401);

      // 已认证请求带 Bearer Token 访问私有接口
      const authHeaders = { Authorization: `Bearer ${initJson.sessionId}` };
      const authPosts = await app.request('/api/posts?pushStatusIn=1,3', { headers: authHeaders });
      expect(authPosts.status).toBe(200);
      const authPostsJson = (await authPosts.json()) as { data: { posts: Array<{ push_status: number }> } };
      expect(authPostsJson.data.posts[0].push_status).toBe(3);

      // 忽略命中后，matched 列表不再返回
      const dismissRes = await app.request('/api/posts/7001/dismiss', { method: 'POST', headers: authHeaders });
      expect(dismissRes.status).toBe(200);
      const afterDismiss = await app.request('/api/posts?pushStatusIn=1,3', { headers: authHeaders });
      const afterDismissJson = (await afterDismiss.json()) as { data: { total: number } };
      expect(afterDismissJson.data.total).toBe(0);

      // 采集质量与已下线 410 /api/hot
      const authQual = await app.request('/api/collection/quality', { headers: authHeaders });
      expect(authQual.status).toBe(200);
      const hotRes = await app.request('/api/hot');
      expect(hotRes.status).toBe(410);

      // 订阅规则 HTTP CRUD 与系统配置更新
      const createSubRes = await app.request('/api/subscriptions', {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ keyword1: 'Cloudflare', category: 'tech,info', exclude_keywords: '求助', enabled: 1 }),
      });
      expect(createSubRes.status).toBe(201);
      const createdSub = ((await createSubRes.json()) as { data: { id: number } }).data;

      const updateSubRes = await app.request(`/api/subscriptions/${createdSub.id}`, {
        method: 'PUT',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: 0 }),
      });
      expect(updateSubRes.status).toBe(200);

      const listSubRes = await app.request('/api/subscriptions', { headers: authHeaders });
      expect(listSubRes.status).toBe(200);
      expect(((await listSubRes.json()) as { data: unknown[] }).data.length).toBe(2);

      const delSubRes = await app.request(`/api/subscriptions/${createdSub.id}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      expect(delSubRes.status).toBe(200);

      const cfgPutRes = await app.request('/api/config', {
        method: 'PUT',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ rss_interval_seconds: 120, only_title: true }),
      });
      expect(cfgPutRes.status).toBe(200);
      const cfgGetRes = await app.request('/api/config', { headers: authHeaders });
      expect(cfgGetRes.status).toBe(200);
      expect(((await cfgGetRes.json()) as { data: { rss_interval_seconds: number; only_title: number } }).data.rss_interval_seconds).toBe(120);

      // 静态资源返回正确且路径穿越被拒绝
      const cssRes = await app.request('/app.css');
      expect(cssRes.status).toBe(200);
      const traversalRes = await app.request('/../package.json');
      expect(traversalRes.status).toBe(404);
    } finally {
      bundle.shutdown();
    }
  });
});
