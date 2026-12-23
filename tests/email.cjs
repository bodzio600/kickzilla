// Production sign-up and password reset against a local mail catcher (tests/compose.yml).
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const base = "http://backend-mail:8100/api/auth/";
const password = "Email-test-password-2026!";
async function post(path, body) {
  const r = await fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json(), cookie: r.headers.get("set-cookie")?.split(";")[0] };
}
async function mails(to, count) {
  for (let i = 0; i < 40; i++) {
    const r = await fetch("http://mail:8025/api/v1/search?query=" + encodeURIComponent(`to:"${to}"`));
    const { messages } = await r.json();
    if (messages.length >= count) {
      assert.equal(messages.length, count);
      return Promise.all(messages.map(async (m) =>
        (await (await fetch("http://mail:8025/api/v1/message/" + m.ID)).json()).Text));
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error(`Expected ${count} emails to ${to}`);
}
const link = (text, path) => text.match(new RegExp(`https://kickzilla\\.test${path}#([a-f0-9]{64})`))[1];
(async () => {
  const email = `mail-${randomUUID()}@example.test`;
  const account = { email, password, displayName: "Mail Test" };
  const created = await post("register", account);
  assert.deepEqual([created.status, created.body, created.cookie], [201, { confirmEmail: true }, undefined]);
  const [first] = await mails(email, 1);
  assert.equal((await post("login", { email, password: "wrong" })).status, 401);
  assert.equal((await post("login", { email, password })).status, 403); // sends a fresh link
  await mails(email, 2);
  const token = link(first, "/verify");
  assert.equal((await post("reset", { token, password })).status, 400, "sign-up link cannot reset a password");
  assert.equal((await post("verify", { token: "0".repeat(64) })).status, 400);
  const both = await Promise.all([post("verify", { token }), post("verify", { token })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 400], "link works once");
  const { cookie } = both.find((r) => r.status === 200);
  const me = () => fetch(base + "me", { headers: { Cookie: cookie } }).then((r) => r.status);
  assert.equal(await me(), 200);
  assert.equal((await post("login", { email, password })).status, 200);

  // Registering a taken address looks the same and does not touch the account.
  const again = await post("register", { ...account, password: "Attacker-password-2026!" });
  assert.deepEqual([again.status, again.body], [201, { confirmEmail: true }]);
  assert.equal((await post("login", { email, password: "Attacker-password-2026!" })).status, 401);
  const reset = link((await mails(email, 3)).find((t) => t.includes("/reset-password")), "/reset-password");
  assert.equal((await post("reset", { token: reset, password: "short" })).status, 400);
  const changed = "Changed-password-2026!";
  assert.equal((await post("reset", { token: reset, password: changed })).status, 200);
  assert.equal(await me(), 401, "reset signs out old sessions");
  assert.equal((await post("reset", { token: reset, password })).status, 400);
  assert.equal((await post("login", { email, password })).status, 401);
  assert.equal((await post("login", { email, password: changed })).status, 200);

  // Unknown addresses get the same answer and no email; known ones at most 5 an hour.
  const unknown = `none-${email}`;
  assert.deepEqual((await post("forgot", { email: unknown })).body, { ok: true });
  for (let i = 0; i < 7; i++) assert.equal((await post("forgot", { email })).status, 200);
  await new Promise((r) => setTimeout(r, 500));
  await mails(email, 3 + 5);
  await mails(unknown, 0);

  console.log("PASS: email confirmation, single-use links, password reset, no account disclosure, five emails an hour.");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
