# kickZILLA

A new, independent application based on the kickZILLA design in `/root/demo-nginx/content/kickzilla` and the viewer subscription workflow in `/root/kickbot-react-fastapi`.

**Local website: http://127.0.0.1:3100**

**Local API: http://127.0.0.1:8100/api/health**

Both published ports bind to `127.0.0.1` by default. PostgreSQL and the worker have no published ports. No domain, DNS record or public proxy is configured.

## Start everything

Requires Docker Engine, Docker Compose v2+, Bash, `flock`, Python 3 and internet access for the first image build.

```bash
./run.sh
```

This creates missing `.env` files with a new random database password, validates Compose, builds all three application images and waits for service health checks. Existing environment files and database data are preserved. A file lock prevents concurrent starts. The first build downloads dependencies; subsequent builds reuse Docker and BuildKit caches. `node_modules` and Rust `target` directories are not copied from the host.

Open the website and create your own account. No default administrator or shared login exists.

```bash
docker compose ps
docker compose logs --tail=100 backend worker
docker compose stop                  # Keep containers and data
docker compose start                 # Restart existing containers
docker compose down                  # Remove containers, preserve database volume
```

Do not use `docker compose down -v` unless you intend to delete the database.

## Configuration and future domain

Each application directory contains a fresh `.env` and a safe `.env.example`. The root `.env` controls Compose. Environment files are ignored by Git and created with mode `0600`; no credentials or user data were copied from the old application.

| Variable            | Default                 | Purpose                                          |
| ------------------- | ----------------------- | ------------------------------------------------ |
| `FRONTEND_PORT`     | `3100`                  | Website port on the host                         |
| `API_PORT`          | `8100`                  | Local API port on the host                       |
| `FRONTEND_BIND`     | `127.0.0.1`             | Address on which the website listens             |
| `APP_URL`           | `http://localhost:3100` | Browser origin, including scheme and custom port |
| `POSTGRES_PASSWORD` | Fresh random value      | Password for this application's database         |
| `COOKIE_SECURE`     | `false`                 | Set to `true` when the browser uses HTTPS        |

For access from other devices on this LAN, the current installation uses:

```dotenv
FRONTEND_BIND=192.168.1.37
FRONTEND_PORT=3100
APP_URL=http://192.168.1.37:3100
COOKIE_SECURE=false
```

Open **http://192.168.1.37:3100/** from a device on the same network. Binding to `127.0.0.1` only permits access from the server itself. The API host port remains on loopback; browsers use the frontend's `/api` proxy. A fresh checkout still defaults to loopback until you choose a LAN bind address.

To change the port, edit `FRONTEND_PORT` and `APP_URL`, then run `./run.sh`. The backend automatically also accepts the configured localhost and 127.0.0.1 website origins.

To use a domain later, set:

```dotenv
APP_URL=https://your-domain.example
COOKIE_SECURE=true
FRONTEND_BIND=127.0.0.1
FRONTEND_PORT=3100
```

Point a separately configured HTTPS reverse proxy for that domain to `http://127.0.0.1:3100`, then run `./run.sh`. Nginx accepts the domain without rebuilding the frontend. `APP_URL` configures the accepted browser origin; it does not provision DNS, TLS certificates or a proxy. The frontend calls the relative `/api` path on either a port or domain, so no browser API URL needs changing.

`frontend/.env` is intentionally free of secrets; the production UI uses same-origin API requests. Runtime worker settings belong in `worker/.env`. Database credentials are injected into backend and worker by Compose.

## Available functions

- React landing page using the original images, palette, typography, section layouts and adapted copy.
- Register, sign in/out, profile editing and password changes. Password changes revoke existing sessions.
- One 30-minute trial per account with a limit of 20 viewer connections, initially paused. The clock starts on activation and continues while paused or offline.
- Viewer channel, target count, start delay, ramp, start and pause controls.
- Separate Rust worker with stream detection, WebSocket sessions, reconnects, connection metrics, runtime heartbeat and error reporting.
- Real connection history, provider-reported channel count, activity log and JSON export.
- Persistent support requests and service status page.
- Egg / Mega Kaiju / Atomic King catalogue adapted from the reference: $12 / $39 / $99 monthly.

**Chat bot and follow bot are unavailable.** Their controls are disabled and their status is visible on the site and dashboard. **Paid checkout is not configured** and returns an explicit unavailable response without taking a payment. Support requests are stored locally; email delivery and automatic replies are not configured.

### Viewer engine and provider access

The worker is implemented in Rust; it is not the Python application wrapped in a container. It follows the original subscription lifecycle: desired state in PostgreSQL, online checks, delayed/ramped connections, channel handshakes, heartbeats, reconnects and independent worker reporting. Backend restarts do not control or kill its sessions.

