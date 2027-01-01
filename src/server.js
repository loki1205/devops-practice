const { createApp } = require('./app');
const { createStore } = require('./store');

const PORT = Number(process.env.PORT) || 3000;

async function main() {
  const store = createStore();
  await store.connect();
  const app = createApp(store);

  const server = app.listen(PORT, () => {
    console.log(`URL shortener listening on port ${PORT} (store: ${store.type})`);
  });

  // Graceful shutdown: Docker and Kubernetes send SIGTERM before stopping a container
  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down`);
    server.close(async () => {
      await store.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});
