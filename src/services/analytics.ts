import type { Database } from 'bun:sqlite';

const DAY = 86400000;
const HOUR = 3600000;
const UNIX_EPOCH_JD = 2440587.5;
const DIGIT_ONLY = /^\d+$/;
const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' });
const stopWords = new Set('一个 这个 什么 有没有 一下 现在 自己 可以 就是 怎么 不是 还是 还有 已经 分享 大家 最近 今天 大佬 关于 目前 问题 求助 请问 知道 没有 感觉 比较 如何 有人 但是 或者 一些 你们 他们 发现 看到 东西 这里 那么 这样 需要 多少 我们 继续 the for and with from http https com www nodeseek'.split(' '));
const titleCacheLimit = 5500;
const titleCache = new Map<string, Set<string>>();

function wordsInTitle(title: string) {
    const cached = titleCache.get(title);
    if (cached) return cached;
    const terms = new Set<string>();
    for (const { segment, isWordLike } of segmenter.segment(title.normalize('NFKC').toLowerCase())) {
        if (isWordLike && segment.length >= 2 && segment.length <= 20 && !DIGIT_ONLY.test(segment) && !stopWords.has(segment)) {
            terms.add(segment);
        }
    }
    // Reuse the terms for overlapping date ranges and refreshes. Keep long input out of the cache.
    if (title.length <= 160 && terms.size <= 24) {
        if (titleCache.size >= titleCacheLimit) titleCache.delete(titleCache.keys().next().value!);
        titleCache.set(title, terms);
    }
    return terms;
}

function collectTitleTopics(titles: Iterable<{ title: string }>, totalPosts: number) {
    const counts = new Map<string, number>();
    let sample = 0;
    for (const { title } of titles) {
        sample++;
        for (const term of wordsInTitle(title)) {
            counts.set(term, (counts.get(term) || 0) + 1);
        }
    }
    const terms: { term: string; count: number }[] = [];
    for (const [term, count] of counts) {
        if (count >= 2) terms.push({ term, count });
    }
    terms.sort((a, b) => b.count - a.count || a.term.localeCompare(b.term));
    return { sample, limited: totalPosts > sample, terms: terms.slice(0, 12) };
}

