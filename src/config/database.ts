import { Database } from 'bun:sqlite';
import * as path from 'path';
import { existsSync, mkdirSync } from 'fs';

export interface DatabaseConfig {
  path: string;
  options: {
    create?: boolean;
    readwrite?: boolean;
    strict?: boolean;
  };
}

export const getDatabaseConfig = (): DatabaseConfig => {
  const dbPath = process.env.DATABASE_PATH || path.join(process.cwd(), 'data', 'seekfeed.db');

  return {
    path: dbPath,
    options: {
      create: true,
      readwrite: true,
      strict: true,
    }
  };
};

export const createDatabaseConnection = (): Database => {
  const config = getDatabaseConfig();

  // 确保数据目录存在
  const dbDir = path.dirname(config.path);
  if (!existsSync(dbDir)) {
    mkdirSync(dbDir, { recursive: true });
  }

  const db = new Database(config.path, config.options);

  // 启用 WAL 模式与高性能 PRAGMA 调优
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec('PRAGMA temp_store = MEMORY');
  db.exec('PRAGMA mmap_size = 268435456');
  db.exec('PRAGMA cache_size = -64000');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA foreign_keys = ON');

  return db;
};
