import fs from 'node:fs';
import { getDatabasePath, getMigrationsDir } from '../core/config';
import { logger } from '../core/logger';
import { openAndMigrateDatabase } from './migrate';

const dbPath = getDatabasePath();
const suffixes = ['', '-wal', '-shm'];

for (const suffix of suffixes) {
  const target = `${dbPath}${suffix}`;
  if (fs.existsSync(target)) {
    fs.rmSync(target, { force: true });
    logger.info(`已删除旧数据库文件: ${target}`);
  }
}

const db = openAndMigrateDatabase(dbPath, getMigrationsDir());
db.close();
logger.info(`数据库已重建并完成迁移: ${dbPath}`);
