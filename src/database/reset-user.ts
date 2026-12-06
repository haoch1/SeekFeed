import readline from 'node:readline';
import { getDatabasePath, getMigrationsDir } from '../core/config';
import { logger } from '../core/logger';
import { openAndMigrateDatabase } from './migrate';

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return undefined;
}

async function promptLine(rl: readline.Interface, label: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(label, (answer) => resolve(answer.trim()));
  });
}

async function main(): Promise<void> {
  const dbPath = getDatabasePath();
  const db = openAndMigrateDatabase(dbPath, getMigrationsDir());

  try {
    const clearOnly = process.argv.includes('--clear');
    const argUser = parseArg('--username');
    const argPass = parseArg('--password');

    if (clearOnly) {
      db.query("UPDATE base_config SET username = '', password = '', avatar = NULL, updated_at = CURRENT_TIMESTAMP").run();
      db.query('DELETE FROM sessions').run();
      logger.info('管理员凭据与会话已清空，访问 /init 可重新初始化账号。');
      return;
    }

    if (argUser && argPass) {
      if (argPass.length < 6) {
        throw new Error('密码长度至少需要 6 个字符');
      }
      const hash = await Bun.password.hash(argPass, { algorithm: 'bcrypt', cost: 10 });
      const existing = db.query('SELECT id FROM base_config LIMIT 1').get() as { id: number } | null;
      if (existing) {
        db.query('UPDATE base_config SET username = ?, password = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
          argUser,
          hash,
          existing.id
        );
      } else {
        db.query(
          "INSERT INTO base_config (username, password, bot_token, chat_id, bound_user_name, bound_user_username, stop_push, only_title) VALUES (?, ?, NULL, '', '', '', 0, 0)"
        ).run(argUser, hash);
      }
      db.query('DELETE FROM sessions').run();
      logger.info(`已重置管理员账户: ${argUser}`);
      return;
    }

    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      console.log('SeekFeed 管理员账号重置工具（留空用户名并回车将清空账号以触发 /init 初始化）');
      const username = await promptLine(rl, '新用户名 (留空则清空账号): ');
      if (!username) {
        db.query("UPDATE base_config SET username = '', password = '', avatar = NULL, updated_at = CURRENT_TIMESTAMP").run();
        db.query('DELETE FROM sessions').run();
        console.log('已清空管理员账号，下次打开页面将进入初始化引导。');
        return;
      }
      const password = await promptLine(rl, '新密码 (至少 6 位): ');
      if (password.length < 6) {
        throw new Error('密码至少 6 个字符');
      }
      const confirm = await promptLine(rl, '确认新密码: ');
      if (password !== confirm) {
        throw new Error('两次输入的密码不一致');
      }
      const hash = await Bun.password.hash(password, { algorithm: 'bcrypt', cost: 10 });
      const existing = db.query('SELECT id FROM base_config LIMIT 1').get() as { id: number } | null;
      if (existing) {
        db.query('UPDATE base_config SET username = ?, password = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
          username,
          hash,
          existing.id
        );
      } else {
        db.query(
          "INSERT INTO base_config (username, password, bot_token, chat_id, bound_user_name, bound_user_username, stop_push, only_title) VALUES (?, ?, NULL, '', '', '', 0, 0)"
        ).run(username, hash);
      }
      db.query('DELETE FROM sessions').run();
      console.log(`管理员 "${username}" 重置成功，旧会话已全部注销。`);
    } finally {
      rl.close();
    }
  } finally {
    db.close();
  }
}

main().catch((err) => {
  logger.error('重置用户失败:', err);
  process.exit(1);
});
