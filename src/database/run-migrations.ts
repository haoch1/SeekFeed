import { getDatabasePath, getMigrationsDir } from '../core/config';
import { logger } from '../core/logger';
import { openAndMigrateDatabase } from './migrate';

const dbPath = getDatabasePath();
const migrationsDir = getMigrationsDir();

const db = openAndMigrateDatabase(dbPath, migrationsDir);
db.close();
logger.info(`数据库迁移完成: ${dbPath}`);
