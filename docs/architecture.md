# Architecture and migration notes

## Sources reviewed

- `/root/demo-nginx/content/kickzilla/index.html` and its `assets/`: visual identity, hero, preview, feature cards, join engine, onboarding, pricing and FAQ.
- `/root/kickbot-react-fastapi/README.md`, `AGENTS.md`, `design.md`, `PRICING_ANALYSIS.md`: existing product model, deployment and documented decisions.
- Existing `backend/app/bot_engine/{instance,viewer,token,ws_headers}.py` and `backend/app/seeds.py`: viewer lifecycle, protocol messages, stream detection and catalogue conventions.

The original HTML is archived in `reference.html` for design comparison. The adapted landing content and original styles live in `frontend/src/content/`; React provides navigation, forms and the API-backed pricing island. Marketing preview values are explicitly illustrative. The dashboard renders actual API data.

## Boundaries

React → Nginx `/api` → NestJS → PostgreSQL ← Rust worker.

There are three separate application images and one standard PostgreSQL service. The worker has no public HTTP server. API routes only update database state. The worker synchronizes desired state every three seconds, checks live channels every thirty seconds, publishes heartbeat and runtime counters every three seconds, and samples metrics every fifteen seconds. It retains metrics and events for thirty days.

Configuration changes reconcile worker tasks, cancelling old sockets before creating replacements. Removing a job, pausing, expiry and process shutdown cancel the owning task; its JoinSet aborts child socket tasks. An atomic counter guard decrements connections on disconnect or cancellation. The dashboard marks stale worker data offline and does not present stale connections as active. `MAX_TOTAL_VIEWERS` defaults to 600 across all jobs; excess jobs wait with a capacity message.

## Persistence and authentication

PostgreSQL owns users, opaque sessions, subscriptions, events, metric samples, tickets and the worker heartbeat. Startup applies the initial idempotent migration inside a transaction with an advisory lock. Future schema changes should add a numbered migration and explicit application logic; do not silently alter an existing production schema.

Passwords use Node's established scrypt implementation with a random salt. Opaque random session tokens are stored only as hashes in the database and sent as HTTP-only SameSite cookies. Password changes revoke previous sessions. Writes validate the browser origin and reject cross-site fetches. Input schemas enforce channel syntax, target limits, timing bounds and ownership. Trial activation locks the user row to prevent concurrent double claims. Plan checkout is explicitly unavailable rather than granting an unpaid paid plan.

The HTTP setup is for local development. `COOKIE_SECURE` must be enabled for an HTTPS domain. Host ports bind only to loopback by default. Nginx resolves backend service names through Docker DNS, so backend recreation does not leave a permanently stale upstream address.

## Deliberate differences from the old engine

The Python engine included a Tor/proxy pool and browser TLS impersonation. The Tor service and TLS impersonation are not part of this Rust implementation. HTTP/HTTPS CONNECT and SOCKS5 transport are supported using the two private lists explicitly requested by the user. Standard reqwest and tokio-tungstenite implement the connection lifecycle and report provider access errors. The provider client token remains unset until supplied for the new installation. Proxy lists were copied from the previous application; token and WebSocket traffic keep the same selected proxy. Local mock tests establish protocol and state handling; they do not establish live service effectiveness.

Paid billing, SMTP delivery, chatbot, follow bot, multi-channel paid entitlements and a staff administration UI are not implemented. Catalogue channel counts from the old marketing page are not offered as active entitlements. Support requests persist in PostgreSQL for the operator. There are no fabricated sales, testimonials, countdown promotions or dashboard viewer metrics.
