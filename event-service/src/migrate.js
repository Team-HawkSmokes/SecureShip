const fs = require('node:fs/promises');
const path = require('node:path');
const pool = require('./db');

async function migrate(db = pool) {
  const sql = await fs.readFile(path.join(__dirname, '../migrations/001_initial.sql'), 'utf8');
  const client = await db.connect();
  try {
    await client.query(sql);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is required');
    process.exitCode = 1;
    pool.end();
  } else migrate().then(() => console.log('Database migration complete')).catch((error) => {
    console.error('Database migration failed:', error.code || 'UNKNOWN');
    process.exitCode = 1;
  }).finally(() => pool.end());
}

module.exports = migrate;
