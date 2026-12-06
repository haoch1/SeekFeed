import { getCategoryLabel } from './config';
import type { SeekFeedDB } from './db';
import type { KeywordSub, Post, SearchMode } from './types';

interface AnalyticsCacheEntry<T> {
  version: string;
  expiresAt: number;
  data: T;
}

const analyticsCache = new Map<string, AnalyticsCacheEntry<unknown>>();
const UTC8_OFFSET_MS = 8 * 3600_000;

function toUtc8DateKey(isoOrDate: string): string | null {
  const ms = Date.parse(isoOrDate);
  if (Number.isNaN(ms)) return null;
  const shifted = new Date(ms + UTC8_OFFSET_MS);
  return shifted.toISOString().slice(0, 10);
}

function toUtc8WeekdayHour(isoOrDate: string): { weekday: number; hour: number } | null {
  const ms = Date.parse(isoOrDate);
  if (Number.isNaN(ms)) return null;
  const shifted = new Date(ms + UTC8_OFFSET_MS);
  const rawDay = shifted.getUTCDay(); // 0=Sun..6=Sat
  const weekday = rawDay === 0 ? 6 : rawDay - 1; // 0=Mon..6=Sun
  const hour = shifted.getUTCHours();
  return { weekday, hour };
}

function getTodayUtc8Key(): string {
  return new Date(Date.now() + UTC8_OFFSET_MS).toISOString().slice(0, 10);
}

export interface CohortAnalyticsResult {
  days: number;
  summary: {
    totalPosts: number;
    todayPosts: number;
    activeCategories: number;
    activeAuthors: number;
    matchedPosts?: number;
    pushedPosts?: number;
    visibleMatchedPosts?: number;
    todayMatched?: number;
    matchRate?: number;
    hitRate?: number;
  };
  daily: Array<{
    date: string;
    total: number;
    matched?: number;
    pushed?: number;
  }>;
  categories: Array<{
    category: string;
    label: string;
    count: number;
    share: number;
    matched?: number;
    pushed?: number;
  }>;
  authors: Array<{
    creator: string;
    count: number;
    share: number;
  }>;
  heatmap: {
    matrix: number[][];
    maxCell: number;
    peakWeekday: number;
    peakHour: number;
  };
  ruleStats?: Array<{
    id: number;
    label: string;
    enabled: number;
    totalMatched: number;
    pushed: number;
    pending: number;
  }>;
}

function formatSubRuleLabel(sub: KeywordSub): string {
  const parts = [sub.keyword1, sub.keyword2, sub.keyword3].filter((v): v is string => Boolean(v && v.trim()));
  if (parts.length > 0) return parts.join(' + ');
  if (sub.creator) return `@${sub.creator}`;
  if (sub.category) return `分类:${sub.category}`;
  return `规则 #${sub.id}`;
}

