import type { Database } from 'bun:sqlite';

const DAY = 86400000, HOUR = 3600000;
const NON_ASCII = /[^\x00-\x7f]/;
const normalized = (text: string) =>
    NON_ASCII.test(text) ? text.normalize('NFKC').toLocaleLowerCase('zh-CN') : text.toLowerCase();

function ranked(map: Map<string, number>, key: string) {
    const list: Array<Record<string, any> & { count: number }> = [];
    for (const [value, count] of map) {
        list.push({ [key]: value, count });
    }
    list.sort((a, b) => b.count - a.count || String(a[key]).localeCompare(String(b[key])));
    return list;
}

// Literal matching, once per post per term. Comparison terms may overlap.
export function getKeywordAnalytics(db: Database, terms: string[], date: string, offset: number, scope: 'title' | 'content', now = new Date()) {
    const shift = offset * 60000;
    const start = Date.parse(`${date}T00:00:00Z`) - shift;
    const dayEnd = start + DAY;
    const nowMs = now.getTime();
    const end = Math.min(dayEnd, nowMs);
    const elapsed = Math.max(0, end - start);
    const first = start - 6 * DAY;
    const prevStart = start - DAY;
    const prevEnd = prevStart + elapsed;
    const dayCutoff = end + (end === nowMs ? 1 : 0);

    // Tight 2-bound julianday(pub_date) range leverages idx_posts_publication_time directly.
    const includeMemo = scope === 'content';
    const useNowUpperBound = nowMs < dayEnd;
    const upperOp = useNowUpperBound ? '<=' : '<';
    const upperIso = (useNowUpperBound ? now : new Date(dayEnd)).toISOString();
    const firstIso = new Date(first).toISOString();

    type Row = { title: string; memo?: string; creator: string; category: string; time: number };
    const selectColumns = includeMemo
        ? `title, COALESCE(memo, '') AS memo, COALESCE(creator, '') AS creator, COALESCE(category, '') AS category, ROUND((julianday(pub_date) - 2440587.5) * 86400000) AS time`
        : `title, COALESCE(creator, '') AS creator, COALESCE(category, '') AS category, ROUND((julianday(pub_date) - 2440587.5) * 86400000) AS time`;

    const stmt = db.query(`SELECT ${selectColumns} FROM posts
        WHERE julianday(pub_date) >= julianday(?) AND julianday(pub_date) ${upperOp} julianday(?)`);

    const hourAvailability = Array.from({ length: 24 }, (_, hour) => start + hour * HOUR <= nowMs);
    const dailyDates = Array.from({ length: 7 }, (_, index) => new Date(first + index * DAY + shift).toISOString().slice(0, 10));

    // Denominators use exactly the same publication-time cohort and cutoff as each keyword.
    const baseline = {
        hourly: hourAvailability.map((available, hour) => ({ hour, count: 0, available })),
        daily: dailyDates.map(dayDate => ({ date: dayDate, count: 0 })),
    };

    const queries = terms.map(normalized);
    const termCount = terms.length;
    const accumulators = terms.map(term => ({
        term,
        total: 0,
        previous: 0,
        authors: new Map<string, number>(),
        categories: new Map<string, number>(),
        hourly: hourAvailability.map((available, hour) => ({ hour, count: 0, available })),
        daily: dailyDates.map(dayDate => ({ date: dayDate, count: 0 })),
    }));

    const overlaps: Array<{ terms: [string, string]; count: number; left: number; right: number }> = [];
    for (let i = 0; i < termCount; i++) {
        for (let j = i + 1; j < termCount; j++) {
            overlaps.push({ terms: [terms[i], terms[j]], count: 0, left: i, right: j });
        }
    }

    let totalPosts = 0;
    const matchedFlags = new Uint8Array(termCount);

    for (const row of stmt.iterate(firstIso, upperIso) as Iterable<Row>) {
        const time = row.time;
        const dayBucket = Math.min(6, Math.max(0, Math.floor((time - first) / DAY)));
        baseline.daily[dayBucket].count++;

        const isToday = time >= start && time < dayCutoff;
        let hourBucket = -1;
        if (isToday) {
            totalPosts++;
            hourBucket = Math.floor((time - start) / HOUR);
            if (hourBucket >= 0 && hourBucket < 24) {
                baseline.hourly[hourBucket].count++;
            }
        }

        if (termCount === 0) continue;

        const text = normalized(includeMemo ? `${row.title}\n${row.memo || ''}` : row.title);
        const isPrevious = time >= prevStart && time < prevEnd;
        const author = isToday ? row.creator.trim() : '';
        let todayMatches = 0;

        for (let i = 0; i < termCount; i++) {
            const hit = text.includes(queries[i]);
            matchedFlags[i] = hit ? 1 : 0;
            if (!hit) continue;

            const acc = accumulators[i];
            acc.daily[dayBucket].count++;
            if (isPrevious) acc.previous++;
            if (isToday) {
                todayMatches++;
                acc.total++;
                if (hourBucket >= 0 && hourBucket < 24) {
                    acc.hourly[hourBucket].count++;
                }
                if (author) {
                    acc.authors.set(author, (acc.authors.get(author) || 0) + 1);
                }
                acc.categories.set(row.category, (acc.categories.get(row.category) || 0) + 1);
            }
        }

        if (todayMatches >= 2) {
            for (const pair of overlaps) {
                if (matchedFlags[pair.left] && matchedFlags[pair.right]) {
                    pair.count++;
                }
            }
        }
    }

    const series = accumulators.map(acc => {
        let peakHour = -1;
        let peakCount = 0;
        for (let h = 0; h < 24; h++) {
            const count = acc.hourly[h].count;
            if (count > peakCount) {
                peakCount = count;
                peakHour = h;
            }
        }
        return {
            term: acc.term,
            total: acc.total,
            previous: acc.previous,
            authors: acc.authors.size,
            categoryCount: acc.categories.size,
            hourly: acc.hourly,
            daily: acc.daily,
            peak: peakCount > 0 ? { hour: peakHour, count: peakCount } : null,
            categories: ranked(acc.categories, 'category'),
            topAuthors: ranked(acc.authors, 'creator').slice(0, 50) as { creator: string; count: number }[],
        };
    });

    const earliest = db.query('SELECT MIN(julianday(pub_date)) AS value FROM posts WHERE julianday(pub_date) <= julianday(?)').get(now.toISOString()) as { value: number | null };

    return {
        date, offset, scope, from: new Date(start).toISOString(), to: new Date(end).toISOString(), partial: elapsed < DAY,
        totalPosts, baseline, series,
        overlaps: overlaps.map(({ terms: pairTerms, count }) => ({ terms: pairTerms, count })),
        coverageFrom: earliest.value === null ? null : new Date((earliest.value - 2440587.5) * DAY).toISOString(),
    };
}
