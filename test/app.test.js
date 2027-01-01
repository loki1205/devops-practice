const { test } = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const { createApp, isValidUrl } = require('../src/app');
const { createMemoryStore } = require('../src/store');

const newApp = () => createApp(createMemoryStore());

test('isValidUrl accepts http(s) and rejects everything else', () => {
  assert.ok(isValidUrl('https://example.com'));
  assert.ok(isValidUrl('http://example.com/path?q=1'));
  assert.ok(!isValidUrl('ftp://example.com'));
  assert.ok(!isValidUrl('javascript:alert(1)'));
  assert.ok(!isValidUrl('not a url'));
});

test('GET /health returns ok', async () => {
  const res = await request(newApp()).get('/health');
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.status, 'ok');
});

test('creates a short link and redirects to it', async () => {
  const app = newApp();
  const created = await request(app).post('/api/links').send({ url: 'https://example.com' });
  assert.strictEqual(created.status, 201);
  assert.match(created.body.code, /^[a-zA-Z0-9]{6}$/);

  const redirect = await request(app).get(`/${created.body.code}`);
  assert.strictEqual(redirect.status, 302);
  assert.strictEqual(redirect.headers.location, 'https://example.com');

  const stats = await request(app).get(`/api/links/${created.body.code}`);
  assert.strictEqual(stats.body.clicks, 1);
});

test('supports custom codes and rejects duplicates', async () => {
  const app = newApp();
  const first = await request(app).post('/api/links').send({ url: 'https://a.com', code: 'my-link' });
  assert.strictEqual(first.status, 201);
  const second = await request(app).post('/api/links').send({ url: 'https://b.com', code: 'my-link' });
  assert.strictEqual(second.status, 409);
});

test('rejects invalid URLs and reserved codes', async () => {
  const app = newApp();
  const bad = await request(app).post('/api/links').send({ url: 'nope' });
  assert.strictEqual(bad.status, 400);
  const reserved = await request(app).post('/api/links').send({ url: 'https://a.com', code: 'metrics' });
  assert.strictEqual(reserved.status, 400);
});

test('unknown code returns 404', async () => {
  const res = await request(newApp()).get('/doesnotexist');
  assert.strictEqual(res.status, 404);
});

test('GET /metrics exposes Prometheus metrics', async () => {
  const app = newApp();
  await request(app).get('/health');
  const res = await request(app).get('/metrics');
  assert.strictEqual(res.status, 200);
  assert.match(res.text, /http_requests_total/);
  assert.match(res.text, /links_created_total/);
});
