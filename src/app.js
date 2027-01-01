const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { register, metricsMiddleware, linksCreated, redirects } = require('./metrics');

const CODE_LENGTH = 6;
const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no look-alikes
const CUSTOM_CODE = /^[a-zA-Z0-9_-]{3,30}$/;
const RESERVED = new Set(['api', 'health', 'ready', 'metrics']);

function randomCode() {
  const bytes = crypto.randomBytes(CODE_LENGTH);
  return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
}

function isValidUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function createApp(store) {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));
  app.use(metricsMiddleware);
  app.use(express.static(path.join(__dirname, '..', 'public')));

  // Liveness: is the process up?
  app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  // Readiness: can we reach storage? (used later by Kubernetes probes)
  app.get('/ready', async (req, res) => {
    try {
      await store.ping();
      res.json({ status: 'ready', store: store.type });
    } catch (err) {
      res.status(503).json({ status: 'not ready', error: err.message });
    }
  });

  app.get('/metrics', async (req, res) => {
    res.set('Content-Type', register.contentType);
    res.send(await register.metrics());
  });

  // Create a short link: { "url": "https://...", "code": "optional-custom" }
  app.post('/api/links', async (req, res, next) => {
    try {
      const { url, code: custom } = req.body || {};
      if (!isValidUrl(url)) {
        return res.status(400).json({ error: 'Enter a full URL starting with http:// or https://' });
      }

      let code;
      if (custom) {
        if (!CUSTOM_CODE.test(custom) || RESERVED.has(custom)) {
          return res.status(400).json({ error: 'Custom codes use 3-30 letters, numbers, - or _' });
        }
        if (await store.exists(custom)) {
          return res.status(409).json({ error: `"${custom}" is already taken` });
        }
        code = custom;
      } else {
        do {
          code = randomCode();
        } while (await store.exists(code));
      }

      await store.save(code, url);
      linksCreated.inc();
      const host = process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;
      res.status(201).json({ code, url, shortUrl: `${host}/${code}` });
    } catch (err) {
      next(err);
    }
  });

  // Most recent links
  app.get('/api/links', async (req, res, next) => {
    try {
      res.json(await store.recent(10));
    } catch (err) {
      next(err);
    }
  });

  // Stats for one link
  app.get('/api/links/:code', async (req, res, next) => {
    try {
      const link = await store.get(req.params.code);
      if (!link) return res.status(404).json({ error: 'Link not found' });
      res.json({ code: req.params.code, ...link });
    } catch (err) {
      next(err);
    }
  });

  // Redirect: GET /abc123 -> original URL
  app.get('/:code', async (req, res, next) => {
    try {
      const link = await store.get(req.params.code);
      if (!link) {
        redirects.inc({ result: 'not_found' });
        return res.status(404).send('Short link not found');
      }
      redirects.inc({ result: 'found' });
      await store.incrementClicks(req.params.code);
      res.redirect(302, link.url);
    } catch (err) {
      next(err);
    }
  });

  // Error handler
  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

module.exports = { createApp, isValidUrl };
