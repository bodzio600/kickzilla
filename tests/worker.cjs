const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { randomUUID } = require("node:crypto");
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const email = `worker-smoke-${randomUUID()}@example.test`;
let cookie, id;
async function request(path, method = "GET", body, expectedStatus) {
  const r = await fetch("http://backend:8100/api" + path, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json();
  if (r.headers.get("set-cookie"))
    cookie = r.headers.get("set-cookie").split(";")[0];
  if (expectedStatus) assert.equal(r.status, expectedStatus, JSON.stringify(d));
  else assert.ok(r.ok, JSON.stringify(d));
  return d;
}
async function waitFor(check, label, timeoutMs = 45000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw Error("Timed out: " + label);
}
async function sub() {
  return (await db.query("SELECT * FROM subscriptions WHERE id=$1", [id]))
    .rows[0];
}
(async () => {
  try {
    await request("/admin/settings", "GET", undefined, 401);
    await request("/auth/register", "POST", {
      email,
      password: "Worker-test-password-2026!",
      displayName: "Worker Test",
    });
    await request("/admin/settings", "GET", undefined, 403);
    await request("/admin/settings", "PATCH", {}, 403);
    await db.query("UPDATE users SET is_admin=true WHERE email=$1", [email]);
    assert.equal((await request("/auth/me")).is_admin, true);
    const seed = await db.query("SELECT url FROM proxies WHERE url=$1", [
      "http://192.168.1.32:10101",
    ]);
    assert.equal(seed.rowCount, 1, "default proxy seeded at startup");
    const added = await request("/admin/proxies", "POST", {
      url: "http://test-user:test-password@proxy:8888",
    });
    assert.equal(added.url, "http://test-user:test-password@proxy:8888");
    assert.equal(added.enabled, true);
    assert.ok((await request("/admin/proxies")).items.some((p) => p.id === added.id));
    await request("/admin/proxies", "POST", { url: added.url }, 409);
    await request("/admin/proxies", "POST", { url: "not a proxy" }, 400);
    const checked = await request("/admin/proxies/" + added.id + "/check", "POST");
    assert.equal(checked.check_ok, true, JSON.stringify(checked));
    await request("/admin/proxies/" + added.id, "PATCH", { enabled: false });
    assert.equal(
      (await request("/admin/proxies")).items.find((p) => p.id === added.id).enabled,
      false,
    );
    await request("/admin/proxies/" + added.id, "DELETE");
    assert.ok(!(await request("/admin/proxies")).items.some((p) => p.id === added.id));
    // Point the worker at the local mock proxy: wrong credentials first so the
    // failover path is still exercised, then the working route.
    await db.query("DELETE FROM proxies");
    await db.query(
      `INSERT INTO proxies(url, created_at) VALUES
         ($1, now() - interval '1 second'), ($2, now())`,
      [
        "http://test-user:wrong-password@proxy:8888",
        "http://test-user:test-password@proxy:8888",
      ],
    );
    const users = await request("/admin/users");
    assert.ok(users.items.some((user) => user.email === email && user.is_admin));
    assert.ok(users.items.every((user) => !("password_hash" in user)));
    const ticket = await request("/tickets", "POST", {
      subject: "Proxy smoke test",
      message: "Verify administrator ticket actions.",
    });
    await request("/admin/tickets/" + ticket.id, "PATCH", { status: "closed" });
    assert.equal((await request("/admin/tickets")).items[0].status, "closed");
    await request("/admin/tickets/" + ticket.id, "PATCH", { status: "open" });
    assert.equal((await request("/admin/tickets")).items[0].status, "open");
    const s = await request("/subscriptions/trial", "POST", {
      channel: "mock_channel",
    });
    id = s.id;
    await request("/subscriptions/" + id, "PATCH", {
      targetViewers: 2,
      rampSeconds: 0,
      startDelaySeconds: 0,
      desiredState: "running",
      fluctuationPercent: 0,
      rampStartPercent: 100,
      rampEndPercent: 0,
    });
    const configured = await sub();
    assert.equal(configured.fluctuation_percent, 0);
    assert.equal(configured.ramp_start_percent, 100);
    assert.equal(configured.ramp_end_percent, 0);
    await request(
      "/subscriptions/" + id,
      "PATCH",
      { fluctuationPercent: 21 },
      400,
    );
    await waitFor(
      async () => (await sub()).active_viewers === 2,
      "two live sockets",
    );
    const metrics = await (await fetch("http://mock:8080/metrics")).json();
    assert.ok(metrics.handshakes >= 2);
    const proxyMetrics=await (await fetch('http://proxy:8888/metrics')).json();
    // The viewer token and WebSocket go through the proxy; channel lookups do not.
    assert.ok(proxyMetrics.httpRequests>=3);
    assert.ok(proxyMetrics.connectRequests>=2);
    assert.ok(proxyMetrics.authFailures >= 1);
    assert.equal(metrics.open, 2);
    const originalSettings = await request("/admin/settings");
    const settings = {
      proxy_attempts: originalSettings.proxy_attempts,
      provider_timeout_seconds: originalSettings.provider_timeout_seconds,
      channel_check_seconds: 5,
    };
    await request("/admin/settings", "PATCH", { ...settings, proxy_attempts: 0 }, 400);
    await request("/admin/settings", "PATCH", settings);
    assert.equal((await request("/admin/settings")).channel_check_seconds, 5);
    await fetch("http://mock:8080/offline");
    await waitFor(async () => (await sub()).status === "waiting_for_live", "live settings reload", 18000);
    await fetch("http://mock:8080/online");
    await waitFor(async () => (await sub()).active_viewers === 2, "resume after settings reload");
    // A raised target ramps up gradually from the current count, never jumping.
    await request("/subscriptions/" + id, "PATCH", {
      targetViewers: 6,
      rampSeconds: 12,
    });
    await new Promise((r) => setTimeout(r, 4000));
    const growing = (await sub()).active_viewers;
    assert.ok(
      growing >= 2 && growing < 6,
      `target grew gradually instead of jumping (was ${growing})`,
    );
    await waitFor(async () => (await sub()).active_viewers === 6, "ramped to the new target");
    await request("/subscriptions/" + id, "PATCH", {
      targetViewers: 1,
      rampSeconds: 0,
    });
    await waitFor(async () => (await sub()).active_viewers === 1, "scale down");
    await fetch("http://mock:8080/offline");
    await waitFor(
      async () =>
        (await sub()).status === "waiting_for_live" &&
        (await sub()).active_viewers === 0,
      "offline disconnect",
    );
    await fetch("http://mock:8080/online");
    await waitFor(
      async () => (await sub()).active_viewers === 1,
      "resume on live",
    );
    assert.ok((await request("/admin/subscriptions")).items.some((sub) => sub.id === id));
    await request("/admin/subscriptions/" + id, "PATCH", { desiredState: "paused" });
    await waitFor(
      async () =>
        (await sub()).status === "paused" && (await sub()).active_viewers === 0,
      "pause",
    );
    await waitFor(
      async () =>
        (await (await fetch("http://mock:8080/metrics")).json()).open === 0,
      "socket cleanup",
    );
    await request("/subscriptions/" + id, "PATCH", {
      channel: "blocked",
      desiredState: "running",
    });
    await waitFor(
      async () => (await sub()).status === "lookup_error",
      "provider error",
    );
    assert.match((await sub()).last_error, /403/);
    await db.query(
      "UPDATE subscriptions SET expires_at=now()-interval '1 second' WHERE id=$1",
      [id],
    );
    await waitFor(async () => (await sub()).status === "expired", "expiry");
    await request("/admin/subscriptions/" + id, "PATCH", { desiredState: "running" }, 404);
    console.log(
      "PASS: Admin access, settings validation and live reload, ticket actions, proxy management and failover, authenticated WebSocket connections, scaling, pausing, provider errors and expiry against local mocks.",
    );
  } finally {
    await db.query("DELETE FROM users WHERE email=$1", [email]);
    await db.end();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
