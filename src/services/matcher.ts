import { DatabaseService } from './database';
import { TelegramPushService } from './telegram/push';
import { logger } from '../utils/logger';
import type { Post, KeywordSub, BaseConfig, PushResult } from '../types';

export interface MatchResult {
  matched: boolean;
  subscription?: KeywordSub;
  matchedKeywords: string[];
  matchType: 'title' | 'content' | 'author' | 'category' | 'mixed';
  matchDetails: {
    titleMatches: string[];
    contentMatches: string[];
    authorMatches: string[];
    categoryMatches: string[];
  };
}

interface CompiledKeyword {
  raw: string;
  lower: string;
  regex: RegExp | null;
}

interface CompiledRuleBody {
  hasCriteria: boolean;
  keywords: CompiledKeyword[];
  hasCreatorFilter: boolean;
  creatorLower: string | null;
  hasCategoryFilter: boolean;
  categories: Set<string> | null;
  excludedWords: string[];
}

interface CompiledSubscription {
  subscription: KeywordSub;
  rule: CompiledRuleBody;
}

interface PreprocessedPost extends Post {
  titleLower: string;
  memoLower: string;
  creatorLower: string;
  creatorTrimmed: string;
  categoryLower: string;
  categoryTrimmed: string;
}

export class MatcherService {
  private static retryCursors = new WeakMap<DatabaseService, number>();
  private static regexCache = new Map<string, RegExp | null>();
  private static readonly MAX_REGEX_CACHE = 256;
  private static compiledRuleCache = new Map<string, CompiledRuleBody>();
  private static readonly MAX_COMPILED_RULE_CACHE = 512;
  constructor(
    private dbService: DatabaseService,
    private telegramService: TelegramPushService | null = null
  ) {}

  private static subscriptionSignature(sub: KeywordSub): string {
    return `${sub.keyword1 ?? ''}\0${sub.keyword2 ?? ''}\0${sub.keyword3 ?? ''}\0${sub.creator ?? ''}\0${sub.category ?? ''}\0${sub.exclude_keywords ?? ''}`;
  }

  private compileSubscriptionRule(sub: KeywordSub): CompiledRuleBody {
    const signature = MatcherService.subscriptionSignature(sub);
    const cached = MatcherService.compiledRuleCache.get(signature);
    if (cached) {
      return cached;
    }

    const rawKeywords = [sub.keyword1, sub.keyword2, sub.keyword3]
      .filter((k): k is string => Boolean(k && k.trim().length > 0));

    const keywords: CompiledKeyword[] = rawKeywords.map(raw => {
      const regexInfo = this.isRegexKeyword(raw);
      let regex: RegExp | null = null;
      if (regexInfo.isRegex && regexInfo.pattern) {
        regex = this.getCompiledRegex(regexInfo.pattern, regexInfo.flags ?? 'i');
      }
      return { raw, lower: raw.toLowerCase(), regex };
    });

    const hasCreatorFilter = Boolean(sub.creator);
    const creatorLower = sub.creator && sub.creator.trim().length > 0
      ? sub.creator.toLowerCase().trim()
      : null;

    const hasCategoryFilter = Boolean(sub.category);
    const categories = sub.category && sub.category.trim().length > 0
      ? new Set(sub.category.toLowerCase().split(',').map(value => value.trim()).filter(Boolean))
      : null;

    const excludedWords = sub.exclude_keywords
      ? sub.exclude_keywords.split(/[,，\n]+/).map(word => word.trim().toLowerCase()).filter(Boolean)
      : [];

    const rule: CompiledRuleBody = {
      hasCriteria: keywords.length > 0 || hasCreatorFilter || hasCategoryFilter,
      keywords,
      hasCreatorFilter,
      creatorLower,
      hasCategoryFilter,
      categories,
      excludedWords,
    };

    if (MatcherService.compiledRuleCache.size >= MatcherService.MAX_COMPILED_RULE_CACHE) {
      const oldest = MatcherService.compiledRuleCache.keys().next().value;
      if (oldest !== undefined) MatcherService.compiledRuleCache.delete(oldest);
    }
    MatcherService.compiledRuleCache.set(signature, rule);
    return rule;
  }

  private compileActiveSubscriptions(subscriptions: KeywordSub[]): CompiledSubscription[] {
    const compiled: CompiledSubscription[] = [];
    for (const subscription of subscriptions) {
      if (subscription.enabled === 0) continue;
      compiled.push({
        subscription,
        rule: this.compileSubscriptionRule(subscription),
      });
    }
    return compiled;
  }