export function getCohortAnalytics(
  db: SeekFeedDB,
  options: { days?: number; includePrivate: boolean }
): CohortAnalyticsResult {
  const days = options.days && options.days > 0 ? Math.min(3650, Math.trunc(options.days)) : 0;
  const ver = db.getDataVersionSnapshot();
  const todayKey = getTodayUtc8Key();
  const cacheKey = `cohort:${days}:${options.includePrivate ? '1' : '0'}:${todayKey}`;
  const versionSig = `${ver.posts}:${ver.subs}`;
  const cached = analyticsCache.get(cacheKey);
  if (cached && cached.version === versionSig && Date.now() < cached.expiresAt) {
    return cached.data as CohortAnalyticsResult;
  }

  let whereSql = '';
  const params: string[] = [];
  if (days > 0) {
    const cutoffIso = new Date(Date.now() - days * 86400_000).toISOString();
    whereSql = 'WHERE julianday(pub_date) >= julianday(?)';
    params.push(cutoffIso);
  }

  const stmt = db.raw.query(
    `SELECT category, creator, push_status, sub_id, pub_date, match_dismissed
     FROM posts
     ${whereSql}
     ORDER BY julianday(pub_date) ASC, post_id ASC`
  );

  let totalPosts = 0;
  let todayPosts = 0;
  let matchedPosts = 0;
  let pushedPosts = 0;
  let visibleMatchedPosts = 0;
  let todayMatched = 0;

  const dailyMap = new Map<string, { total: number; matched: number; pushed: number }>();
  const categoryMap = new Map<string, { count: number; matched: number; pushed: number }>();
  const authorMap = new Map<string, number>();
  const ruleCounter = new Map<number, { matched: number; pushed: number; pending: number }>();
  const heatmapMatrix: number[][] = Array.from({ length: 7 }, () => Array(24).fill(0));

  for (const row of stmt.iterate(...params) as IterableIterator<{
    category: string;
    creator: string;
    push_status: number;
    sub_id: number | null;
    pub_date: string;
    match_dismissed: number;
  }>) {
    totalPosts++;
    const dateKey = toUtc8DateKey(row.pub_date);
    const isMatched = row.push_status === 1 || row.push_status === 3;
    const isPushed = row.push_status === 3;
    const isVisibleMatched = isMatched && row.match_dismissed === 0;

    if (isMatched) matchedPosts++;
    if (isPushed) pushedPosts++;
    if (isVisibleMatched) visibleMatchedPosts++;

    if (dateKey) {
      if (dateKey === todayKey) {
        todayPosts++;
        if (isMatched) todayMatched++;
      }
      let bucket = dailyMap.get(dateKey);
      if (!bucket) {
        bucket = { total: 0, matched: 0, pushed: 0 };
        dailyMap.set(dateKey, bucket);
      }
      bucket.total++;
      if (isMatched) bucket.matched++;
      if (isPushed) bucket.pushed++;
    }

    const wh = toUtc8WeekdayHour(row.pub_date);
    if (wh) {
      heatmapMatrix[wh.weekday][wh.hour]++;
    }

    const cat = row.category || 'other';
    let catStats = categoryMap.get(cat);
    if (!catStats) {
      catStats = { count: 0, matched: 0, pushed: 0 };
      categoryMap.set(cat, catStats);
    }
    catStats.count++;
    if (isMatched) catStats.matched++;
    if (isPushed) catStats.pushed++;

    if (row.creator) {
      authorMap.set(row.creator, (authorMap.get(row.creator) ?? 0) + 1);
    }

    if (options.includePrivate && row.sub_id !== null && isMatched) {
      let rc = ruleCounter.get(row.sub_id);
      if (!rc) {
        rc = { matched: 0, pushed: 0, pending: 0 };
        ruleCounter.set(row.sub_id, rc);
      }
      rc.matched++;
      if (isPushed) rc.pushed++;
      else rc.pending++;
    }
  }

  let maxCell = 0;
  let peakWeekday = 0;
  let peakHour = 0;
  for (let d = 0; d < 7; d++) {
    for (let h = 0; h < 24; h++) {
      const val = heatmapMatrix[d][h];
      if (val > maxCell) {
        maxCell = val;
        peakWeekday = d;
        peakHour = h;
      }
    }
  }

  const dailyKeys = Array.from(dailyMap.keys()).sort();
  const daily = dailyKeys.map((date) => {
    const b = dailyMap.get(date)!;
    return options.includePrivate
      ? { date, total: b.total, matched: b.matched, pushed: b.pushed }
      : { date, total: b.total };
  });

  const categories = Array.from(categoryMap.entries())
    .map(([category, st]) => ({
      category,
      label: getCategoryLabel(category),
      count: st.count,
      share: totalPosts > 0 ? Math.round((st.count / totalPosts) * 1000) / 10 : 0,
      ...(options.includePrivate ? { matched: st.matched, pushed: st.pushed } : {}),
    }))
    .sort((a, b) => b.count - a.count);

  const authors = Array.from(authorMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([creator, count]) => ({
      creator,
      count,
      share: totalPosts > 0 ? Math.round((count / totalPosts) * 1000) / 10 : 0,
    }));

  const summary: CohortAnalyticsResult['summary'] = {
    totalPosts,
    todayPosts,
    activeCategories: categoryMap.size,
    activeAuthors: authorMap.size,
  };

  if (options.includePrivate) {
    summary.matchedPosts = matchedPosts;
    summary.pushedPosts = pushedPosts;
    summary.visibleMatchedPosts = visibleMatchedPosts;
    summary.todayMatched = todayMatched;
    summary.matchRate = totalPosts > 0 ? Math.round((matchedPosts / totalPosts) * 1000) / 10 : 0;
    summary.hitRate = summary.matchRate;
  }

  const result: CohortAnalyticsResult = {
    days,
    summary,
    daily,
    categories,
    authors,
    heatmap: {
      matrix: heatmapMatrix,
      maxCell,
      peakWeekday,
      peakHour,
    },
  };

  if (options.includePrivate) {
    const subs = db.getAllKeywordSubs();
    result.ruleStats = subs
      .map((sub) => {
        const counts = ruleCounter.get(sub.id) ?? { matched: 0, pushed: 0, pending: 0 };
        return {
          id: sub.id,
          label: formatSubRuleLabel(sub),
          enabled: sub.enabled,
          totalMatched: counts.matched,
          pushed: counts.pushed,
          pending: counts.pending,
        };
      })
      .sort((a, b) => b.totalMatched - a.totalMatched);
  }

  if (analyticsCache.size > 64) analyticsCache.clear();
  analyticsCache.set(cacheKey, {
    version: versionSig,
    expiresAt: Date.now() + 120_000,
    data: result,
  });

  return result;
}

