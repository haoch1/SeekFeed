import { describe, expect, test } from 'bun:test';
import { SeekFeedDB } from '../src/core/db';
import { MatcherService, roundRobinBySubId } from '../src/core/matcher';
import { parseRssFeedXml, RssService } from '../src/core/rss';

const SAMPLE_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>NodeSeek</title>
    <item>
      <title><![CDATA[出 DMIT LAX EB 传家宝 &amp; 优惠]]></title>
      <link>https://www.nodeseek.com/post-50001-1</link>
      <guid>https://www.nodeseek.com/post-50001-1</guid>
      <category>trade</category>
      <dc:creator>alice</dc:creator>
      <pubDate>Sun, 06 Dec 2026 08:15:00 GMT</pubDate>
      <description><![CDATA[<p>带原邮出 <b>LAX EB</b>，明盘 500</p>]]></description>
    </item>
    <item>
      <title>求购 DMIT LAX EB</title>
      <link>https://www.nodeseek.com/post-50002-1</link>
      <guid>https://www.nodeseek.com/post-50002-1</guid>
      <category>trade</category>
      <dc:creator>bob</dc:creator>
      <pubDate>Sun, 06 Dec 2026 08:20:00 GMT</pubDate>
      <description>收一台看看</description>
    </item>
    <item>
      <title>无效帖子缺少ID</title>
      <link>https://example.com/no-id</link>
    </item>
  </channel>
</rss>`;

describe('RSS Parsing, Conditional 304, Pre-compiled Matcher & Round-Robin', () => {
  test('parses RSS items, decodes HTML, and handles 304 Not Modified without losing content', async () => {
    const db = new SeekFeedDB(':memory:');
    db.createKeywordSub({ keyword1: 'DMIT', keyword2: 'LAX', exclude_keywords: '求购', category: 'trade', enabled: 1 });

    const parsed = parseRssFeedXml(SAMPLE_RSS);
    expect(parsed.received).toBe(3);
    expect(parsed.items.length).toBe(2);
    expect(parsed.invalid).toBe(1);
    expect(parsed.items[0].title).toBe('出 DMIT LAX EB 传家宝 & 优惠');
    expect(parsed.items[0].memo).toBe('带原邮出 LAX EB，明盘 500');

    let calls = 0;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      calls++;
      const headers = (init?.headers || {}) as Record<string, string>;
      if (calls === 1) {
        return new Response(SAMPLE_RSS, {
          status: 200,
          headers: { ETag: '"etag-v1"', 'Last-Modified': 'Sun, 06 Dec 2026 08:30:00 GMT' },
        });
      }
      expect(headers['If-None-Match']).toBe('"etag-v1"');
      return new Response(null, { status: 304 });
    }) as typeof fetch;

    try {
      const rss = new RssService(db);
      const first = await rss.fetchAndSync();
      expect(first.status).toBe('ok');
      expect(first.inserted).toBe(2);

      const second = await rss.fetchAndSync();
      expect(second.status).toBe('not_modified');
      expect(second.httpStatus).toBe(304);
    } finally {
      globalThis.fetch = origFetch;
    }

    const matcher = new MatcherService(db);
    const pushedIds: number[] = [];
    db.updateBaseConfig({ bot_token: '123456:TokenABCDEFGHIJKLMNO', chat_id: '100', telegram_mode: 'polling' });
    const matchRes = await matcher.runMatchAndPush(async (post) => {
      pushedIds.push(post.post_id);
      return true;
    });
    expect(matchRes.scanned).toBe(2);
    expect(matchRes.matched).toBe(1);
    expect(matchRes.missed).toBe(1); // #50002 被 exclude_keywords "求购" 过滤
    expect(pushedIds).toEqual([50001]);

    db.close();
  });

  test('interleaves queued pushes cleanly round-robin across subscriptions', () => {
    const posts = [
      { post_id: 1, sub_id: 10 },
      { post_id: 2, sub_id: 10 },
      { post_id: 3, sub_id: 20 },
      { post_id: 4, sub_id: 30 },
    ] as any;
    const ordered = roundRobinBySubId(posts).map((p) => p.post_id);
    expect(ordered).toEqual([1, 3, 4, 2]);
  });
});