  private preprocessPost(post: Post): PreprocessedPost {
    const creatorLower = post.creator.toLowerCase();
    const categoryLower = post.category.toLowerCase();
    return {
      ...post,
      titleLower: post.title.toLowerCase(),
      memoLower: post.memo.toLowerCase(),
      creatorLower,
      creatorTrimmed: creatorLower.trim(),
      categoryLower,
      categoryTrimmed: categoryLower.trim(),
    };
  }

  /**
   * 检查文章是否匹配任何订阅
   */
  checkPostMatches(post: Post): MatchResult[] {
    const subscriptions = this.dbService.getAllKeywordSubs();
    const config = this.dbService.getBaseConfig();
    
    if (!config) {
      return [];
    }

    return this.checkPostMatchesWithCompiled(post, this.compileActiveSubscriptions(subscriptions), config);
  }

  /**
   * 检查文章是否匹配任何订阅 - 预编译规则版本
   */
  private checkPostMatchesWithCompiled(post: Post, compiledSubscriptions: CompiledSubscription[], config: BaseConfig): MatchResult[] {
    if (compiledSubscriptions.length === 0) {
      return [];
    }

    const results: MatchResult[] = [];
    const preprocessedPost = this.preprocessPost(post);

    for (const compiled of compiledSubscriptions) {
      const matchResult = this.matchPostWithCompiledSubscription(preprocessedPost, compiled, config);
      if (matchResult.matched) {
        results.push(matchResult);
      }
    }

    return results;
  }

  /**
   * 检测关键字是否为正则表达式格式
   */
  private isRegexKeyword(keyword: string): { isRegex: boolean; pattern?: string; flags?: string } {
    if (!keyword || keyword.trim().length === 0) {
      return { isRegex: false };
    }

    // 检测 /pattern/flags 格式（如 /pattern/i, /pattern/gi 等）
    if (keyword.startsWith('/')) {
      const lastSlashIndex = keyword.lastIndexOf('/');
      if (lastSlashIndex > 0) {
        const pattern = keyword.slice(1, lastSlashIndex);
        const flags = keyword.slice(lastSlashIndex + 1);
        return { isRegex: true, pattern, flags };
      }
    }

    // 检测 regex: 前缀格式
    if (keyword.toLowerCase().startsWith('regex:')) {
      return { isRegex: true, pattern: keyword.slice(6), flags: 'i' };
    }

    return { isRegex: false };
  }

  /**
   * 获取或编译缓存的正则表达式（避免每篇帖子重复编译）
   */
  private getCompiledRegex(pattern: string, flags: string): RegExp | null {
    const cacheKey = `${flags}\0${pattern}`;
    if (MatcherService.regexCache.has(cacheKey)) {
      return MatcherService.regexCache.get(cacheKey)!;
    }
    let compiled: RegExp | null = null;
    try {
      // Strip stateful global/sticky flags so cached RegExp.test() stays deterministic.
      const safeFlags = flags.replace(/[gy]/g, '');
      compiled = new RegExp(pattern, safeFlags);
    } catch (error) {
      logger.warn(`正则表达式语法错误，回退到字符串匹配: /${pattern}/${flags}`, error);
      compiled = null;
    }
    if (MatcherService.regexCache.size >= MatcherService.MAX_REGEX_CACHE) {
      const oldest = MatcherService.regexCache.keys().next().value;
      if (oldest !== undefined) MatcherService.regexCache.delete(oldest);
    }
    MatcherService.regexCache.set(cacheKey, compiled);
    return compiled;
  }

  /**
   * 使用预编译关键词规则执行匹配检查（字符串或正则）
   */
  private performCompiledMatch(text: string, keyword: CompiledKeyword, textLower: string): boolean {
    if (keyword.regex) {
      return keyword.regex.test(text);
    }
    return textLower.includes(keyword.lower);
  }