export interface KeywordAnalyticsResult {
  query: string;
  date: string;
  mode: SearchMode;
  summary: {
    totalMatches: number;
    selectedDateMatches: number;
    peakHour: number;
    peakHourCount: number;
    dailyAvg: number;
  };
  hourly: Array<{ hour: number; count: number }>;
  daily: Array<{ date: string; count: number }>;
  categories: Array<{ category: string; label: string; count: number }>;
  samplePosts: Array<{
    post_id: number;
    title: string;
    category: string;
    label: string;
    creator: string;
    pub_date: string;
  }>;
}

function matchesKeyword(title: string, memo: string, creator: string, query: string, mode: SearchMode): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  const hay = `${title}\n${memo}\n${creator}`.toLowerCase();
  if (mode === 'contains') {
    const terms = q.split(/\s+/).filter(Boolean);
    return terms.every((t) => hay.includes(t));
  }
  const terms = q.split(/\s+/).filter(Boolean);
  return terms.every((term) => {
    let idx = 0;
    for (const ch of term) {
      const found = hay.indexOf(ch, idx);
      if (found === -1) return false;
      idx = found + 1;
    }
    return true;
  });
}

export function getKeywordAnalytics(
  db: SeekFeedDB,
  options: { query: string; date?: string; days?: number; mode?: SearchMode; limit?: number }
): KeywordAnalyticsResult {
  const query = options.query.trim();
  const mode: SearchMode = options.mode === 'fuzzy' ? 'fuzzy' : 'contains';
  const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(options.date || '') ? (options.date as string) : getTodayUtc8Key();
  const days = options.days && options.days > 0 ? Math.min(365, Math.trunc(options.days)) : 30;
  const sampleLimit = Math.max(1, Math.min(100, Math.trunc(options.limit ?? 30)));

  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
  const dailyMap = new Map<string, number>();
  const catMap = new Map<string, number>();
  const samplePosts: KeywordAnalyticsResult['samplePosts'] = [];

  if (!query) {
    return {
      query: '',
      date: targetDate,
      mode,
      summary: { totalMatches: 0, selectedDateMatches: 0, peakHour: 0, peakHourCount: 0, dailyAvg: 0 },
      hourly,
      daily: [],
      categories: [],
      samplePosts,
    };
  }

  const ver = db.getDataVersionSnapshot();
  const cacheKey = `kw:${query.toLowerCase()}:${targetDate}:${days}:${mode}:${sampleLimit}`;
  const versionSig = String(ver.posts);
  const cached = analyticsCache.get(cacheKey);
  if (cached && cached.version === versionSig && Date.now() < cached.expiresAt) {
    return cached.data as KeywordAnalyticsResult;
  }

  const cutoffIso = new Date(Date.now() - Math.max(days, 30) * 86400_000).toISOString();
  const firstToken = query.split(/\s+/)[0] || query;
  const preLike = mode === 'contains' ? `%${firstToken.replace(/[\\%_]/g, '\\$&')}%` : null;

  const stmt = preLike
    ? db.raw.query(
        `SELECT post_id, title, memo, category, creator, pub_date
         FROM posts
         WHERE julianday(pub_date) >= julianday(?)
           AND (title LIKE ? ESCAPE '\\' OR memo LIKE ? ESCAPE '\\' OR creator LIKE ? ESCAPE '\\')
         ORDER BY julianday(pub_date) DESC, post_id DESC`
      )
    : db.raw.query(
        `SELECT post_id, title, memo, category, creator, pub_date
         FROM posts
         WHERE julianday(pub_date) >= julianday(?)
         ORDER BY julianday(pub_date) DESC, post_id DESC`
      );

  const iterator = (preLike
    ? stmt.iterate(cutoffIso, preLike, preLike, preLike)
    : stmt.iterate(cutoffIso)) as IterableIterator<Pick<Post, 'post_id' | 'title' | 'memo' | 'category' | 'creator' | 'pub_date'>>;

  let totalMatches = 0;
  let selectedDateMatches = 0;

  for (const row of iterator) {
    if (!matchesKeyword(row.title, row.memo, row.creator, query, mode)) continue;
    totalMatches++;

    const dateKey = toUtc8DateKey(row.pub_date);
    if (dateKey) {
      dailyMap.set(dateKey, (dailyMap.get(dateKey) ?? 0) + 1);
      if (dateKey === targetDate) {
        selectedDateMatches++;
        const wh = toUtc8WeekdayHour(row.pub_date);
        if (wh) hourly[wh.hour].count++;
      }
    }

    const cat = row.category || 'other';
    catMap.set(cat, (catMap.get(cat) ?? 0) + 1);

    if (samplePosts.length < sampleLimit) {
      samplePosts.push({
        post_id: row.post_id,
        title: row.title,
        category: cat,
        label: getCategoryLabel(cat),
        creator: row.creator,
        pub_date: row.pub_date,
      });
    }
  }

  let peakHour = 0;
  let peakHourCount = 0;
  for (const slot of hourly) {
    if (slot.count > peakHourCount) {
      peakHourCount = slot.count;
      peakHour = slot.hour;
    }
  }

  const daily = Array.from(dailyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, count]) => ({ date, count }));

  const categories = Array.from(catMap.entries())
    .map(([category, count]) => ({ category, label: getCategoryLabel(category), count }))
    .sort((a, b) => b.count - a.count);

  const result: KeywordAnalyticsResult = {
    query,
    date: targetDate,
    mode,
    summary: {
      totalMatches,
      selectedDateMatches,
      peakHour,
      peakHourCount,
      dailyAvg: daily.length > 0 ? Math.round((totalMatches / daily.length) * 10) / 10 : 0,
    },
    hourly,
    daily,
    categories,
    samplePosts,
  };

  if (analyticsCache.size > 64) analyticsCache.clear();
  analyticsCache.set(cacheKey, {
    version: versionSig,
    expiresAt: Date.now() + 60_000,
    data: result,
  });
  return result;
}
