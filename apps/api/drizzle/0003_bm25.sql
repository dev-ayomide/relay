-- BM25 ranking for memory search, on databases that have Neon's lakebase_text (Neon does; local
-- Postgres and CI don't, and keep plain full-text search). The app checks for these indexes.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'lakebase_text') THEN
    CREATE EXTENSION IF NOT EXISTS lakebase_text;
    CREATE INDEX IF NOT EXISTS memory_bm25 ON memory USING lakebase_bm25 (tsv tsvector_bm25_ops);
    CREATE INDEX IF NOT EXISTS artifact_bm25 ON artifact USING lakebase_bm25 (tsv tsvector_bm25_ops);
  END IF;
END $$;
