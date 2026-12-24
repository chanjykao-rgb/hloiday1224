// POST /api/log  ——  管理端「本機測試」的搜尋紀錄寫入 Neon（員工提問由 /api/ask 自己記錄）
const { db, clip, insertLog } = require('./_db');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const admin = process.env.ADMIN_TOKEN;
  if (!admin) return res.status(500).json({ error: '伺服器尚未設定 ADMIN_TOKEN' });
  if (req.headers['x-admin-token'] !== admin) return res.status(401).json({ error: 'Unauthorized' });

  const b = req.body || {};
  const entry = {
    source: 'admin-test',
    question: b.question, answer: b.answer,
    status: b.status === 'error' ? 'error' : 'ok',
    provider: clip(b.provider, 20), model: clip(b.model, 60), latencyMs: Number(b.latencyMs) || 0,
    sources: (Array.isArray(b.sources) ? b.sources : []).slice(0, 20).map((s) => ({
      doc: clip(s.doc, 120), label: clip(s.label, 80), page: Number(s.page) || 0,
      score: typeof s.score === 'number' ? Math.round(s.score * 1000) / 1000 : null })),
    fallbacks: (Array.isArray(b.fallbacks) ? b.fallbacks : []).slice(0, 5).map((f) => ({ provider: clip(f.provider, 20), error: clip(f.error, 400) })),
  };
  console.log('[RAG_LOG] ' + JSON.stringify(entry));
  try {
    await insertLog(await db(), entry);
    return res.status(200).json({ ok: true, persisted: true });
  } catch (e) {
    console.error('[log]', e.message);
    return res.status(500).json({ error: '寫入資料庫失敗' });
  }
};
