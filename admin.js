// POST /api/admin  ——  管理端發佈／管理知識庫（需 ADMIN_TOKEN）
const { db, clip } = require('./_db');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AUTHS = ['regulation', 'support', 'other'];

function vec(v, dim) {
  if (v == null) return null;
  if (!Array.isArray(v) || v.length !== dim || v.some((x) => typeof x !== 'number' || !isFinite(x))) throw new Error(`向量格式錯誤（需要 ${dim} 維）`);
  return '[' + v.join(',') + ']';
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const admin = process.env.ADMIN_TOKEN;
  if (!admin) return res.status(500).json({ error: '伺服器尚未設定 ADMIN_TOKEN 環境變數。' });
  if (req.headers['x-admin-token'] !== admin) return res.status(401).json({ error: '管理 Token 不正確' });

  const b = req.body || {};
  try {
    const sql = await db();

    if (b.action === 'list') {
      const docs = await sql.query(`
        SELECT d.id, d.name, d.authority, d.pages, d.status, d.created_at,
               count(c.id)::int AS chunks, count(c.emb_openai)::int AS openai, count(c.emb_gemini)::int AS gemini
        FROM docs d LEFT JOIN chunks c ON c.doc_id = d.id
        GROUP BY d.id ORDER BY d.created_at`);
      return res.json({ docs });
    }

    if (b.action === 'start') {
      const name = clip(b.name, 200);
      if (!name) throw new Error('缺少文件名稱');
      const authority = AUTHS.includes(b.authority) ? b.authority : 'other';
      await sql.query(`DELETE FROM docs WHERE name = $1 AND status = 'draft'`, [name]);
      const r = await sql.query(`INSERT INTO docs (name, authority, pages, status) VALUES ($1,$2,$3,'draft') RETURNING id`, [name, authority, Number(b.pages) || 0]);
      return res.json({ docId: r[0].id });
    }

    if (b.action === 'chunks') {
      if (!UUID.test(b.docId)) throw new Error('docId 格式錯誤');
      const cs = Array.isArray(b.chunks) ? b.chunks : [];
      if (!cs.length || cs.length > 25) throw new Error('每次需 1～25 段');
      const params = [];
      const rows = cs.map((c) => {
        const o = params.length;
        params.push(b.docId, c.idx | 0, c.page | 0, clip(c.label, 100), String(c.text || '').slice(0, 3000), vec(c.embOpenai, 1536), vec(c.embGemini, 768));
        return `($${o + 1}::uuid,$${o + 2}::int,$${o + 3}::int,$${o + 4}::text,$${o + 5}::text,$${o + 6}::vector,$${o + 7}::vector)`;
      });
      await sql.query(`INSERT INTO chunks (doc_id, idx, page, label, text, emb_openai, emb_gemini) VALUES ${rows.join(',')}`, params);
      return res.json({ ok: true });
    }

    if (b.action === 'finish') {
      if (!UUID.test(b.docId)) throw new Error('docId 格式錯誤');
      const d = await sql.query(`SELECT name FROM docs WHERE id = $1::uuid`, [b.docId]);
      if (!d.length) throw new Error('找不到文件');
      await sql.query(`DELETE FROM docs WHERE name = $1 AND status = 'ready' AND id <> $2::uuid`, [d[0].name, b.docId]); // 取代舊版
      await sql.query(`UPDATE docs SET status = 'ready' WHERE id = $1::uuid`, [b.docId]);
      return res.json({ ok: true });
    }

    if (b.action === 'delete') {
      if (!UUID.test(b.docId)) throw new Error('docId 格式錯誤');
      await sql.query(`DELETE FROM docs WHERE id = $1::uuid`, [b.docId]);
      return res.json({ ok: true });
    }

    if (b.action === 'authority') {
      if (!UUID.test(b.docId) || !AUTHS.includes(b.authority)) throw new Error('參數錯誤');
      await sql.query(`UPDATE docs SET authority = $2 WHERE id = $1::uuid`, [b.docId, b.authority]);
      return res.json({ ok: true });
    }

    return res.status(400).json({ error: '未知的 action' });
  } catch (e) {
    console.error('[admin]', e.message);
    return res.status(e.message === 'NO_DB' ? 503 : 400).json({ error: e.message === 'NO_DB' ? '尚未連接資料庫' : e.message });
  }
};
