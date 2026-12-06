import type { SeekFeedDB } from './db';
import { logger } from './logger';
import type { KeywordSub, Post } from './types';

interface CompiledRule {
  id: number;
  keywords: string[];
  creatorLower: string | null;
  categoriesLower: Set<string> | null;
  excludes: string[];
}

function splitCsvTerms(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[,，;\n]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function compileSubscriptionRule(sub: KeywordSub): CompiledRule | null {
  if (sub.enabled === 0) return null;
  const keywords = [sub.keyword1, sub.keyword2, sub.keyword3]
    .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
    .map((k) => k.trim().toLowerCase());

  const creatorLower = sub.creator?.trim() ? sub.creator.trim().toLowerCase() : null;
  const catList = splitCsvTerms(sub.category);
  const categoriesLower = catList.length > 0 ? new Set(catList) : null;
  const excludes = splitCsvTerms(sub.exclude_keywords);

  if (keywords.length === 0 && !creatorLower && !categoriesLower) {
    return null;
  }

  return {
    id: sub.id,
    keywords,
    creatorLower,
    categoriesLower,
    excludes,
  };
}

export function matchPostAgainstCompiledRule(
  post: Pick<Post, 'title' | 'memo' | 'creator' | 'category'>,
  rule: CompiledRule,
  onlyTitle: boolean
): boolean {
  if (rule.creatorLower && post.creator.toLowerCase() !== rule.creatorLower) {
    return false;
  }
  if (rule.categoriesLower && !rule.categoriesLower.has(post.category.toLowerCase())) {
    return false;
  }

  const hay = onlyTitle ? post.title.toLowerCase() : `${post.title}\n${post.memo}`.toLowerCase();

  for (const ex of rule.excludes) {
    if (hay.includes(ex)) return false;
  }
  for (const kw of rule.keywords) {
    if (!hay.includes(kw)) return false;
  }
  return true;
}

export function roundRobinBySubId(posts: Post[]): Post[] {
  const buckets = new Map<number, Post[]>();
  for (const post of posts) {
    const key = post.sub_id ?? 0;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = [];
      buckets.set(key, bucket);
    }
    bucket.push(post);
  }

  const result: Post[] = [];
  const queues = Array.from(buckets.values());
  let idx = 0;
  let remaining = posts.length;
  while (remaining > 0) {
    for (const q of queues) {
      if (idx < q.length) {
        result.push(q[idx]);
        remaining--;
      }
    }
    idx++;
  }
  return result;
}

export type PushDispatcher = (post: Post, sub: KeywordSub | null) => Promise<boolean>;

export class MatcherService {
  private cachedSubsVersion = -1;
  private compiledRules: CompiledRule[] = [];
  private rulesById = new Map<number, KeywordSub>();

  constructor(private db: SeekFeedDB) {}

  private ensureCompiledRules(): CompiledRule[] {
    const currentVer = this.db.getDataVersionSnapshot().subs;
    if (this.cachedSubsVersion !== currentVer) {
      const subs = this.db.getAllKeywordSubs();
      this.rulesById = new Map(subs.map((s) => [s.id, s]));
      this.compiledRules = subs.map(compileSubscriptionRule).filter((r): r is CompiledRule => r !== null);
      this.cachedSubsVersion = currentVer;
    }
    return this.compiledRules;
  }

  matchPendingPosts(): { scanned: number; matched: number; missed: number; queuedForPush: Post[] } {
    const config = this.db.getBaseConfig();
    const onlyTitle = Boolean(config?.only_title);
    const rules = this.ensureCompiledRules();
    const unpushed = this.db.getUnpushedPosts();

    if (unpushed.length === 0) {
      return { scanned: 0, matched: 0, missed: 0, queuedForPush: [] };
    }

    const batchUpdates: Array<{ postId: number; pushStatus: number; subId: number | null; pushDate?: string | null }> = [];
    const queuedForPush: Post[] = [];
    let newlyMatched = 0;
    let missed = 0;

    for (const post of unpushed) {
      if (post.push_status === 1) {
        queuedForPush.push(post);
        continue;
      }

      if (rules.length === 0) {
        batchUpdates.push({ postId: post.post_id, pushStatus: 2, subId: null });
        missed++;
        continue;
      }

      let matchedRule: CompiledRule | null = null;
      for (const rule of rules) {
        if (matchPostAgainstCompiledRule(post, rule, onlyTitle)) {
          matchedRule = rule;
          break;
        }
      }

      if (matchedRule) {
        batchUpdates.push({ postId: post.post_id, pushStatus: 1, subId: matchedRule.id });
        queuedForPush.push({ ...post, push_status: 1, sub_id: matchedRule.id });
        newlyMatched++;
      } else {
        batchUpdates.push({ postId: post.post_id, pushStatus: 2, subId: null });
        missed++;
      }
    }

    if (batchUpdates.length > 0) {
      this.db.markPostsMatchStatusBatch(batchUpdates);
    }

    return {
      scanned: unpushed.length,
      matched: newlyMatched,
      missed,
      queuedForPush,
    };
  }

  async runMatchAndPush(dispatchPush: PushDispatcher): Promise<{
    scanned: number;
    matched: number;
    missed: number;
    pushed: number;
    failedPush: number;
  }> {
    const matchRes = this.matchPendingPosts();
    const config = this.db.getBaseConfig();
    if (!config || config.stop_push === 1 || !config.bot_token || !config.chat_id || config.telegram_mode === 'disabled') {
      return {
        scanned: matchRes.scanned,
        matched: matchRes.matched,
        missed: matchRes.missed,
        pushed: 0,
        failedPush: 0,
      };
    }

    const ordered = roundRobinBySubId(matchRes.queuedForPush);
    let pushed = 0;
    let failedPush = 0;

    for (const post of ordered) {
      const sub = post.sub_id ? this.rulesById.get(post.sub_id) ?? null : null;
      try {
        const ok = await dispatchPush(post, sub);
        if (ok) {
          pushed++;
        } else {
          failedPush++;
        }
      } catch (err) {
        failedPush++;
        logger.warn(`推送文章 #${post.post_id} 异常:`, err);
      }
    }

    return {
      scanned: matchRes.scanned,
      matched: matchRes.matched,
      missed: matchRes.missed,
      pushed,
      failedPush,
    };
  }
}
