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

This creates the root `.env` if missing with a new random database password, validates Compose, builds the backend and frontend and checks the worker build inputs and waits for service health checks. Existing values and database data are preserved. The script adds a random CHANNEL_CACHE_KEY to the root .env if it is missing. A file lock prevents concurrent starts. The first build downloads dependencies; subsequent builds reuse Docker and BuildKit caches. `node_modules` and Rust `target` directories are not copied from the host.

The worker keeps its existing container during normal updates. Changes to `worker/src`, Cargo files, Dockerfile or .dockerignore trigger a build. Only changes to the resulting image layers or runtime configuration trigger replacement. A stopped worker is started again. The ignored `.run.worker` file caches the input checksum and container ID.

Use `./run.sh --restart-worker` to apply worker environment or Compose changes explicitly. This interrupts active connections. Editing mounted proxy lists does not trigger a restart.

Open the website and create your own account. New accounts start with standard access.

```bash
docker compose ps
docker compose logs --tail=100 backend worker
docker compose stop                  # Keep containers and data
docker compose start                 # Restart existing containers
docker compose down                  # Remove containers, preserve database volume
```

Do not use `docker compose down -v` unless you intend to delete the database.

## Configuration and future domain

Edit only the root `.env` and run `./run.sh`. Compose passes each service its own variables. The private file is ignored by Git and uses mode 0600. The template is `.env.example`.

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

To keep LAN access alongside HTTPS, set `APP_URL=https://kickzilla.app`, `COOKIE_SECURE=true`, `APP_LAN_ORIGIN=http://192.168.1.37:3100` and `FRONTEND_BIND=192.168.1.37`. Only use HTTP on a trusted network. Sessions are separate per host. Google sign-in, email links and Stripe returns use the public domain.

The frontend uses same-origin API requests. Provider and database credentials stay on the server.

### Admin payment notifications

Set either or both destinations in the root `.env` and run `./run.sh`.

```dotenv
DISCORD_WEBHOOK_URL=
ADMIN_NOTIFICATION_EMAIL=
```

Use a standard Discord channel webhook URL from discord.com without query parameters. Treat it as a secret. Email uses the existing SMTP settings and a single operator address. Go to **Administration → Notifications**, test delivery and enable each event separately. All switches default to off. Account verification and password resets are independent.

Messages contain the plan, period, amount in USD and channel name. Live purchases, renewals and full refunds are separate from simulated or Stripe test payments. Only new events are queued. Failed deliveries get up to five attempts. Turning off an event discards pending messages for that destination.

Run `docker compose exec -T backend node < tests/notifications.cjs` for a test with temporary tables and simulated deliveries.

### Google sign-in (optional)

1. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), configure branding and audience, then create an OAuth client of type **Web application**. Add test users if required by the audience settings.
2. Register the exact authorized redirect URI `https://your-domain.example/api/auth/google/callback`. For local development use `http://localhost:3100/api/auth/google/callback` with `APP_URL=http://localhost:3100`, `FRONTEND_BIND=127.0.0.1` and `COOKIE_SECURE=false`. A LAN IP over plain HTTP does not qualify under [Google's redirect rules](https://developers.google.com/identity/protocols/oauth2/web-server#uri-validation).
3. Fill in the root `.env` and run `./run.sh`. Keep the secret on the backend. The callback URL is derived from `APP_URL`.

```dotenv
APP_URL=https://your-domain.example
COOKIE_SECURE=true
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
```

Open the exact configured origin. The Google button appears on login and registration when both credentials are set. New users sign in with a Google-verified email. Existing password users sign in normally and choose **Settings → Connect Google** with the same email. A Google-only account can add a password through the reset email flow if SMTP is configured. Keep an alternative sign-in method available before disabling Google.

Run `docker compose exec -T backend node < tests/google.cjs` to test the flow using temporary database tables and simulated Google token responses.

### Accounts and email

`APP_ENV=development` creates accounts immediately. `APP_ENV=production` creates a password account only after the visitor opens the emailed link (valid 24 hours). Password reset works in both modes once SMTP is configured (link valid 1 hour). Without SMTP, production sign-up returns an error instead of skipping confirmation. Existing accounts are unaffected.

```dotenv
APP_ENV=production
APP_URL=https://your-domain.example
COOKIE_SECURE=true
SMTP_HOST=smtp.your-provider.example
SMTP_PORT=587
SMTP_USER=your-login
SMTP_PASSWORD='your-password'
SMTP_FROM='kickZILLA <no-reply@your-domain.example>'
```

Use the SMTP details from any provider and add the SPF and DKIM records it lists to your domain's DNS. Port 587 requires STARTTLS, 465 uses TLS. Run `./run.sh`, then look for `SMTP connection verified.` in `docker compose logs backend`.

Nginx trusts the gateway at 192.168.1.1 to append its actual peer to X-Forwarded-For. It walks back through the Cloudflare ranges in `frontend/nginx.conf` to find the visitor. Update the gateway when moving hosts and check the ranges against https://api.cloudflare.com/client/v4/ips. Direct Docker clients cannot select their IP via headers. Clients behind a shared NAT share an IP allowance.

Sustained limits per address are 10 pages/s, 60 assets/s and 20 API calls/s, with 80 simultaneous active requests. API calls also have a 5/s allowance per session and IP. Authentication POSTs except logout allow 30 initial attempts per IP and refill at 2/min. Run `sudo bash tests/nginx.sh` after building to exercise the proxy and rate limits in a disposable network namespace. The test requires Linux, Docker, nsenter and Python 3.

### Administration

The Administration link appears in the dashboard for accounts with `users.is_admin = true`. The panel lists accounts, manages the proxy list, starts or pauses active subscriptions, and answers support tickets. The support inbox filters by who wrote last, searches customers and messages, and can reply to or close several tickets at once. Administrators see an alert in the header and sidebar while a customer is waiting for a reply. Worker settings are stored in `app_settings`. The worker refreshes them every three seconds. The provider timeout applies to HTTP requests and WebSocket setup. The channel check interval controls how often a running subscription looks up its stream.

Arrival style, natural fluctuation and the connection ramp are per-channel settings a subscriber edits in their own Viewer engine, so each subscription tunes its own crowd. Channel lookups use the direct connection; the saved proxy list (default `192.168.1.32:10101`, added at startup) is used only for the viewer token and watching WebSocket. Proxies are stored in `proxies`, editable and testable from the panel; each entry can be checked with an HTTP CONNECT (or a SOCKS5 handshake) probe.

To grant access to an existing account, set its role from PostgreSQL using its exact login email:

```sql
UPDATE users SET is_admin = true WHERE email = 'owner@example.test';
```

## Available functions

- React landing page using the original images, palette, typography, section layouts and adapted copy.
- Register, sign in/out, profile editing and password changes. Password changes revoke existing sessions.
- One 30-minute trial per account with a limit of 20 viewer connections, initially paused. The clock starts on activation and continues while paused or offline.
- Viewer channel, target count, start delay, connection ramp, arrival style and natural fluctuation, per channel, with start and pause controls.
- Separate Rust worker with stream detection, WebSocket sessions, reconnects, connection metrics, runtime heartbeat and error reporting.
- Real connection history, provider-reported channel count, activity log and JSON export.
- Persistent support requests and service status page.
- Egg / Mega Kaiju / Atomic King catalogue adapted from the reference: $9 / $24 / $58 for 30 days or $3 / $8 / $24 for 7 days.

**Chat bot and follow bot are unavailable.** Their controls are disabled and their status is visible on the site and dashboard. Checkout requires Stripe configuration. Support requests are stored locally; ticket notifications by email and automatic replies are not configured.

### Stripe Checkout

Use `APP_ENV=development` with `PAYMENT_MODE=dry_run` for local simulations or `stripe_test` for Stripe sandbox checkout. Set `disabled` to stop checkout. Live sales require `APP_ENV=production`, `PAYMENT_MODE=stripe_live`, a live secret, webhook secret, HTTPS and secure cookies.

Set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET in the root .env, then run ./run.sh. Start with a Stripe test secret. Hosted Checkout requires no browser key. APP_URL must match the browser origin. For local testing, use the Stripe CLI on the Docker host with the same Stripe account.

    stripe listen --forward-to http://127.0.0.1:8100/api/billing/webhook

Use the signing secret printed by that listener. For live operation configure a public HTTPS endpoint at /api/billing/webhook with its own signing secret and checkout.session.completed, checkout.session.expired and checkout.session.async_payment_succeeded. LAN addresses cannot receive Stripe webhooks directly.

New Stripe purchases renew automatically every 7 or 30 days. Existing one-time purchases stay prepaid. In development with Stripe Test enabled, an administrator with a paid test subscription and no other active plan can start real workers. This access starts paused and expires when the administrator role is removed or the backend starts outside development Stripe Test. Test purchases by regular users and dry runs never grant engine access. Cancellation takes effect at the end of the paid period. Subscribe to invoice.paid, invoice.payment_failed, invoice.updated, customer.subscription.updated, customer.subscription.deleted, charge.refunded and charge.dispute.created/closed in addition to the Checkout events above.

In Stripe Dashboard → Billing → Revenue recovery, configure automatic card retries in each environment. Suggested schedule for weekly plans is three retries within the week, then cancellation. The app reads attempt_count and next_payment_attempt and never launches competing payment attempts. A failed payment does not extend access.

Run the offline checkout test with docker compose exec -T backend node < tests/billing.cjs.

### Kick channel cache

The dashboard, Channel Checker and the default worker share one profile lookup per normalized channel. Concurrent requests for the same Kick resource share the pending response. Data refreshes on demand.

| Resource | Freshness | Storage |
| --- | --- | --- |
| Basic profile | 24 hours | API memory |
| Live dashboard and Checker profile | 60 seconds | Same profile entry |
| Active worker | Configured channel check interval, with 500 ms scheduling tolerance | Same profile entry, no stale fallback |
| Top clips | 24 hours | API memory and PostgreSQL |
| Recent broadcasts | 6 hours | API memory and PostgreSQL |
| Missing channel | 10 minutes | API memory |

An upstream outage allows a marked cached profile for up to 5 minutes total age in live views or 48 hours for basic previews. The API waits 30 seconds before another attempt on a failed profile and 5 minutes for failed media requests. HTTP 429 pauses upstream requests according to Retry-After, with a one-minute default. Expired media rows are removed on startup and hourly. Video streams and playback segments are outside this cache.

The worker uses a private API route authenticated with CHANNEL_CACHE_KEY for the default Kick host. Custom KICK_HTTP_BASE providers use direct lookups. Run `cd backend && npm run build && cd .. && node --test tests/channel-checker.cjs` to check caching with mocked responses.

### Viewer engine and provider access

The worker is implemented in Rust; it is not the Python application wrapped in a container. It follows the original subscription lifecycle: desired state in PostgreSQL, online checks, delayed/ramped connections, channel handshakes, heartbeats, reconnects and independent worker reporting. Backend restarts do not control or kill its sessions.

`KICK_HTTP_BASE` and `KICK_WS_BASE` default to the provider endpoints. `KICK_CLIENT_TOKEN` is left empty: a provider credential cannot be freshly generated locally. If required for your authorized integration, configure a valid provider client token in `worker/.env` and rerun `./run.sh`. No old provider token, environment files or accounts were copied. At your explicit request, the old proxy lists were copied separately to the private files described below.

The new engine uses ordinary HTTPS and WebSocket clients. It supports configured HTTP/HTTPS CONNECT and SOCKS5 proxies. It does not port the old Tor pool, TLS browser impersonation or residential proxy claims. Provider access or protocol changes may prevent connections; errors are visible in the dashboard. A connected socket is not a guaranteed counted viewer. The integration was tested against a local mock; live Kick viewer effectiveness has not been verified.

## Proxy files

The existing proxy lists were copied from the old application's `backend/proxies/` into:

- `worker/proxies/default.txt`: fallback connection list. Profile lookups use the API cache.
- `worker/proxies/tokens.txt`: token and WebSocket connections; falls back to `default.txt` when empty.

Each token request and its WebSocket use the same selected proxy. Starting entries rotate in file order. On a connection failure, the worker tries the next entry up to the configured attempt limit, using each route at most once per operation. Provider HTTP errors such as 403 and 429 are reported directly. Supported forms are `http://user:password@host:port`, `https://user:password@host:port`, `socks5://user:password@host:port` and `socks5h://user:password@host:port`. A URL without a scheme uses HTTP. `localhost` explicitly selects a direct connection. Blank lines and `#` comments are ignored.

Lists are read when a new channel request or connection attempt is made. Existing sockets pick up changes when they reconnect. A direct route is attempted when the effective list is empty or explicitly includes `localhost`.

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

## Health checks

- **Containers:** Docker checks every service. `/api/live` covers the API process only; `/api/health` also queries PostgreSQL. `/status` shows the API, database and worker.
- **Self-healing:** the API, worker and website carry the `autoheal=true` label. An autoheal container already running on the host (here `kickbot_autoheal`) restarts them when they turn unhealthy. Without one, the label does nothing. PostgreSQL is never restarted automatically.

The worker label takes effect after its next replacement, for example `./run.sh --restart-worker`.

## Data retention

The worker cleans up at startup and every hour; samples are trimmed continuously. The API cleans the Kick cache at startup and every hour.

| Table | Limit |
| --- | --- |
| `viewer_samples` | 72 hours |
| `events` | 30 days and the newest 1000 per subscription |
| `viewer_settings_history` | newest 20 per subscription |
| `sessions` | until expiry (7 days) |
| `email_tokens` | 1 hour after expiry |
| `kick_media_cache` | up to 24 hours and 5000 rows |
| `orders` | cancelled or failed without a payment: 90 days and the newest 50 per user; all others are kept |
| `tickets`, `ticket_messages` | kept; 10 open requests per user, 200 customer messages per request |

Accounts, subscriptions and paid orders are never deleted automatically.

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
