import { Database } from 'bun:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { getDatabasePath, getMigrationsDir } from '../core/config';
import { logger } from '../core/logger';

export function configureDatabasePragmas(db: Database): void {
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA temp_store = MEMORY;');
  db.exec('PRAGMA mmap_size = 268435456;');
  db.exec('PRAGMA cache_size = -64000;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA foreign_keys = ON;');
}

export function applyMigrations(db: Database, migrationsDir: string = getMigrationsDir()): string[] {
  configureDatabasePragmas(db);

  db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL UNIQUE,
      executed_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`迁移目录不存在: ${migrationsDir}`);
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  const appliedRows = db.query('SELECT filename FROM migrations').all() as Array<{ filename: string }>;
  const applied = new Set(appliedRows.map((row) => row.filename));
  const newlyApplied: string[] = [];

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8').trim();
    const runOne = db.transaction(() => {
      if (sql.length > 0) {
        db.exec(sql);
      }
      db.query('INSERT INTO migrations (filename) VALUES (?)').run(file);
    });
    runOne();
    newlyApplied.push(file);
    logger.info(`已执行数据库迁移: ${file}`);
  }

  return newlyApplied;
}

export function openAndMigrateDatabase(
  dbPath: string = getDatabasePath(),
  migrationsDir: string = getMigrationsDir()
): Database {
  if (dbPath !== ':memory:') {
    const parent = path.dirname(dbPath);
    if (!fs.existsSync(parent)) {
      fs.mkdirSync(parent, { recursive: true });
    }
  }
  const db = new Database(dbPath, { create: true });
  applyMigrations(db, migrationsDir);
  return db;
}
