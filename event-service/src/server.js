const app = require('./app');

const PORT = Number(process.env.PORT || 8080);
const server = app.listen(PORT, () => console.log(`event listening on :${PORT}`));

// Docker sends SIGTERM on stop/redeploy. Finish in-flight requests first so a
// rolling deploy does not cut off users mid-request.
function shutdown(signal) {
  console.log(`${signal} received, closing server`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
