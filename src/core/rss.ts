import { getDefaultRssUrl, getRssFetchTimeoutMs } from './config';
import type { SeekFeedDB } from './db';
import { logger } from './logger';
import type { RSSItem } from './types';

interface ConditionalMeta {
  etag?: string;
  lastModified?: string;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const cp = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(cp) && cp > 0 ? String.fromCodePoint(cp) : full;
    }
    if (entity.startsWith('#')) {
      const cp = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 ? String.fromCodePoint(cp) : full;
    }
    return NAMED_ENTITIES[entity] ?? full;
  });
}

function unwrapCdata(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('<![CDATA[') && trimmed.endsWith(']]>')) {
    return trimmed.slice(9, -3);
  }
  return trimmed;
}

function extractTag(block: string, tagNames: string[]): string {
  for (const tag of tagNames) {
    const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = block.match(new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}>`, 'i'));
    if (match && match[1] !== undefined) {
      return decodeHtmlEntities(unwrapCdata(match[1])).trim();
    }
  }
  return '';
}

function extractAtomLink(block: string): string {
  const attrMatch = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (attrMatch?.[1]) return decodeHtmlEntities(attrMatch[1].trim());
  return extractTag(block, ['link']);
}

function stripHtmlTags(raw: string): string {
  return decodeHtmlEntities(
    raw
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<\/?(?:p|div|li|br|hr|h[1-6]|tr|td|th|blockquote)[^>]*>/gi, ' ')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractPostIdFromItem(link: string, guid: string): number {
  const sources = [link, guid];
  for (const src of sources) {
    if (!src) continue;
    const postMatch = src.match(/post-(\d+)/i) || src.match(/\/(\d+)(?:[/?#]|$)/);
    if (postMatch?.[1]) {
      const id = Number.parseInt(postMatch[1], 10);
      if (Number.isInteger(id) && id > 0) return id;
    }
    if (/^\d+$/.test(src.trim())) {
      const id = Number.parseInt(src.trim(), 10);
      if (Number.isInteger(id) && id > 0) return id;
    }
  }
  return 0;
}

export function parseRssFeedXml(xml: string): { items: RSSItem[]; received: number; invalid: number } {
  const items: RSSItem[] = [];
  const rawBlocks = xml.match(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi) ?? [];
  let invalid = 0;

  for (const block of rawBlocks) {
    const title = stripHtmlTags(extractTag(block, ['title'])).slice(0, 500);
    const link = extractAtomLink(block);
    const guid = extractTag(block, ['guid', 'id']);
    const postId = extractPostIdFromItem(link, guid);

    if (!title || postId <= 0) {
      invalid++;
      continue;
    }

    const rawDesc = extractTag(block, ['content:encoded', 'description', 'summary', 'content']);
    const memo = stripHtmlTags(rawDesc).slice(0, 1500);
    const category = stripHtmlTags(extractTag(block, ['category', 'dc:subject'])) || 'daily';
    const creator = stripHtmlTags(extractTag(block, ['dc:creator', 'author', 'name'])) || 'anonymous';
    const rawDate = extractTag(block, ['pubDate', 'published', 'updated', 'dc:date']);
    const parsedDate = rawDate ? new Date(rawDate) : new Date();
    const pubDate = Number.isNaN(parsedDate.getTime()) ? new Date().toISOString() : parsedDate.toISOString();

    items.push({
      postId,
      title,
      memo,
      category: category.slice(0, 100),
      creator: creator.slice(0, 100),
      pubDate,
      link: link || `https://www.nodeseek.com/post-${postId}-1`,
    });
  }

  return { items, received: rawBlocks.length, invalid };
}

export class RssService {
  private conditionalCache = new Map<string, ConditionalMeta>();

  constructor(private db: SeekFeedDB) {}

  clearConditionalCache(): void {
    this.conditionalCache.clear();
  }

