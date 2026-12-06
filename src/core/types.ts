export type TelegramMode = 'disabled' | 'webhook' | 'polling';
export type PushStatus = 0 | 1 | 2 | 3; // 0=待匹配, 1=待推送, 2=未命中, 3=已推送
export type SearchMode = 'contains' | 'fuzzy';

export interface BaseConfig {
  id: number;
  username: string;
  password: string;
  bot_token: string | null;
  chat_id: string | null;
  bound_user_name: string | null;
  bound_user_username: string | null;
  stop_push: number;
  only_title: number;
  created_at: string;
  updated_at: string;
  rss_url: string;
  rss_interval_seconds: number;
  rss_proxy: string | null;
  telegram_mode: TelegramMode;
  session_expiry_hours: number;
  avatar: string | null;
}

export interface SessionRecord {
  session_id: string;
  user_id: number;
  username: string;
  created_at: string;
  last_accessed_at: string;
  expires_at: string;
  ip_address: string | null;
  user_agent: string | null;
}

export interface Post {
  id: number;
  post_id: number;
  title: string;
  memo: string;
  category: string;
  creator: string;
  push_status: number;
  sub_id: number | null;
  pub_date: string;
  push_date: string | null;
  created_at: string;
  match_dismissed: number;
}

export interface PublicPost {
  id: number;
  post_id: number;
  title: string;
  memo: string;
  category: string;
  creator: string;
  pub_date: string;
  created_at: string;
}

export interface PostWithSub extends Post {
  sub_keyword1?: string | null;
  sub_keyword2?: string | null;
  sub_keyword3?: string | null;
  sub_creator?: string | null;
  sub_category?: string | null;
  sub_exclude_keywords?: string | null;
  keywords?: string[];
}

export interface KeywordSub {
  id: number;
  keyword1: string | null;
  keyword2: string | null;
  keyword3: string | null;
  creator: string | null;
  category: string | null;
  created_at: string;
  updated_at: string;
  enabled: number;
  exclude_keywords: string;
}

export interface CollectionRun {
  id: number;
  source: 'rss' | string;
  started_at: string;
  duration_ms: number;
  status: 'ok' | 'not_modified' | 'error';
  received: number;
  accepted: number;
  inserted: number;
  updated: number;
  invalid: number;
  pages: number;
  error_code: string | null;
  http_status: number | null;
}

export interface ComprehensiveStats {
  total_posts: number;
  visible_matched_posts: number;
  pushed_posts: number;
  matched_not_pushed: number;
  total_subscriptions: number;
  today_pushed: number;
  today_posts: number;
  last_update: string | null;
}

export interface RSSItem {
  postId: number;
  title: string;
  memo: string;
  category: string;
  creator: string;
  pubDate: string;
  link: string;
}

export interface PostListFilter {
  page?: number;
  limit?: number;
  pushStatus?: number;
  pushStatusIn?: number[];
  pushStatusNot?: number;
  creator?: string;
  category?: string;
  search?: string;
  searchMode?: SearchMode;
  subId?: number;
}

export interface AuthContextUser {
  sessionId: string;
  userId: number;
  username: string;
  expiresAt: string;
  avatar: string | null;
}

export interface AppVariables {
  user: AuthContextUser | null;
}
