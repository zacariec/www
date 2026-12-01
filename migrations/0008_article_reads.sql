CREATE TABLE IF NOT EXISTS article_reads (
  visit_id TEXT PRIMARY KEY NOT NULL,
  slug TEXT NOT NULL,
  user_id TEXT,
  reader_handle TEXT,
  reader_provider TEXT,
  words_read INTEGER NOT NULL DEFAULT 0,
  total_words INTEGER NOT NULL DEFAULT 0,
  paragraphs_read INTEGER NOT NULL DEFAULT 0,
  total_paragraphs INTEGER NOT NULL DEFAULT 0,
  max_scroll_pct INTEGER NOT NULL DEFAULT 0,
  active_seconds INTEGER NOT NULL DEFAULT 0,
  last_paragraph_idx INTEGER NOT NULL DEFAULT 0,
  bucket TEXT NOT NULL DEFAULT 'bounced',
  highlighted_count INTEGER NOT NULL DEFAULT 0,
  reference_clicks INTEGER NOT NULL DEFAULT 0,
  commented INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_article_reads_slug_updated
  ON article_reads(slug, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_article_reads_user_slug
  ON article_reads(user_id, slug)
  WHERE user_id IS NOT NULL;