  /**
   * 匹配单个文章与单个预编译订阅
   */
  private matchPostWithCompiledSubscription(
    post: PreprocessedPost,
    compiled: CompiledSubscription,
    config: BaseConfig
  ): MatchResult {
    const { subscription, rule } = compiled;
    const emptyResult = (): MatchResult => ({
      matched: false,
      matchedKeywords: [],
      matchType: 'title',
      matchDetails: {
        titleMatches: [],
        contentMatches: [],
        authorMatches: [],
        categoryMatches: []
      }
    });

    if (!rule.hasCriteria) {
      return emptyResult();
    }

    // 检查作者精确匹配过滤（如果指定了creator，必须精确匹配）
    if (rule.creatorLower !== null && post.creatorTrimmed !== rule.creatorLower) {
      return emptyResult();
    }

    // 检查分类精确匹配过滤（如果指定了category，必须精确匹配）
    if (rule.categories !== null && !rule.categories.has(post.categoryTrimmed)) {
      return emptyResult();
    }

    if (rule.excludedWords.length > 0) {
      for (const word of rule.excludedWords) {
        if (post.titleLower.includes(word) || post.memoLower.includes(word)) {
          return emptyResult();
        }
      }
    }

    // 关键词匹配（扩展到标题、内容、作者、分类）
    const matchDetails = {
      titleMatches: [] as string[],
      contentMatches: [] as string[],
      authorMatches: [] as string[],
      categoryMatches: [] as string[]
    };

    const matchedKeywords: string[] = [];
    const keywords = rule.keywords;
    const onlyTitle = Boolean(config.only_title);

    for (const keyword of keywords) {
      let keywordMatched = false;

      // 检查标题匹配（保留原始大小写以支持区分大小写的正则）
      if (this.performCompiledMatch(post.title, keyword, post.titleLower)) {
        matchDetails.titleMatches.push(keyword.raw);
        keywordMatched = true;
      }

      // 检查内容匹配（如果不是仅标题模式）
      if (!keywordMatched && !onlyTitle && this.performCompiledMatch(post.memo, keyword, post.memoLower)) {
        matchDetails.contentMatches.push(keyword.raw);
        keywordMatched = true;
      }

      // 检查作者匹配（如果没有指定具体的creator过滤条件）
      if (!keywordMatched && !onlyTitle && !rule.hasCreatorFilter && this.performCompiledMatch(post.creatorLower, keyword, post.creatorLower)) {
        matchDetails.authorMatches.push(keyword.raw);
        keywordMatched = true;
      }

      // 检查分类匹配（如果没有指定具体的category过滤条件）
      if (!keywordMatched && !onlyTitle && !rule.hasCategoryFilter && this.performCompiledMatch(post.categoryLower, keyword, post.categoryLower)) {
        matchDetails.categoryMatches.push(keyword.raw);
        keywordMatched = true;
      }

      if (!keywordMatched) {
        return {
          matched: false,
          matchedKeywords: [],
          matchType: 'title',
          matchDetails
        };
      }

      matchedKeywords.push(keyword.raw);
    }

    // 确定匹配类型
    let matchType: 'title' | 'content' | 'author' | 'category' | 'mixed';
    if (matchDetails.titleMatches.length === keywords.length) {
      matchType = 'title';
    } else if (matchDetails.contentMatches.length === keywords.length) {
      matchType = 'content';
    } else if (matchDetails.authorMatches.length === keywords.length) {
      matchType = 'author';
    } else if (matchDetails.categoryMatches.length === keywords.length) {
      matchType = 'category';
    } else {
      matchType = 'mixed';
    }

    return {
      matched: true,
      subscription,
      matchedKeywords,
      matchType,
      matchDetails
    };
  }

