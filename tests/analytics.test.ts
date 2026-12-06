import { describe, expect, test } from 'bun:test';
import { getCohortAnalytics, getKeywordAnalytics } from '../src/core/analytics';
import { SeekFeedDB } from '../src/core/db';

describe('Single-Pass Analytics & Keyword Diagnostics', () => {
  test('computes cohort metrics accurately and strips private fields for guests', () => {
    const db = new SeekFeedDB(':memory:');
    const sub = db.createKeywordSub({ keyword1: 'DMIT', enabled: 1 });

    db.createPost({
      post_id: 1,
      title: 'DMIT LAX Pro 发布测评',
      memo: '电信联通表现很好',
      category: 'review',
      creator: 'alice',
      push_status: 3,
      sub_id: sub.id,
      pub_date: '2026-12-05T02:15:00.000Z', // UTC+8 10:15
      push_date: '2026-12-05T02:16:00.000Z',
    });
    db.createPost({
      post_id: 2,
      title: '瓦工 The Plan 出售',
      memo: '原邮可出',
      category: 'trade',
      creator: 'bob',
      push_status: 2,
      sub_id: null,
      pub_date: '2026-12-05T02:45:00.000Z', // UTC+8 10:45
      push_date: null,
    });
    db.createPost({
      post_id: 3,
      title: 'DMIT Tokyo 补货讨论',
      memo: '关注一下',
      category: 'info',
      creator: 'alice',
      push_status: 1,
      sub_id: sub.id,
      pub_date: '2026-12-05T06:10:00.000Z', // UTC+8 14:10
      push_date: null,
      match_dismissed: 1,
    });

    const guestCohort = getCohortAnalytics(db, { days: 0, includePrivate: false });
    expect(guestCohort.summary.totalPosts).toBe(3);
    expect(guestCohort.summary.matchedPosts).toBeUndefined();
    expect(guestCohort.ruleStats).toBeUndefined();
    expect(guestCohort.authors[0]).toEqual({ creator: 'alice', count: 2, share: 66.7 });
    expect(guestCohort.heatmap.maxCell).toBe(2);

    const adminCohort = getCohortAnalytics(db, { days: 0, includePrivate: true });
    expect(adminCohort.summary.matchedPosts).toBe(2);
    expect(adminCohort.summary.pushedPosts).toBe(1);
    expect(adminCohort.summary.visibleMatchedPosts).toBe(1);
    expect(adminCohort.ruleStats?.[0].totalMatched).toBe(2);

    const kw = getKeywordAnalytics(db, { query: 'DMIT', date: '2026-12-05', days: 3650 });
    expect(kw.summary.totalMatches).toBe(2);
    expect(kw.summary.selectedDateMatches).toBe(2);
    expect(kw.hourly[10].count).toBe(1);
    expect(kw.hourly[14].count).toBe(1);

    db.close();
  });
});
