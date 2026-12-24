const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
});
pool.on('error', (error) => console.error('Idle database connection failed:', error.code || 'UNKNOWN'));

module.exports = pool;
