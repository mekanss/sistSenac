const { Pool } = require('pg');
const { randomBytes, scryptSync, timingSafeEqual } = require('node:crypto');

const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}
function verifyPassword(password, hash) {
  const actual = Buffer.from(hashPassword(password, hash.split(':')[0]));
  return timingSafeEqual(actual, Buffer.from(hash));
}
module.exports = { db, hashPassword, verifyPassword };
