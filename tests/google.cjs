// Run with docker compose exec -T backend node < tests/google.cjs
// Only Google is mocked. Use temporary tables and roll back all writes.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { Client } = require("pg");
const { OAuth2Client } = require("google-auth-library");
const { GoogleController } = require("./dist/google");
const { digest } = require("./dist/auth");

async function test() {
  const pool = new Client({connectionString:process.env.DATABASE_URL});
  await pool.connect();
  try {
    await pool.query("BEGIN");
    for (const name of ["users","sessions","google_signins"])
      await pool.query(`CREATE TEMP TABLE ${name} (LIKE public.${name} INCLUDING ALL)`);
    const controller = new GoogleController({pool});
    const origin = "http://localhost:3100";
    Object.assign(process.env,{APP_URL:origin,GOOGLE_CLIENT_ID:"fixture",GOOGLE_CLIENT_SECRET:"test-only"});
    const profile = {sub:"fixture",email:"test@example.com",email_verified:true,name:"Tester"};
    OAuth2Client.prototype.getToken = async ({codeVerifier}) => {
      assert.equal(digest(codeVerifier),profile.nonce);
      return {tokens:{id_token:"fixture"}};
    };
    OAuth2Client.prototype.verifyIdToken = async ({audience}) => {
      assert.equal(audience,"fixture");
      return {getPayload:()=>profile};
    };
    async function begin(link=false, session="", next="/dashboard/billing?plan=demo") {
      const req = {get:()=>origin,headers:{cookie:session}};
      const res = {
        cookie(key,value){this[key]=value},
        clearCookie(){},
        redirect(url){return url}
      };
      const {url} = await controller.start({next,link},req,res);
      const params = new URL(url).searchParams;
      assert.equal(params.get("redirect_uri"),origin+"/api/auth/google/callback");
      assert.equal(params.get("code_challenge_method"),"S256");
      profile.nonce = params.get("nonce");
      const query = {code:"fixture",state:params.get("state")};
      req.headers.cookie = "kz_google="+res.kz_google+"; "+session;
      return {req,res,query,finish:()=>controller.callback(query,req,res)};
    }
    const first = await begin();
    const cookies = first.req.headers.cookie;
    first.req.headers.cookie = "kz_google=wrong";
    assert.equal(await first.finish(),"/login?google=failed");
    first.req.headers.cookie = cookies;
    assert.equal(await first.finish(),"/dashboard/billing?plan=demo");
    assert.ok(first.res.kz_session);
    assert.equal(await first.finish(),"/login?google=failed");
    assert.equal(await (await begin()).finish(),"/dashboard/billing?plan=demo");
    assert.equal((await pool.query("SELECT * FROM users")).rowCount,1);
    assert.equal(await (await begin(false,"","https://other.invalid")).finish(),"/dashboard");
    const cancelled = await begin();
    cancelled.query.error = "access_denied";
    assert.equal(await cancelled.finish(),"/login?google=cancelled");
    await assert.rejects(begin(true),/sign in again/);
    profile.email_verified = false;
    assert.equal(await (await begin()).finish(),"/login?google=failed");
    profile.email_verified = true;
    profile.sub = "different";
    assert.equal(await (await begin()).finish(),"/login?google=existing");
    const id = randomUUID();
    profile.email = "existing@example.com";
    await pool.query("INSERT INTO users(id,email,display_name,password_hash) VALUES($1,$2,'Existing','disabled')",[id,profile.email]);
    await pool.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[digest("local"),id]);
    const changed = await begin(true,"kz_session=local");
    changed.req.headers.cookie = changed.req.headers.cookie.replace("=local","=changed");
    assert.equal(await changed.finish(),"/dashboard/settings?google=failed");
    assert.equal(await (await begin(true,"kz_session=local")).finish(),"/dashboard/settings");
    const login = await begin();
    assert.equal(await login.finish(),"/dashboard/billing?plan=demo");
    assert.equal((await pool.query("SELECT user_id FROM sessions WHERE token_hash=$1",[digest(login.res.kz_session)])).rows[0].user_id,id);
    console.log("Google sign-in passed");
  } finally {
    await pool.query("ROLLBACK");
    await pool.end();
  }
}
test().catch(error=>{console.error(error);process.exitCode=1});
