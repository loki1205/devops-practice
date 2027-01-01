# URL Shortener

A small Node.js URL shortener built as a practice project for DevOps tools
(Docker, Kubernetes, Terraform, Ansible, Prometheus, Grafana, GitHub Actions and shell scripting).

The app itself is deliberately simple, so you can spend your time on the DevOps side.

## Run it locally

Requires Node.js 20 or later.

```bash
npm install
npm start          # or: npm run dev  (restarts on file changes)
```

Open http://localhost:3000, paste a URL and shorten it.

By default links are stored **in memory** (lost on restart). To use Redis, set `REDIS_URL`:

```bash
REDIS_URL=redis://localhost:6379 npm start
```

## Run the tests

```bash
npm test
```

Uses Node's built-in test runner and Supertest. No Redis needed.

## Endpoints

| Method | Path               | Purpose                                         |
|--------|--------------------|-------------------------------------------------|
| GET    | `/`                | Web page for creating links                     |
| POST   | `/api/links`       | Create a link: `{"url": "...", "code": "opt"}`  |
| GET    | `/api/links`       | 10 most recent links                            |
| GET    | `/api/links/:code` | Stats for one link (including clicks)           |
| GET    | `/:code`           | Redirect to the original URL                    |
| GET    | `/health`          | Liveness check (is the process up?)             |
| GET    | `/ready`           | Readiness check (can it reach storage?)         |
| GET    | `/metrics`         | Prometheus metrics                              |

Example:

```bash
curl -X POST localhost:3000/api/links \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://example.com"}'
```

## Configuration

| Variable    | Default            | Description                               |
|-------------|--------------------|-------------------------------------------|
| `PORT`      | `3000`             | Port to listen on                         |
| `REDIS_URL` | (unset, in memory) | Redis connection string                   |
| `BASE_URL`  | request host       | Public URL used when returning short links |

## Metrics

`/metrics` exposes default Node.js process metrics plus:

- `http_requests_total{method, route, status}`: request counter
- `http_request_duration_seconds{method, route, status}`: latency histogram
- `links_created_total`: links created
- `link_redirects_total{result}`: redirects (`found` / `not_found`)

The `route` label uses the route pattern (`/:code`), not the actual URL,
to keep metric cardinality low.

## Already built in for later steps

- **Graceful shutdown** on `SIGTERM`, which Docker and Kubernetes send when stopping a container
- **Health and readiness endpoints** for Kubernetes liveness and readiness probes
- **Config through environment variables**, so the same image works everywhere
- **Tests** ready to run in GitHub Actions

## Project structure

```
src/
  server.js    starts the server, handles shutdown
  app.js       routes and validation
  store.js     in-memory or Redis storage
  metrics.js   Prometheus metrics
public/
  index.html   web page
test/
  app.test.js  API tests
```

## Next: step 2

Write a multi-stage `Dockerfile` for this app, then a `compose.yaml`
that runs the app with Redis (`REDIS_URL=redis://redis:6379`).