function compareBinary(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

type CohortRow = {
    jd: number;
    category: string;
    creator: string;
    push_status: number;
    sub_id: number | null;
    push_jd: number | null;
};

type SubscriptionRow = {
    id: number;
    keyword1: string | null;
    keyword2: string | null;
    keyword3: string | null;
    creator: string | null;
    category: string | null;
    enabled: number;
};

export function getAnalytics(db: Database, days: number, offset: number, now = new Date(), category = '') {
    const end = now.getTime();
    const shift = offset * 60000;
    const midnight = Math.floor((end + shift) / DAY) * DAY - shift;
    const to = now.toISOString();
    let start = midnight - Math.max(0, days - 1) * DAY;
    if (days === 0) {
        const earliest = db.query('SELECT MIN(julianday(pub_date)) AS date FROM posts WHERE julianday(pub_date) <= julianday(?)').get(to) as { date: number | null };
        if (earliest.date !== null) start = Math.min(midnight, Math.floor(((earliest.date - UNIX_EPOCH_JD) * DAY + shift + 1) / DAY) * DAY - shift);
    }
    const from = new Date(start).toISOString();
    const fromJd = start / DAY + UNIX_EPOCH_JD;

    const stepDays = Math.max(1, Math.ceil((midnight - start + DAY) / DAY / 60));
    const step = days === -1 ? HOUR : stepDays * DAY;
    const bucketCount = Math.floor((end - start) / step) + 1;

    // All panels describe the same cohort, selected by publication time via idx_posts_publication_time / idx_posts_category_pub.
    const dateScope = 'julianday(pub_date) >= julianday(?) AND julianday(pub_date) <= julianday(?)';
    const scope = dateScope + (category ? ' AND category = ?' : '');
    const cohort = category ? [from, to, category] : [from, to];

    // Single streaming pass over the indexed cohort replaces 8 separate full-cohort scans.
    const cohortStmt = db.query(`SELECT julianday(pub_date) AS jd, category, creator, push_status, sub_id,
        CASE WHEN push_status = 3 AND push_date IS NOT NULL THEN julianday(push_date) ELSE NULL END AS push_jd
        FROM posts WHERE ${scope}`);

    let posts = 0;
    let matched = 0;
    let pushed = 0;
    let pending = 0;
    let unmatched = 0;
    let unprocessed = 0;

    const categoryMap = new Map<string, { count: number; matched: number; pushed: number; authors: Set<string> }>();
    const authorMap = new Map<string, { count: number; matched: number }>();
    const activityGrid = new Int32Array(7 * 24);
    const bucketMap = new Map<number, { count: number; matched: number }>();
    const subHits = new Map<number, { matched: number; pushed: number }>();
    const latencies: number[] = [];
    let latencySum = 0;
    let underMinute = 0;
    let underFive = 0;
    let underFifteen = 0;
    let overFifteen = 0;

    for (const row of cohortStmt.iterate(...cohort) as Iterable<CohortRow>) {
        posts++;
        const status = row.push_status;
        const isMatched = status === 1 || status === 3;
        const isPushed = status === 3;
        if (isMatched) matched++;
        if (isPushed) pushed++;
        else if (status === 1) pending++;
        else if (status === 2) unmatched++;
        else if (status === 0) unprocessed++;

        const trimmedCreator = row.creator ? row.creator.trim() : '';

        let catEntry = categoryMap.get(row.category);
        if (!catEntry) {
            catEntry = { count: 0, matched: 0, pushed: 0, authors: new Set() };
            categoryMap.set(row.category, catEntry);
        }
        catEntry.count++;
        if (isMatched) catEntry.matched++;
        if (isPushed) catEntry.pushed++;
        if (trimmedCreator) catEntry.authors.add(trimmedCreator);

        if (trimmedCreator) {
            let authorEntry = authorMap.get(trimmedCreator);
            if (!authorEntry) {
                authorEntry = { count: 0, matched: 0 };
                authorMap.set(trimmedCreator, authorEntry);
            }
            authorEntry.count++;
            if (isMatched) authorEntry.matched++;
        }

        const ms = Math.round((row.jd - UNIX_EPOCH_JD) * DAY);
        const localMs = ms + shift;
        const dayIndex = Math.floor(localMs / DAY);
        const weekday = ((dayIndex + 4) % 7 + 7) % 7;
        const hour = Math.floor((localMs - dayIndex * DAY) / HOUR);
        activityGrid[weekday * 24 + hour]++;

        const bucket = Math.trunc(((row.jd - fromJd) * DAY + 1) / step);
        let bucketEntry = bucketMap.get(bucket);
        if (!bucketEntry) {
            bucketEntry = { count: 0, matched: 0 };
            bucketMap.set(bucket, bucketEntry);
        }
        bucketEntry.count++;
        if (isMatched) bucketEntry.matched++;

        if (isMatched && row.sub_id !== null) {
            let hit = subHits.get(row.sub_id);
            if (!hit) {
                hit = { matched: 0, pushed: 0 };
                subHits.set(row.sub_id, hit);
            }
            hit.matched++;
            if (isPushed) hit.pushed++;
        }

        if (isPushed && row.push_jd !== null && row.push_jd >= row.jd) {
            const seconds = Math.round((row.push_jd - row.jd) * 86400000) / 1000;
            latencies.push(seconds);
            latencySum += seconds;
            if (seconds < 60) underMinute++;
            else if (seconds < 300) underFive++;
            else if (seconds < 900) underFifteen++;
            else overFifteen++;
        }
    }

    const totals: Record<string, number> = {
        posts,
        matched,
        pushed,
        pending,
        unmatched,
        unprocessed,
        authors: authorMap.size,
    };

    const categories: { category: string; count: number; authors: number; matched: number; pushed: number }[] = [];
    for (const [name, entry] of categoryMap) {
        categories.push({
            category: name,
            count: entry.count,
            authors: entry.authors.size,
            matched: entry.matched,
            pushed: entry.pushed,
        });
    }
    categories.sort((a, b) => b.count - a.count || compareBinary(a.category, b.category));

    const availableCategories = category
        ? db.query(`SELECT category, COUNT(*) AS count FROM posts WHERE ${dateScope} GROUP BY category ORDER BY count DESC, category`).all(from, to) as { category: string; count: number }[]
        : categories.map(({ category: name, count }) => ({ category: name, count }));

    const allAuthors: { creator: string; count: number; matched: number }[] = [];
    const bandAuthors = [0, 0, 0, 0];
    const bandPosts = [0, 0, 0, 0];
    for (const [creator, entry] of authorMap) {
        allAuthors.push({ creator, count: entry.count, matched: entry.matched });
        const band = entry.count === 1 ? 0 : entry.count < 5 ? 1 : entry.count < 10 ? 2 : 3;
        bandAuthors[band]++;
        bandPosts[band] += entry.count;
    }
    allAuthors.sort((a, b) => b.count - a.count || compareBinary(a.creator, b.creator));
    const authors = allAuthors.slice(0, 50);

    const authorDistribution: { band: number; authors: number; posts: number }[] = [];
    for (let band = 0; band < 4; band++) {
        if (bandAuthors[band] > 0) {
            authorDistribution.push({ band, authors: bandAuthors[band], posts: bandPosts[band] });
        }
    }

    const activity: { weekday: number; hour: number; count: number }[] = [];
    for (let weekday = 0; weekday < 7; weekday++) {
        const base = weekday * 24;
        for (let hour = 0; hour < 24; hour++) {
            const count = activityGrid[base + hour];
            if (count > 0) activity.push({ weekday, hour, count });
        }
    }

    const trend: { time: string; count: number; matched: number }[] = [];
    if (days === -1) {
        for (let bucket = 0; bucket < bucketCount; bucket++) {
            const entry = bucketMap.get(bucket);
            trend.push({
                time: new Date(start + bucket * step).toISOString(),
                count: entry?.count || 0,
                matched: entry?.matched || 0,
            });
        }
    } else if (bucketMap.size > 0) {
        const sortedBuckets = Array.from(bucketMap.keys()).sort((a, b) => a - b);
        for (const bucket of sortedBuckets) {
            const entry = bucketMap.get(bucket)!;
            trend.push({
                time: new Date(start + bucket * step).toISOString(),
                count: entry.count,
                matched: entry.matched,
            });
        }
    }

    const subRows = db.query('SELECT id, keyword1, keyword2, keyword3, creator, category, enabled FROM keywords_sub').all() as SubscriptionRow[];
    let activeSubs = 0;
    let activeWithHits = 0;
    const seenSubIds = new Set<number>();
    const rankingRows: Array<{
        id: number;
        keyword1: string | null;
        keyword2: string | null;
        keyword3: string | null;
        creator: string | null;
        category: string | null;
        enabled: number | null;
        deleted: number;
        matched: number;
        pushed: number;
    }> = [];

    for (const sub of subRows) {
        seenSubIds.add(sub.id);
        const hit = subHits.get(sub.id);
        if (sub.enabled === 1) {
            activeSubs++;
            if (hit) activeWithHits++;
        }
        rankingRows.push({
            id: sub.id,
            keyword1: sub.keyword1,
            keyword2: sub.keyword2,
            keyword3: sub.keyword3,
            creator: sub.creator,
            category: sub.category,
            enabled: sub.enabled,
            deleted: 0,
            matched: hit?.matched || 0,
            pushed: hit?.pushed || 0,
        });
    }
    for (const [subId, hit] of subHits) {
        if (seenSubIds.has(subId)) continue;
        rankingRows.push({
            id: subId,
            keyword1: null,
            keyword2: null,
            keyword3: null,
            creator: null,
            category: null,
            enabled: null,
            deleted: 1,
            matched: hit.matched,
            pushed: hit.pushed,
        });
    }
    rankingRows.sort((a, b) => b.matched - a.matched || a.id - b.id);
    const ranking = rankingRows.slice(0, 8);
    const subscriptions = { total: subRows.length, active: activeSubs };
    const ruleStats = { active: activeSubs, withHits: activeWithHits };

    const topics = posts === 0
        ? { sample: 0, limited: false, terms: [] as { term: string; count: number }[] }
        : collectTitleTopics(
            db.query(`SELECT title FROM posts WHERE ${scope} ORDER BY julianday(pub_date) DESC, id DESC LIMIT 5000`).iterate(...cohort) as Iterable<{ title: string }>,
            posts,
        );

    let delivery: {
        samples: number; average: number | null; median: number | null; p90: number | null;
        underMinute: number; underFive: number; underFifteen: number; overFifteen: number;
    };
    const n = latencies.length;
    if (n === 0) {
        delivery = { samples: 0, average: null, median: null, p90: null, underMinute: 0, underFive: 0, underFifteen: 0, overFifteen: 0 };
    } else {
        latencies.sort((a, b) => a - b);
        const median = (latencies[Math.floor((n - 1) / 2)] + latencies[Math.floor(n / 2)]) / 2;
        const p90 = latencies[Math.floor((n * 9 + 9) / 10) - 1];
        delivery = {
            samples: n,
            average: latencySum / n,
            median,
            p90,
            underMinute,
            underFive,
            underFifteen,
            overFifteen,
        };
    }

    return { period: { days, offset, from, to, category, stepDays, calendarDays: Math.round((midnight - start) / DAY) + 1, hourly: days === -1 }, totals, trend, categories, availableCategories, authors, authorDistribution, activity, subscriptions, ranking, ruleStats, topics, delivery };
}
