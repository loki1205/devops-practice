# URL Shortener: an end-to-end DevOps project

![CI](https://github.com/loki1205/devops-practice/actions/workflows/ci.yml/badge.svg)

A small Node.js URL shortener, used as a vehicle for a complete DevOps setup that runs free on a laptop:
containers, CI, Kubernetes, infrastructure as code, monitoring and configuration management.

The app is deliberately simple. The point of this repo is everything around it.

## What's in it

| Area | Tool | What it does here |
| --- | --- | --- |
| Source control | Git, GitHub | Code, branches and pull requests |
| Containers | Docker, Docker Compose | Multi-stage image (~51 MB compressed); app + Redis run together locally |
| Scripting | Bash, ShellCheck | Health check and Redis backup scripts, linted |
| CI | GitHub Actions | Runs tests on every push; builds a multi-arch image and pushes it to GitHub Container Registry |
| Orchestration | Kubernetes (k3s on Colima) | 2 app replicas + Redis, with liveness and readiness probes |
| Infrastructure as code | Terraform | Creates the namespace, deploys the app and installs monitoring; one `terraform apply` rebuilds everything |
| Monitoring | Prometheus, Grafana | Scrapes the app's `/metrics`; dashboard for traffic, errors and latency, with an alert |
| Configuration management | Ansible | Playbook that sets up a Mac with every tool; idempotent (a second run changes nothing) |

## Architecture

```mermaid
flowchart LR
  dev[Developer] -->|git push| gh[GitHub]
  gh --> ci[GitHub Actions<br/>test + build]
  ci --> ghcr[(GitHub Container<br/>Registry)]

  subgraph mac[Mac]
    tf[Terraform] -->|kubernetes + helm providers| k8s
    ans[Ansible] -->|installs tools| mac
    subgraph colima[Colima VM]
      subgraph k8s[Kubernetes cluster]
        svc[Service] --> app1[app pod]
        svc --> app2[app pod]
        app1 --> redis[(Redis)]
        app2 --> redis
        prom[Prometheus] -->|scrapes /metrics| svc
        graf[Grafana] --> prom
      end
    end
  end
```

## Project structure

```
src/                  app code: server, routes, Redis/in-memory store, metrics
public/               web page
test/                 API tests (node --test + supertest)
Dockerfile            multi-stage build
.dockerignore
compose.yaml          app + Redis for local runs
scripts/
  health-check.sh     checks /health and /ready, exits 1 on failure (cron-friendly)
  redis-backup.sh     snapshots Redis, keeps the newest 7 backups
  traffic.sh          sends fake traffic for the Grafana dashboard
.github/workflows/
  ci.yml              test, then build and push the image
k8s/
  redis.yaml          Redis Deployment + Service
  app.yaml            ConfigMap, app Deployment (2 replicas, probes) + Service
infra/
  main.tf             providers, namespace, and the k8s/ manifests
  monitoring.tf       kube-prometheus-stack Helm release
  monitoring-values.yaml
monitoring/
  servicemonitor.yaml tells Prometheus to scrape the app
ansible/
  setup-mac.yaml      installs the toolchain and starts Colima
docs/images/          screenshots for this README
```

## Run it

### Prerequisites

macOS with Homebrew. The Ansible playbook installs everything else:

```bash
brew install ansible
ansible-playbook ansible/setup-mac.yaml
```

This installs Colima, the Docker CLI, kubectl, Helm, Terraform, Node and ShellCheck, and starts Colima with Kubernetes.

### 1. Just the app

```bash
npm install
npm test            # 7 tests
npm start           # http://localhost:3000, links kept in memory
```

### 2. With Docker Compose

```bash
docker compose up -d --build     # http://localhost:3000, links kept in Redis
./scripts/health-check.sh
./scripts/redis-backup.sh        # writes backups/dump-<timestamp>.rdb
docker compose down
```

### 3. On Kubernetes, with Terraform

```bash
docker build -t url-shortener:1.0 .   # Colima's Kubernetes uses local images directly

cd infra
terraform init
terraform apply
cd ..

kubectl -n url-shortener get pods
kubectl -n url-shortener port-forward svc/url-shortener 8080:80   # http://localhost:8080
```

To rebuild from nothing: `terraform destroy`, then `terraform apply`.

### 4. Monitoring

Monitoring is installed by the same `terraform apply`. Then:

```bash
kubectl apply -f monitoring/servicemonitor.yaml

kubectl -n monitoring port-forward svc/monitoring-grafana 3001:80   # http://localhost:3001 (admin / admin)
./scripts/traffic.sh                                               # needs the 8080 port-forward running
```

![Grafana dashboard for the URL shortener](docs/images/grafana.png)

Useful PromQL queries:

| Panel | Query |
| --- | --- |
| Requests per second, by route | `sum by (route) (rate(http_requests_total{namespace="url-shortener"}[1m]))` |
| Error rate (5xx share) | `sum(rate(http_requests_total{status=~"5.."}[5m])) / sum(rate(http_requests_total[5m]))` |
| Response time, 95th percentile | `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))` |
| Short links not found per second | `sum(rate(link_redirects_total{result="not_found"}[5m]))` |

## The app

### Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/` | Web page for creating links |
| POST | `/api/links` | Create a link: `{"url": "https://...", "code": "optional-custom"}` |
| GET | `/api/links` | 10 most recent links |
| GET | `/api/links/:code` | Stats for one link, including clicks |
| GET | `/:code` | Redirect to the original URL |
| GET | `/health` | Liveness: is the process up? |
| GET | `/ready` | Readiness: can it reach Redis? |
| GET | `/metrics` | Prometheus metrics |

### Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on |
| `REDIS_URL` | unset (in memory) | Redis connection string, e.g. `redis://redis:6379` |
| `BASE_URL` | request host | Public URL used in returned short links |

### Metrics

- `http_requests_total{method, route, status}`: request counter
- `http_request_duration_seconds{method, route, status}`: latency histogram
- `links_created_total`: links created
- `link_redirects_total{result}`: redirects, `found` or `not_found`

The `route` label uses the route pattern (`/:code`), not the real URL, to keep metric cardinality low.

### Built for operations

- Stateless app pods: all data lives in Redis, so any replica can serve any request
- Graceful shutdown on `SIGTERM`, which Docker and Kubernetes send before stopping a container
- Separate liveness and readiness endpoints for Kubernetes probes
- All configuration through environment variables, so one image works everywhere
- Runs as a non-root user in the container

## Design notes

- **Local images in Kubernetes.** Colima's k3s shares Docker's image store, so the cluster uses the locally built
  `url-shortener:1.0` with `imagePullPolicy: IfNotPresent`. CI still publishes a versioned image to GHCR, which is
  what a real cluster would pull.
- **Multi-arch images.** CI builds for `linux/amd64` and `linux/arm64`, so the same image runs on Intel servers and
  Apple Silicon.
- **ServiceMonitor applied with kubectl.** Terraform can't plan a ServiceMonitor until the Helm chart has installed its
  CRDs, so it is applied as a separate step.
- **Terraform state is not committed.** `.terraform/` and `*.tfstate*` are in `.gitignore`; `.terraform.lock.hcl` is
  committed to pin provider versions.

## Clean up

```bash
cd infra && terraform destroy && cd ..   # removes the app and monitoring from the cluster
colima stop                                  # frees the memory
```