`KICK_HTTP_BASE` and `KICK_WS_BASE` default to the provider endpoints. `KICK_CLIENT_TOKEN` is left empty: a provider credential cannot be freshly generated locally. If required for your authorized integration, configure a valid provider client token in `worker/.env` and rerun `./run.sh`. No old provider token, environment files or accounts were copied. At your explicit request, the old proxy lists were copied separately to the private files described below.

The new engine uses ordinary HTTPS and WebSocket clients. It supports configured HTTP/HTTPS CONNECT and SOCKS5 proxies. It does not port the old Tor pool, TLS browser impersonation or residential proxy claims. Provider access or protocol changes may prevent connections; errors are visible in the dashboard. A connected socket is not a guaranteed counted viewer. The integration was tested against a local mock; live Kick viewer effectiveness has not been verified.

## Proxy files

The existing proxy lists were copied from the old application's `backend/proxies/` into:

- `worker/proxies/default.txt`: channel API requests and the fallback connection list.
- `worker/proxies/tokens.txt`: token and WebSocket connections; falls back to `default.txt` when empty.

Each token request and its WebSocket use the same selected proxy. Entries rotate in file order. Supported forms are `http://user:password@host:port`, `https://user:password@host:port`, `socks5://user:password@host:port` and `socks5h://user:password@host:port`. A URL without a scheme uses HTTP. `localhost` explicitly selects a direct connection, as in the old application; blank lines and `#` comments are ignored. SOCKS5 names are resolved through the proxy.

Lists are read when a new channel request or connection attempt is made. Existing sockets keep their original proxy until reconnection. There is no silent direct fallback for a failing configured proxy. Edit both files and restart the worker if you need all existing sockets to pick up a change immediately.

Real lists are ignored by Git and excluded from the Docker build context and image. Compose mounts the directory read-only into the worker. Files use mode `0640` and the directory uses `0750`; the non-root worker has the root group only to read these configuration files. Proxy URLs and credentials are not returned by the API or included in error messages. Both lists are included in private backups. The committed `*.example.txt` files contain comments only; `run.sh` creates missing private files from those examples on a fresh checkout.

## Files

```text
.
├── docker-compose.yml          # All services, networks, volume, ports, health checks
├── run.sh                      # Create missing env files, cached build and startup
├── backup.sh                   # PostgreSQL + source/config backup
├── .env.example
├── frontend/                   # React + TypeScript + Vite, served by Nginx
│   ├── src/                    # Public pages, dashboard, API client, components, styles
│   └── public/assets/          # Copied kickZILLA design assets
├── backend/                    # NestJS + PostgreSQL, cookie sessions
│   ├── migrations/             # Versioned schema, applied at startup under a DB lock
│   └── src/
├── worker/                     # Rust viewer process, dedicated application image
├── scripts/                    # Environment generation and test runners
├── tests/                      # API, browser and isolated worker integration tests
├── docs/                       # Architecture notes and original design reference
└── backup/                     # Generated private backups; ignored by Git
```

## Back up and restore

```bash
./backup.sh
```

Creates `backup/<UTC timestamp>-<suffix>/` with:

- `database.dump`: PostgreSQL custom-format dump.
- `config-and-source.tar.gz`: application source and configuration, including private `.env` files, excluding `.git`, previous backups, artifacts and dependency/build directories.
- `SHA256SUMS`: checksums of both archives.

Backups are private (`0700` directory and `0600` files), contain credentials and are ignored by Git. Backups are never removed automatically. Do not send them to a public repository.

For a restore, first stop backend and worker, start `db` using the matching configuration, and import the dump. This **replaces existing application data**:

```bash
# Replace the example timestamp with your actual backup directory.
(cd backup/EXAMPLE && sha256sum -c SHA256SUMS)
docker compose stop backend worker frontend
docker compose exec -T db sh -c 'pg_restore --clean --if-exists --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < backup/EXAMPLE/database.dump
./run.sh
```

Use the source archive to recover a missing installation into an empty directory, preserving the original `.env` password when restoring its database volume. Do not regenerate the database password for an existing initialized volume without also changing the PostgreSQL role password.

## Verification

```bash
./scripts/test.sh                # API tests; removes its own test accounts
./scripts/test-worker.sh         # Isolated temporary stack and mock; no Kick requests
```

The worker test uses the built images, its own temporary PostgreSQL database and no published ports. It verifies connection handshakes, scale changes, offline detection, resume, pause, socket cleanup, provider errors and expiry. Its stack is removed on exit.

For browser checks, provide an installed Playwright module and Chromium executable if needed:

```bash
PLAYWRIGHT_MODULE=/path/to/playwright CHROMIUM_PATH=/path/to/chrome node tests/browser.cjs
```

Screenshots are saved to the ignored `artifacts/` directory. The browser test leaves an identifiable test account for inspection; see `artifacts/ui-test-account.json`.