  /**
   * 处理待处理的文章：先匹配订阅，再尝试推送 Telegram
   * 
   * push_status 语义：
   *   0 = 待处理（未比对过订阅）
   *   1 = 已匹配但未推送（命中订阅，推送失败或未配置推送）
   *   2 = 未匹配（没有命中任何订阅）
   *   3 = 已匹配且已推送成功
   */
  async processUnpushedPosts(): Promise<PushResult> {
    const config = this.dbService.getBaseConfig();
    const unpushedPosts = this.dbService.getUnpushedPosts();
    const subscriptions = this.dbService.getAllKeywordSubs();
    
    if (!config) {
      return { pushed: 0, failed: 0, skipped: 0 };
    }



    const result: PushResult = { pushed: 0, failed: 0, skipped: 0 };

    const compiledActive = this.compileActiveSubscriptions(subscriptions);
    if (compiledActive.length === 0) {
      const batchUpdates = unpushedPosts.filter(post => post.push_status === 0).map(post => ({
        postId: post.post_id,
        pushStatus: 2
      }));
      
      if (batchUpdates.length > 0) {
        try {
          this.dbService.batchUpdatePostPushStatus(batchUpdates);
          result.skipped = batchUpdates.length;
        } catch (error) {
          logger.error('批量更新状态失败', error);
          result.failed = batchUpdates.length;
        }
      }
      return result;
    }

    const pausedSubIds = new Set<number>();
    for (const sub of subscriptions) {
      if (sub.enabled === 0 && sub.id !== undefined) pausedSubIds.add(sub.id);
    }

    const matchedUpdates: Array<{ postId: number; pushStatus: number; subId?: number }> = [];
    const unmatchedUpdates: Array<{ postId: number; pushStatus: number }> = [];
    const matchedPostsForPush: Array<{ post: Post; subscription: KeywordSub }> = [];

    // 第一步：比对所有帖子和订阅，确定匹配状态（复用预编译规则）
    for (const post of unpushedPosts) {
      try {
        // Pausing a subscription retains its queued notifications for resume.
        if (post.push_status === 1 && post.sub_id !== undefined && pausedSubIds.has(post.sub_id)) continue;
        const matches = this.checkPostMatchesWithCompiled(post, compiledActive, config);
        
        if (matches.length === 0) {
          unmatchedUpdates.push({ postId: post.post_id, pushStatus: 2 });
          result.skipped++;
        } else {
          const firstMatch = matches[0];
          matchedUpdates.push({
            postId: post.post_id,
            pushStatus: 1,
            subId: firstMatch.subscription?.id
          });
          if (firstMatch.subscription) {
            matchedPostsForPush.push({ post, subscription: firstMatch.subscription });
          }
        }
      } catch (error) {
        result.failed++;
        logger.error(`匹配失败: ${post.title}`, error);
      }
    }

    // 第二步：批量写入匹配状态
    const allUpdates = [...matchedUpdates, ...unmatchedUpdates];
    if (allUpdates.length > 0) {
      try {
        this.dbService.batchUpdatePostPushStatus(allUpdates);
      } catch (error) {
        logger.error('批量更新匹配状态失败', error);
        return { pushed: 0, failed: unpushedPosts.length, skipped: 0 };
      }
    }

    // 第三步：尝试推送 Telegram
    if (config.stop_push === 1) {
      logger.match('推送已停止');
    } else if (this.telegramService && config.bot_token && config.chat_id) {
      let pushSuccess = 0;
      let pushFail = 0;

      const lastAttempt = MatcherService.retryCursors.get(this.dbService);
      const start = matchedPostsForPush.findIndex(item => item.post.post_id === lastAttempt) + 1;
      const queue = [...matchedPostsForPush.slice(start), ...matchedPostsForPush.slice(0, start)].slice(0, 10);
      for (const { post, subscription } of queue) {
        MatcherService.retryCursors.set(this.dbService, post.post_id);
        try {
          const success = await this.telegramService.pushPost(post, subscription);
          if (success) pushSuccess++;
          else pushFail++;

          if (pushSuccess > 0 && pushSuccess % 5 === 0) {
            await new Promise(resolve => setTimeout(resolve, 1000));
          }
        } catch (error) {
          pushFail++;
          logger.error(`推送失败: ${post.title}`, error);
        }
      }
      
      if (matchedPostsForPush.length > 0) {
        logger.telegram(`推送: ${pushSuccess} 成功, ${pushFail} 失败`);
      }
      result.pushed = pushSuccess;
      result.failed += pushFail;
    }
    return result;
  }

  /**
   * 获取匹配统计信息
   */
  getMatchStats(): {
    totalPosts: number;
    pendingPosts: number;      // 待处理 (状态 0)
    matchedNotPushed: number;  // 已匹配但未推送 (状态 1)
    skippedPosts: number;      // 无需推送 (状态 2)
    pushedPosts: number;       // 已推送成功 (状态 3)
    totalSubscriptions: number;
  } {
    try {
      const counts = this.dbService.getPostStatusCounts();
      const totalSubscriptions = this.dbService.getSubscriptionsCount();

      return {
        totalPosts: counts.total,
        pendingPosts: counts.pending,
        matchedNotPushed: counts.matchedNotPushed,
        skippedPosts: counts.skipped,
        pushedPosts: counts.pushed,
        totalSubscriptions
      };
    } catch (error) {
      logger.error('获取匹配统计失败:', error);
      return {
        totalPosts: 0,
        pendingPosts: 0,
        matchedNotPushed: 0,
        skippedPosts: 0,
        pushedPosts: 0,
        totalSubscriptions: 0
      };
    }
  }

  /**
   * 手动推送指定文章
   */
  async manualPushPost(postId: number, subscriptionId: number): Promise<{
    success: boolean;
    message: string;
  }> {
    try {
      if (!this.telegramService) {
        return { success: false, message: '未配置 Telegram 服务' };
      }

      const post = this.dbService.getPostByPostId(postId);
      const subscription = this.dbService.getKeywordSubById(subscriptionId);

      if (!post) {
        return { success: false, message: '文章不存在' };
      }

      if (!subscription) {
        return { success: false, message: '订阅不存在' };
      }

      const pushSuccess = await this.telegramService.pushPost(post, subscription);

      if (pushSuccess) {
        return {
          success: true,
          message: '推送成功'
        };
      } else {
        return {
          success: false,
          message: '推送失败'
        };
      }
    } catch (error) {
      return {
        success: false,
        message: `推送失败: ${error}`
      };
    }
  }
}
