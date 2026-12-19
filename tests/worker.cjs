const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { randomUUID } = require("node:crypto");
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const email = `worker-smoke-${randomUUID()}@example.test`;
let cookie, id;
async function request(path, method = "GET", body) {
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
  assert.ok(r.ok, JSON.stringify(d));
  return d;
}
async function waitFor(check, label) {
  const end = Date.now() + 45000;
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
    await request("/auth/register", "POST", {
      email,
      password: "Worker-test-password-2026!",
      displayName: "Worker Test",
    });
    const s = await request("/subscriptions/trial", "POST", {
      channel: "mock_channel",
    });
    id = s.id;
    await request("/subscriptions/" + id, "PATCH", {
      targetViewers: 2,
      rampSeconds: 0,
      desiredState: "running",
    });
    await waitFor(
      async () => (await sub()).active_viewers === 2,
      "two live sockets",
    );
    const metrics = await (await fetch("http://mock:8080/metrics")).json();
    assert.ok(metrics.handshakes >= 2);
    const proxyMetrics=await (await fetch('http://proxy:8888/metrics')).json();
    assert.ok(proxyMetrics.httpRequests>=3);
    assert.ok(proxyMetrics.connectRequests>=2);
    assert.equal(proxyMetrics.authFailures,0);
    assert.equal(metrics.open, 2);
    await request("/subscriptions/" + id, "PATCH", { targetViewers: 1 });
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
    await request("/subscriptions/" + id, "PATCH", { desiredState: "paused" });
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
    console.log(
      "PASS: Rust worker connects through authenticated HTTP proxy for API, token and WebSocket, handshakes, scales, disconnects offline, resumes, pauses, cleans sockets, reports HTTP errors and expires jobs against local mock only.",
    );
  } finally {
    await db.query("DELETE FROM users WHERE email=$1", [email]);
    await db.end();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