  async fetchAndSync(options: { bypassConditional?: boolean } = {}): Promise<{
    status: 'ok' | 'not_modified' | 'error';
    httpStatus: number | null;
    received: number;
    accepted: number;
    inserted: number;
    updated: number;
    invalid: number;
    durationMs: number;
    errorCode?: string | null;
    errorMessage?: string | null;
  }> {
    const startedIso = new Date().toISOString();
    const startMs = performance.now();
    const config = this.db.getBaseConfig();
    const rssUrl = (config?.rss_url || getDefaultRssUrl()).trim();
    const rssProxy = config?.rss_proxy?.trim() || '';
    const hasSubscriptions = this.db.getEnabledKeywordSubs().length > 0;

    const targetUrl =
      rssProxy && (rssProxy.endsWith('=') || rssProxy.endsWith('/'))
        ? `${rssProxy}${encodeURIComponent(rssUrl)}`
        : rssUrl;

    const headers: Record<string, string> = {
      'User-Agent': 'SeekFeed/2.0 (+https://github.com/haoch1/SeekFeed)',
      Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9',
    };

    const meta = !options.bypassConditional ? this.conditionalCache.get(rssUrl) : undefined;
    if (meta?.etag) headers['If-None-Match'] = meta.etag;
    if (meta?.lastModified) headers['If-Modified-Since'] = meta.lastModified;

    const fetchOpts: RequestInit & { proxy?: string } = {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(getRssFetchTimeoutMs()),
    };

    if (rssProxy && !rssProxy.endsWith('=') && !rssProxy.endsWith('/')) {
      fetchOpts.proxy = rssProxy;
    }

    try {
      const response = await fetch(targetUrl, fetchOpts);
      const durationMs = performance.now() - startMs;

      if (response.status === 304) {
        this.db.recordCollectionRun({
          source: 'rss',
          started_at: startedIso,
          duration_ms: durationMs,
          status: 'not_modified',
          received: 0,
          accepted: 0,
          inserted: 0,
          updated: 0,
          invalid: 0,
          pages: 1,
          http_status: 304,
        });
        return {
          status: 'not_modified',
          httpStatus: 304,
          received: 0,
          accepted: 0,
          inserted: 0,
          updated: 0,
          invalid: 0,
          durationMs: Math.round(durationMs),
        };
      }

      if (!response.ok) {
        const errCode = `HTTP_${response.status}`;
        this.db.recordCollectionRun({
          source: 'rss',
          started_at: startedIso,
          duration_ms: durationMs,
          status: 'error',
          received: 0,
          accepted: 0,
          inserted: 0,
          updated: 0,
          invalid: 0,
          pages: 1,
          error_code: errCode,
          http_status: response.status,
        });
        return {
          status: 'error',
          httpStatus: response.status,
          received: 0,
          accepted: 0,
          inserted: 0,
          updated: 0,
          invalid: 0,
          durationMs: Math.round(durationMs),
          errorCode: errCode,
          errorMessage: `RSS 源返回状态码 ${response.status}`,
        };
      }

      const nextEtag = response.headers.get('etag') || undefined;
      const nextLastMod = response.headers.get('last-modified') || undefined;
      if (nextEtag || nextLastMod) {
        this.conditionalCache.set(rssUrl, { etag: nextEtag, lastModified: nextLastMod });
      }

      const xml = await response.text();
      const parsed = parseRssFeedXml(xml);
      const syncResult = this.db.syncRSSPosts(parsed.items, { hasSubscriptions });
      const totalDurationMs = performance.now() - startMs;

      this.db.recordCollectionRun({
        source: 'rss',
        started_at: startedIso,
        duration_ms: totalDurationMs,
        status: 'ok',
        received: parsed.received,
        accepted: parsed.items.length,
        inserted: syncResult.inserted,
        updated: syncResult.updated,
        invalid: parsed.invalid,
        pages: 1,
        http_status: response.status,
      });

      return {
        status: 'ok',
        httpStatus: response.status,
        received: parsed.received,
        accepted: parsed.items.length,
        inserted: syncResult.inserted,
        updated: syncResult.updated,
        invalid: parsed.invalid,
        durationMs: Math.round(totalDurationMs),
      };
    } catch (err) {
      const durationMs = performance.now() - startMs;
      const msg = err instanceof Error ? err.message : String(err);
      const errCode = msg.toLowerCase().includes('timeout') || msg.toLowerCase().includes('abort') ? 'TIMEOUT' : 'FETCH_ERROR';
      logger.warn(`RSS 抓取失败 (${rssUrl}): ${msg}`);
      this.db.recordCollectionRun({
        source: 'rss',
        started_at: startedIso,
        duration_ms: durationMs,
        status: 'error',
        received: 0,
        accepted: 0,
        inserted: 0,
        updated: 0,
        invalid: 0,
        pages: 0,
        error_code: errCode,
        http_status: null,
      });
      return {
        status: 'error',
        httpStatus: null,
        received: 0,
        accepted: 0,
        inserted: 0,
        updated: 0,
        invalid: 0,
        durationMs: Math.round(durationMs),
        errorCode: errCode,
        errorMessage: msg,
      };
    }
  }
}
