const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../config');

(async () => {
  const { database, ...conn } = config.db;
  const c = await mysql.createConnection({ ...conn, multipleStatements: true });
  await c.query(`CREATE DATABASE IF NOT EXISTS \`${database}\``);
  await c.query(`USE \`${database}\``);
  await c.query(fs.readFileSync(path.join(__dirname, '../../sql/schema.sql'), 'utf8'));
  await c.end();
  console.log(`Database "${database}" is ready.`);
})().catch((e) => { console.error(e); process.exit(1); });
