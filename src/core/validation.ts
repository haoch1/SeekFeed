import { z } from 'zod';

const categoryCsvSchema = z
  .string()
  .max(200, '分类选择过多')
  .transform((val) =>
    [...new Set(val.split(',').map((s) => s.trim()).filter(Boolean))].join(',')
  );

export const initSchema = z
  .object({
    username: z.string().trim().min(1, '用户名不能为空').max(50, '用户名不能超过50个字符'),
    password: z.string().min(6, '密码至少6个字符').max(100, '密码不能超过100个字符'),
    confirmPassword: z.string().min(6, '确认密码至少6个字符'),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: '两次输入的密码不一致',
    path: ['confirmPassword'],
  });

export const loginSchema = z.object({
  username: z.string().trim().min(1, '用户名不能为空'),
  password: z.string().min(1, '密码不能为空'),
});

export const updateCredentialsSchema = z
  .object({
    currentPassword: z.string().min(1, '请输入当前密码'),
    newUsername: z.string().trim().min(1, '用户名不能为空').max(50, '用户名不能超过50个字符').optional(),
    newPassword: z.string().min(6, '新密码至少6个字符').max(100, '新密码不能超过100个字符').optional(),
    confirmPassword: z.string().optional(),
  })
  .refine((d) => !d.newPassword || d.newPassword === d.confirmPassword, {
    message: '两次输入的新密码不一致',
    path: ['confirmPassword'],
  })
  .refine((d) => Boolean(d.newUsername || d.newPassword), {
    message: '请提供要更新的用户名或新密码',
  });

export const updateSessionExpirySchema = z.object({
  sessionExpiryHours: z.coerce.number().int().min(1, '会话时长至少 1 小时').max(8760, '会话时长不能超过 8760 小时'),
});

export const avatarUploadSchema = z.object({
  avatar: z.string().nullable(),
});

export const configUpdateSchema = z
  .object({
    telegram_mode: z.enum(['disabled', 'webhook', 'polling']).optional(),
    bot_token: z.string().max(200).optional(),
    chat_id: z.string().max(100).optional(),
    bound_user_name: z.string().max(100).optional(),
    bound_user_username: z.string().max(100).optional(),
    stop_push: z.union([z.number().int().min(0).max(1), z.boolean().transform((v) => (v ? 1 : 0))]).optional(),
    only_title: z.union([z.number().int().min(0).max(1), z.boolean().transform((v) => (v ? 1 : 0))]).optional(),
    rss_url: z.string().trim().url('RSS URL格式不正确').optional(),
    rss_interval_seconds: z.coerce.number().int().min(10, '轮询间隔至少 10 秒').max(3600, '轮询间隔最多 3600 秒').optional(),
    rss_proxy: z.string().trim().max(500).optional(),
  })
  .strict();

export const keywordSubCreateSchema = z
  .object({
    enabled: z.coerce.number().int().min(0).max(1).default(1),
    exclude_keywords: z.string().trim().max(500, '屏蔽词不能超过500个字符').default(''),
    keyword1: z.string().trim().max(100).optional(),
    keyword2: z.string().trim().max(100).optional(),
    keyword3: z.string().trim().max(100).optional(),
    creator: z.string().trim().max(100).optional(),
    category: categoryCsvSchema.optional(),
  })
  .refine((d) => Boolean(d.keyword1 || d.keyword2 || d.keyword3 || d.creator || d.category), {
    message: '至少需要提供一个关键词或过滤条件',
  });

export const keywordSubUpdateSchema = z.object({
  enabled: z.coerce.number().int().min(0).max(1).optional(),
  exclude_keywords: z.string().trim().max(500).optional(),
  keyword1: z.string().trim().max(100).optional(),
  keyword2: z.string().trim().max(100).optional(),
  keyword3: z.string().trim().max(100).optional(),
  creator: z.string().trim().max(100).optional(),
  category: categoryCsvSchema.optional(),
});

export const postListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  pushStatus: z.coerce.number().int().min(0).max(3).optional(),
  pushStatusIn: z.string().optional(),
  pushStatusNot: z.coerce.number().int().min(0).max(3).optional(),
  creator: z.string().max(100).optional(),
  category: categoryCsvSchema.optional(),
  search: z.string().max(200).optional(),
  searchMode: z.enum(['contains', 'fuzzy']).default('contains'),
  subId: z.coerce.number().int().positive().optional(),
});

export const telegramTokenSchema = z.object({
  bot_token: z
    .string()
    .trim()
    .regex(/^\d+:[A-Za-z0-9_-]{20,}$/, 'Bot Token 格式不正确'),
  webhook_url: z.string().trim().url('Webhook URL 格式不正确').optional(),
});

export function formatZodError(err: z.ZodError): string {
  const issue = err.issues[0];
  return issue?.message || '请求参数验证失败';
}
