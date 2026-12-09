const fs = require('node:fs');
const path = require('node:path');
const { db, hashPassword } = require('../db');
(async () => {
  const { DATABASE_URL, ADMIN_USERNAME, ADMIN_PASSWORD } = process.env;
  if (!DATABASE_URL || !ADMIN_USERNAME?.trim() || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 14 || ADMIN_PASSWORD.length > 128) {
    throw new Error('Configure DATABASE_URL, ADMIN_USERNAME e ADMIN_PASSWORD (14 a 128 caracteres).');
  }
  await db.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  const result = await db.query('INSERT INTO app_users (username,password_hash) VALUES ($1,$2) ON CONFLICT (username) DO NOTHING', [ADMIN_USERNAME.trim().toLowerCase(), hashPassword(ADMIN_PASSWORD)]);
  console.log(result.rowCount ? 'Banco e administrador inicial configurados.' : 'Banco configurado. A conta já existe e a senha foi preservada.');
})().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.end());
