// GET /api/logs  ——  讀取搜尋紀錄（需 ADMIN_TOKEN）
const { db } = require('./_db');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const admin = process.env.ADMIN_TOKEN;
  if (!admin) return res.status(403).json({ error: '尚未設定 ADMIN_TOKEN 環境變數，無法查看紀錄。' });
  if (req.headers['x-admin-token'] !== admin) return res.status(401).json({ error: 'Token 不正確' });

  const limit = Math.min(Number(req.query?.limit) || 200, 500);
  try {
    const sql = await db();
    const rows = await sql.query(
      `SELECT id, ts, source, client, question, answer, status, provider, model, latency_ms, sources, fallbacks
       FROM logs ORDER BY ts DESC LIMIT $1`, [limit]);
    const total = await sql.query('SELECT count(*)::int AS n FROM logs');
    return res.json({
      total: total[0].n,
      entries: rows.map((r) => ({ id: r.id, ts: r.ts, source: r.source, client: r.client, question: r.question, answer: r.answer,
        status: r.status, provider: r.provider, model: r.model, latencyMs: r.latency_ms, sources: r.sources, fallbacks: r.fallbacks })),
    });
  } catch (e) {
    return res.status(e.message === 'NO_DB' ? 503 : 500).json({ error: e.message === 'NO_DB' ? '尚未連接 Neon 資料庫。' : '讀取失敗：' + e.message });
  }
};
