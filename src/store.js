// Storage for short links.
// Uses Redis when REDIS_URL is set, otherwise keeps links in memory
// (fine for local testing; data is lost on restart).

const { createClient } = require('redis');

function createMemoryStore() {
  const links = new Map();
  return {
    type: 'memory',
    async connect() {},
    async save(code, url) {
      links.set(code, { url, clicks: 0, createdAt: new Date().toISOString() });
    },
    async get(code) {
      return links.get(code) || null;
    },
    async exists(code) {
      return links.has(code);
    },
    async incrementClicks(code) {
      const link = links.get(code);
      if (link) link.clicks += 1;
    },
    async recent(limit = 10) {
      return [...links.entries()]
        .map(([code, data]) => ({ code, ...data }))
        .reverse()
        .slice(0, limit);
    },
    async ping() {
      return true;
    },
    async close() {},
  };
}

function createRedisStore(url) {
  const client = createClient({ url });
  client.on('error', (err) => console.error('Redis error:', err.message));
  const key = (code) => `link:${code}`;

  const store = {
    type: 'redis',
    async connect() {
      await client.connect();
    },
    async save(code, url) {
      const createdAt = new Date().toISOString();
      await client
        .multi()
        .hSet(key(code), { url, clicks: 0, createdAt })
        .zAdd('links:recent', { score: Date.now(), value: code })
        .exec();
    },
    async get(code) {
      const data = await client.hGetAll(key(code));
      if (!data || !data.url) return null;
      return { url: data.url, clicks: Number(data.clicks), createdAt: data.createdAt };
    },
    async exists(code) {
      return (await client.exists(key(code))) === 1;
    },
    async incrementClicks(code) {
      await client.hIncrBy(key(code), 'clicks', 1);
    },
    async recent(limit = 10) {
      const codes = await client.zRange('links:recent', 0, limit - 1, { REV: true });
      const items = await Promise.all(
        codes.map(async (code) => {
          const data = await store.get(code);
          return data ? { code, ...data } : null;
        })
      );
      return items.filter(Boolean);
    },
    async ping() {
      return (await client.ping()) === 'PONG';
    },
    async close() {
      await client.quit();
    },
  };
  return store;
}

function createStore() {
  return process.env.REDIS_URL
    ? createRedisStore(process.env.REDIS_URL)
    : createMemoryStore();
}

module.exports = { createStore, createMemoryStore };
