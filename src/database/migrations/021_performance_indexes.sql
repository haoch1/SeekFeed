-- SeekFeed v2: 高性能覆盖索引与表达式索引（顺延于 020_index_post_publication_time.sql 之后，兼容全部既有库）
CREATE INDEX IF NOT EXISTS idx_posts_post_id ON posts(post_id);
CREATE INDEX IF NOT EXISTS idx_posts_pub_jd ON posts(julianday(pub_date) DESC, post_id DESC);
CREATE INDEX IF NOT EXISTS idx_posts_matched_pub_jd ON posts(match_dismissed, push_status, julianday(pub_date) DESC, post_id DESC);
CREATE INDEX IF NOT EXISTS idx_posts_status_push_date ON posts(push_status, push_date DESC);
CREATE INDEX IF NOT EXISTS idx_posts_category_pub ON posts(category, julianday(pub_date) DESC);
CREATE INDEX IF NOT EXISTS idx_collection_runs_started_at ON collection_runs(started_at DESC);
ANALYZE;
