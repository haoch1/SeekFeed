import { createSeekFeedApp } from './app';
import { getHost, getPort } from './core/config';
import { logger } from './core/logger';

const host = getHost();
const port = getPort();

const bundle = createSeekFeedApp({ startBackground: true });

const server = Bun.serve({
  hostname: host,
  port,
  fetch: bundle.app.fetch,
});

logger.info(`SeekFeed v2 已启动: http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${server.port}`);

let stopping = false;
function gracefulExit(signal: string): void {
  if (stopping) return;
  stopping = true;
  logger.info(`收到信号 ${signal}，正在安全关闭 SeekFeed...`);
  try {
    server.stop(true);
  } catch {
    // 忽略停止异常
  }
  bundle.shutdown();
  process.exit(0);
}

process.on('SIGINT', () => gracefulExit('SIGINT'));
process.on('SIGTERM', () => gracefulExit('SIGTERM'));
