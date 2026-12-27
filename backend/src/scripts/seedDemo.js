// Fills the database with FAKE leads, messages and follow-ups (useful for screenshots). Disabled in production.
const bcrypt = require('bcryptjs');
const { query, pool } = require('../db');

(async () => {
  if (process.env.NODE_ENV === 'production') throw new Error('Demo seed is disabled in production');
  const [u] = await query("SELECT id FROM users WHERE email = 'staff@demo.com'");
  if (!u) await query('INSERT INTO users (name, email, password_hash, role) VALUES (?,?,?,?)',
    ['Demo Staff', 'staff@demo.com', await bcrypt.hash('Demo@12345', 10), 'staff']);

  const [n] = await query('SELECT COUNT(*) AS n FROM contacts');
  if (n.n === 0) {
    const leads = [
      ['Riya Shah', '919800000011', 'instagram', 'contacted', 1], ['Karan Mehta', '919800000012', 'website', 'trial_booked', 1],
      ['Neha Patil', '919800000013', 'walk_in', 'member', 1], ['Sameer Khan', '919800000014', 'facebook', 'new', 0],
      ['Pooja Rao', '919800000015', 'referral', 'lost', 1], ['Anita Das', '919800000016', 'whatsapp', 'new', 1],
    ];
    const ids = [];
    for (const [name, phone, source, stage, optIn] of leads) {
      ids.push((await query('INSERT INTO contacts (name, phone, source, stage, opt_in, last_inbound_at) VALUES (?,?,?,?,?, UTC_TIMESTAMP())',
        [name, phone, source, stage, optIn])).insertId);
    }
    await query("INSERT INTO messages (contact_id, direction, body, wa_message_id) VALUES (?, 'in', 'Hi, do you have morning classes?', 'demo-1')", [ids[0]]);
    await query("INSERT INTO messages (contact_id, direction, body, wa_message_id) VALUES (?, 'out', 'Yes! Classes run daily at 6:30 and 8:00 AM.', 'demo-2')", [ids[0]]);
    await query("INSERT INTO follow_ups (contact_id, due_at, note) VALUES (?, DATE_SUB(UTC_TIMESTAMP(), INTERVAL 2 HOUR), 'Offer a free trial class')", [ids[0]]);
    await query("INSERT INTO follow_ups (contact_id, due_at, note) VALUES (?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 DAY), 'Confirm trial attendance')", [ids[1]]);
  }
  console.log('Demo data ready. Login: staff@demo.com / Demo@12345');
  return pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
