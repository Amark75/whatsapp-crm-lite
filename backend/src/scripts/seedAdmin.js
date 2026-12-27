const bcrypt = require('bcryptjs');
const { query, pool } = require('../db');

(async () => {
  const email = (process.env.ADMIN_EMAIL || '').toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD in .env');
  const exists = await query('SELECT id FROM users WHERE email = ?', [email]);
  if (exists.length) { console.log('Admin already exists.'); return pool.end(); }
  await query('INSERT INTO users (name, email, password_hash, role) VALUES (?,?,?,?)',
    ['System Admin', email, await bcrypt.hash(password, 12), 'admin']);
  console.log(`Admin created: ${email}`);
  return pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
