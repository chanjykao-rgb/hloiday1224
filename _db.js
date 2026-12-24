// 共用：Neon 連線、自動建表、紀錄寫入。檔名以底線開頭，Vercel 不會把它當成 API 路由。
const { neon } = require('@neondatabase/serverless');

let sql = null;
let ready = null;

function redact(s) {
  return String(s ?? '')
    .replace(/sk-[A-Za-z0-9_\-]{16,}/g, '[REDACTED_KEY]')
    .replace(/AIza[0-9A-Za-z_\-]{20,}/g, '[REDACTED_KEY]');
}
const clip = (s, n) => redact(s).slice(0, n);

async function init(s) {
  await s.query('CREATE EXTENSION IF NOT EXISTS vector');
  await s.query(`CREATE TABLE IF NOT EXISTS docs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    authority text NOT NULL DEFAULT 'other',
    pages int NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'draft',
    created_at timestamptz NOT NULL DEFAULT now()
  )`);
  await s.query(`CREATE TABLE IF NOT EXISTS chunks (
    id bigserial PRIMARY KEY,
    doc_id uuid NOT NULL REFERENCES docs(id) ON DELETE CASCADE,
    idx int NOT NULL,
    page int NOT NULL,
    label text NOT NULL,
    text text NOT NULL,
    emb_openai vector(1536),
    emb_gemini vector(768)
  )`);
  await s.query(`CREATE TABLE IF NOT EXISTS logs (
    id bigserial PRIMARY KEY,
    ts timestamptz NOT NULL DEFAULT now(),
    source text NOT NULL,
    client text,
    question text,
    answer text,
    status text,
    provider text,
    model text,
    latency_ms int,
    sources jsonb,
    fallbacks jsonb
  )`);
  await s.query('CREATE INDEX IF NOT EXISTS logs_ts_idx ON logs (ts DESC)');
  await s.query('CREATE INDEX IF NOT EXISTS logs_client_idx ON logs (client, ts DESC)');
}

async function db() {
  if (!sql) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw new Error('NO_DB');
    sql = neon(url);
  }
  if (!ready) ready = init(sql).catch((e) => { ready = null; throw e; });
  await ready;
  return sql;
}

async function insertLog(s, e) {
  await s.query(
    `INSERT INTO logs (source, client, question, answer, status, provider, model, latency_ms, sources, fallbacks)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb)`,
    [e.source, e.client || null, clip(e.question, 2000), clip(e.answer, 8000), e.status || 'ok',
     e.provider || null, e.model || null, Math.round(e.latencyMs) || 0,
     JSON.stringify(e.sources || []), JSON.stringify(e.fallbacks || [])]
  );
}

module.exports = { db, redact, clip, insertLog };
