import { CADENCE } from './config';
import type { SeekFeedDB } from './db';
import { logger } from './logger';
import type { MatcherService } from './matcher';
import type { RssService } from './rss';
import type { TelegramService } from './telegram';

export interface SchedulerStatus {
  enabled: boolean;
  running: boolean;
  cycleInFlight: boolean;
  intervalSeconds: number;
  consecutiveErrors: number;
  lastRunAt: string | null;
  lastStatus: string | null;
  nextRunAt: string | null;
}

export class SchedulerService {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private cycleInFlight = false;
  private consecutiveErrors = 0;
  private lastRunAt: string | null = null;
  private lastStatus: string | null = null;
  private nextRunAt: string | null = null;

  constructor(
    private db: SeekFeedDB,
    private rss: RssService,
    private matcher: MatcherService,
    private telegram: TelegramService,
    private enabled = true
  ) {}

  getConfiguredIntervalSeconds(): number {
    const raw = this.db.getBaseConfig()?.rss_interval_seconds ?? CADENCE.rssDefaultSeconds;
    return Math.max(CADENCE.rssMinSeconds, Math.min(CADENCE.rssMaxSeconds, Math.trunc(raw)));
  }

  private computeNextDelayMs(): number {
    if (this.consecutiveErrors > 0) {
      const backoffSec = Math.min(
        CADENCE.rssErrorBackoffMaxSeconds,
        CADENCE.rssErrorBackoffBaseSeconds * 2 ** (this.consecutiveErrors - 1)
      );
      return backoffSec * 1000;
    }
    return this.getConfiguredIntervalSeconds() * 1000;
  }

  start(): void {
    if (!this.enabled || this.running) return;
    this.running = true;
    this.scheduleNext(1500);
  }

  stop(): void {
    this.running = false;
    this.nextRunAt = null;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  reschedule(): void {
    if (!this.running) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.scheduleNext(this.computeNextDelayMs());
  }

  private scheduleNext(delayMs: number): void {
    if (!this.running) return;
    if (this.timer) clearTimeout(this.timer);
    this.nextRunAt = new Date(Date.now() + delayMs).toISOString();
    this.timer = setTimeout(async () => {
      await this.runCycle({ bypassConditional: false });
      if (this.running) {
        this.scheduleNext(this.computeNextDelayMs());
      }
    }, delayMs);
  }

  async runCycle(options: { bypassConditional?: boolean } = {}): Promise<{
    alreadyRunning?: boolean;
    rss?: Awaited<ReturnType<RssService['fetchAndSync']>>;
    match?: Awaited<ReturnType<MatcherService['runMatchAndPush']>>;
  }> {
    if (this.cycleInFlight) {
      return { alreadyRunning: true };
    }
    this.cycleInFlight = true;
    try {
      const rss = await this.rss.fetchAndSync({ bypassConditional: options.bypassConditional });
      this.lastRunAt = new Date().toISOString();
      this.lastStatus = rss.status;

      if (rss.status === 'error') {
        this.consecutiveErrors++;
      } else {
        this.consecutiveErrors = 0;
      }

      const match = await this.matcher.runMatchAndPush((post, sub) => this.telegram.pushPost(post, sub));
      return { rss, match };
    } catch (err) {
      this.consecutiveErrors++;
      this.lastRunAt = new Date().toISOString();
      this.lastStatus = 'error';
      logger.error('调度周期执行异常:', err);
      return {};
    } finally {
      this.cycleInFlight = false;
    }
  }

  getStatus(): SchedulerStatus {
    return {
      enabled: this.enabled,
      running: this.running,
      cycleInFlight: this.cycleInFlight,
      intervalSeconds: this.getConfiguredIntervalSeconds(),
      consecutiveErrors: this.consecutiveErrors,
      lastRunAt: this.lastRunAt,
      lastStatus: this.lastStatus,
      nextRunAt: this.nextRunAt,
    };
  }
}
