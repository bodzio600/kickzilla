const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { Pool } = require("pg");
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const base = process.env.TEST_BASE_URL || "http://frontend/api";
const emails = [];
async function request(
  path,
  method = "GET",
  body,
  cookie,
  origin = "http://localhost:3100",
) {
  const r = await fetch(base + path, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(method !== "GET" ? { Origin: origin } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return {
    status: r.status,
    body: await r.json(),
    cookie: r.headers.get("set-cookie")?.split(";")[0],
  };
}
async function account() {
  const email = `api-smoke-${randomUUID()}@example.test`;
  emails.push(email);
  const r = await request("/auth/register", "POST", {
    email,
    password: "Fresh-test-password-2026!",
    displayName: "Smoke Tester",
  });
  assert.equal(r.status, 201);
  assert.match(r.cookie, /kz_session=/);
  return { email, cookie: r.cookie, id: r.body.id };
}
(async () => {
  try {
    assert.equal((await request("/health")).status, 200);
    const catalog = await request("/plans");
    assert.equal(catalog.body.plans.length, 3);
    assert.equal(catalog.body.availability.chatbot, false);
    assert.equal(catalog.body.availability.followbot, false);
    assert.equal((await request("/dashboard")).status, 401);
    const a = await account(),
      b = await account();
    assert.equal(
      (
        await request("/auth/register", "POST", {
          email: a.email,
          password: "Fresh-test-password-2026!",
          displayName: "Duplicate",
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await request("/auth/login", "POST", {
          email: a.email,
          password: "wrong",
        })
      ).status,
      401,
    );
    assert.equal(
      (await request("/auth/me", "GET", undefined, a.cookie)).body.id,
      a.id,
    );
    const trials = await Promise.all([
      request(
        "/subscriptions/trial",
        "POST",
        { channel: "test_channel" },
        a.cookie,
      ),
      request(
        "/subscriptions/trial",
        "POST",
        { channel: "test_channel" },
        a.cookie,
      ),
    ]);
    assert.deepEqual(trials.map((r) => r.status).sort(), [201, 400]);
    const sub = trials.find((r) => r.status === 201).body;
    assert.equal(sub.viewer_limit, 20);
    assert.equal(sub.desired_state, "paused");
    assert.equal(
      (
        await request(
          "/subscriptions/" + sub.id,
          "PATCH",
          { targetViewers: 21 },
          a.cookie,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await request(
          "/subscriptions/" + sub.id,
          "PATCH",
          { targetViewers: 10 },
          b.cookie,
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await request(
          "/subscriptions/not-a-uuid",
          "PATCH",
          { targetViewers: 10 },
          a.cookie,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await request(
          "/subscriptions/" + sub.id,
          "PATCH",
          { targetViewers: 10, channel: "https://invalid" },
          a.cookie,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await request(
          "/subscriptions/" + sub.id,
          "PATCH",
          { targetViewers: 10, rampSeconds: 60 },
          a.cookie,
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await request(
          "/subscriptions/" + sub.id,
          "PATCH",
          { targetViewers: 10 },
          a.cookie,
          "https://evil.example",
        )
      ).status,
      403,
    );
    assert.equal(
      (await request("/billing/checkout", "POST", { planId: "mega" }, a.cookie))
        .status,
      catalog.body.availability.payments ? 400 : 503,
    );
    assert.equal(
      (
        await request(
          "/tickets",
          "POST",
          {
            subject: "Test support request",
            message: "A useful local support request for the smoke test.",
          },
          a.cookie,
        )
      ).status,
      201,
    );
    assert.equal(
      (await request("/tickets", "GET", undefined, b.cookie)).body.length,
      0,
    );
    const ticket = (await request("/tickets", "GET", undefined, a.cookie)).body;
    assert.equal(ticket.length, 1);
    const threadPath = "/tickets/" + ticket[0].id;
    assert.equal((await request(threadPath, "GET", undefined, b.cookie)).status, 404);
    assert.equal((await request(threadPath + "/messages", "POST", { message: "Not mine" }, b.cookie)).status, 404);
    assert.equal((await request("/admin" + threadPath, "GET", undefined, a.cookie)).status, 403);
    assert.equal((await request(threadPath + "/messages", "POST", { message: "More detail" }, a.cookie)).status, 201);
    assert.equal((await request(threadPath, "GET", undefined, a.cookie)).body.messages.length, 2);
    assert.equal(
      (
        await request(
          "/account",
          "PATCH",
          { displayName: "Updated Tester" },
          a.cookie,
        )
      ).body.display_name,
      "Updated Tester",
    );
    const changed = await request(
      "/account/password",
      "POST",
      {
        currentPassword: "Fresh-test-password-2026!",
        newPassword: "A-new-fresh-password-2026!",
      },
      a.cookie,
    );
    assert.equal(changed.status, 201);
    assert.equal(
      (await request("/auth/me", "GET", undefined, a.cookie)).status,
      401,
    );
    assert.equal(
      (await request("/auth/me", "GET", undefined, changed.cookie)).status,
      200,
    );
    await db.query(
      "UPDATE subscriptions SET expires_at=now()-interval '1 second' WHERE id=$1",
      [sub.id],
    );
    assert.equal(
      (
        await request(
          "/subscriptions/" + sub.id,
          "PATCH",
          { desiredState: "running" },
          changed.cookie,
        )
      ).status,
      400,
    );
    const d = (await request("/dashboard", "GET", undefined, changed.cookie))
      .body;
    assert.equal(d.subscriptions[0].status, "expired");
    assert.equal(
      (await request("/auth/logout", "POST", {}, changed.cookie)).status,
      200,
    );
    assert.equal(
      (await request("/auth/me", "GET", undefined, changed.cookie)).status,
      401,
    );
    // One visitor running out of attempts must not lock out the others.
    const net = "10." + [1, 2].map(() => Math.floor(Math.random() * 250)).join(".");
    const from = (host, path, body, cookie = "") => fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": `${net}.${host}`, Cookie: cookie },
      body: body && JSON.stringify(body),
    });
    const attempts = [];
    for (let i = 0; i < 32; i++)
      attempts.push((await from(1, "/auth/verify", { token: "x" }, "kz_session=" + i)).status);
    assert.equal(attempts[29], 400);
    assert.equal(attempts[31], 429);
    assert.equal((await from(2, "/auth/verify", { token: "x" })).status, 400);
    const flood = async (cookie) =>
      (await Promise.all(Array.from({ length: 200 }, () => from(3, "/auth/me", null, cookie)))).map((r) => r.status);
    assert.ok((await flood("kz_session=one")).includes(429));
    assert.equal((await from(3, "/auth/me", null, "kz_session=two")).status, 401, "sessions have separate allowances");
    console.log(
      "PASS: API authentication, ownership, trial race, limits, expiry, CSRF, billing, tickets and session revocation.",
    );
  } finally {
    await db.query("DELETE FROM users WHERE email=ANY($1::text[])", [emails]);
    await db.end();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
