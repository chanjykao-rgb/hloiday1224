// GET /api/docs  ——  員工頁面顯示目前上線的文件
const { db } = require('./_db');

module.exports = async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const code = process.env.EMPLOYEE_CODE;
  if (code && req.headers['x-employee-code'] !== code) return res.status(401).json({ error: '請輸入存取碼', needCode: true });
  try {
    const sql = await db();
    const docs = await sql.query(`SELECT name, authority, pages FROM docs WHERE status = 'ready' ORDER BY created_at`);
    return res.status(200).json({ docs });
  } catch (e) {
    return res.status(503).json({ error: e.message === 'NO_DB' ? '系統尚未連接資料庫。' : '資料庫暫時無法使用。' });
  }
};
