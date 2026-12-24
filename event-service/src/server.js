const app = require('./app');
const pool = require('./db');
const migrate = require('./migrate');

const PORT = Number(process.env.PORT || 8080);
async function start() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  // Both replicas can start concurrently; migration uses a DB advisory lock.
  await migrate();
  const server = app.listen(PORT, () => console.log(`event listening on :${PORT}`));
  function shutdown(signal) {
    console.log(`${signal} received, closing server`);
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
start().catch((error) => {
  console.error('Event service startup failed:', error.code || 'UNKNOWN');
  pool.end().finally(() => process.exit(1));
});
