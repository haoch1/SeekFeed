type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

function currentLevel(): LogLevel {
  const raw = (process.env.LOG_LEVEL || '').toLowerCase() as LogLevel;
  if (raw in LEVEL_RANK) return raw;
  return process.env.NODE_ENV === 'test' ? 'error' : 'info';
}

function shouldLog(level: LogLevel): boolean {
  return LEVEL_RANK[level] >= LEVEL_RANK[currentLevel()];
}

function stamp(): string {
  return new Date().toISOString();
}

export const logger = {
  debug(msg: string, ...args: unknown[]): void {
    if (shouldLog('debug')) console.debug(`[${stamp()}] [DEBUG] ${msg}`, ...args);
  },
  info(msg: string, ...args: unknown[]): void {
    if (shouldLog('info')) console.log(`[${stamp()}] [INFO] ${msg}`, ...args);
  },
  warn(msg: string, ...args: unknown[]): void {
    if (shouldLog('warn')) console.warn(`[${stamp()}] [WARN] ${msg}`, ...args);
  },
  error(msg: string, ...args: unknown[]): void {
    if (shouldLog('error')) console.error(`[${stamp()}] [ERROR] ${msg}`, ...args);
  },
};
