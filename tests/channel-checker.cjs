// Run after compiling the backend: node --test tests/channel-checker.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { checkChannel, kickChannel, kickClips, workerChannel } = require("../backend/dist/kick");

function upstream(t, handler) {
  return t.mock.method(global, "fetch", async (url, options) => {
    assert.equal(options.redirect, "error");
    const result = handler(new URL(url));
    return result instanceof Response ? result : Response.json(result);
  }).mock;
}
const errorStatus = status => error => error.getStatus() === status;
const forbidden = () => new Response(null, {status: 403});

test("rejects foreign links and invalid slugs before fetching", async t => {
  const calls = upstream(t, forbidden);
  for (const name of ["a", "a".repeat(31), "../x", "aa/b", "abc?slug=x", "https://evil.com/abc"])
    await assert.rejects(checkChannel(name), errorStatus(422));
  assert.equal(calls.callCount(), 0);
});

test("shares lookups and maps profile, clips without playback media, and UTC broadcasts", async t => {
  const calls = upstream(t, url => {
    if (url.pathname.endsWith("/clips")) return {clips: Array.from({length: 21}, (_, i) =>
      ({id: "clip_" + i, duration: 62.5, view_count: "234"}))};
    if (url.pathname.endsWith("/videos")) return [
      {session_title: "Past", start_time: "2025-01-03 02:01:00", duration: 61250,
        viewer_count: "42", video: {views: 11, uuid: "a-b"}},
      {is_live: true, duration: 0, start_time: "2025-01-04 04:00:00"},
    ];
    return {slug: "demo", id: 12, followers_count: "4200", user: {
      twitter: "name/", instagram: "https://evil.com", discord: "discord-name",
    }, chatroom: {slow_mode: false}, livestream: {is_live: true, start_time:"2025-01-04 04:00:00", tags: ["English"]}};
  });
  const [result, second] = await Promise.all([
    checkChannel(" https://kick.com/Demo/?x=1 "), checkChannel("@DEMO"),
  ]);
  assert.deepEqual(result, second);
  assert.equal(calls.callCount(), 3);
  const {info, clips, videos} = result;
  assert.equal(info.followers, 4200);
  assert.equal(info.stream.thumbnail, "https://web.kick.com/api/v1/channels/12/thumbnail.jpeg?height=720");
  assert.deepEqual(info.stream.tags, ["English"]);
  assert.equal(info.settings["Slow mode"], false);
  assert.equal(info.settings.Hosting, null);
  assert.equal(info.discord, "discord-name");
  assert.deepEqual(info.socials, [{network: "twitter", url: "https://x.com/name"}]);
  assert.equal(clips.length, 20);
  assert.equal(clips[0].duration, 62.5);
  assert.equal(clips[0].views, 234);
  assert.equal(clips[0].page, "https://kick.com/demo/clips/clip_0");
  assert.equal(videos[0].live, true);
  assert.equal(videos[0].page, null);
  assert.equal(videos[1].duration, 61.25);
  assert.equal(videos[1].startedAt, "2025-01-03T02:01:00Z");
  assert.equal(videos[1].viewers, 42);
  assert.equal(videos[1].views, 11);
  assert.equal(videos[1].page, "https://kick.com/demo/videos/a-b");
});

test("caches missing channels and treats blocked requests as unavailable", async t => {
  const calls = upstream(t, url => url.pathname.endsWith("/missing")
    ? new Response(null, {status: 404}) : forbidden());
  await assert.rejects(checkChannel("missing"), errorStatus(404));
  await assert.rejects(checkChannel("@missing"), errorStatus(404));
  await assert.rejects(kickChannel("MISSING",true), errorStatus(404));
  assert.equal(calls.callCount(), 1);
  await assert.rejects(checkChannel("blocked"), errorStatus(503));
});

test("separates empty and failed lists and bounds stale profile age", async t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  let failed = false;
  const calls = upstream(t, url => {
    if (url.pathname.endsWith("/clips")) return {clips: []};
    if (url.pathname.endsWith("/videos") || failed) return forbidden();
    return {slug: "offline", livestream: null};
  });
  const result = await checkChannel("offline");
  assert.equal(result.info.stream, null);
  assert.deepEqual(result.clips, []);
  assert.equal(result.videos, null);
  failed = true;
  now += 61000;
  assert.equal((await checkChannel("offline")).info.stale, true);
  await assert.rejects(workerChannel("offline",30), errorStatus(503));
  assert.equal(calls.callCount(), 4);
  now += 300000;
  await assert.rejects(checkChannel("offline"), errorStatus(503));
});

test("shares distinct profile and media lifetimes across all routes, including concurrent jobs", async t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const hits = {profile:0,clips:0,videos:0};
  const calls = upstream(t,url=>{
    if (url.pathname.endsWith("/clips")) {
      hits.clips++;
      return {clips:Array.from({length:20},(_,i)=>({id:"clip_"+i,video_url:"https://clips.kick.com/"+i}))};
    }
    if (url.pathname.endsWith("/videos")) {
      hits.videos++;
      return [{is_live:true,start_time:"2025-01-04 04:00:00"}];
    }
    hits.profile++;
    return {slug:"example",id:12,livestream:hits.profile===1
      ? {id:123,is_live:true,start_time:"2025-01-04 04:00:00",viewer_count:9} : null};
  });
  const [checked,clips,job] = await Promise.all([
    checkChannel("https://www.kick.com/Example/"), kickClips("EXAMPLE"),
    workerChannel("example",30), kickChannel("example"), kickChannel("example",true),
    ...Array.from({length:20},()=>checkChannel("@example")),
  ]);
  assert.equal(calls.callCount(),3);
  assert.equal(checked.clips.length,20);
  assert.equal(clips.length,12);
  assert.equal(job.livestream.viewer_count,9);
  now+=20000;
  await checkChannel("example");
  await workerChannel("example",30);
  assert.equal(calls.callCount(),3);
  now+=11000;
  await Promise.all([workerChannel("example",30),workerChannel("example",30)]);
  assert.deepEqual((await checkChannel("example")).videos,[]);
  assert.deepEqual(hits,{profile:2,videos:1,clips:1});
  now+=61000;
  await kickChannel("example");
  assert.equal(hits.profile,2);
  await kickChannel("example",true);
  assert.equal(hits.profile,3);
  now+=6*3600000;
  await checkChannel("example");
  assert.deepEqual(hits,{profile:4,videos:2,clips:1});
  now+=18*3600000;
  await Promise.all([checkChannel("example"),kickClips("example")]);
  assert.deepEqual(hits,{profile:5,videos:3,clips:2});
});

test("backs off on transient failures and respects Retry-After across routes", async t => {
  let now=Date.now();
  t.mock.method(Date,"now",()=>now);
  const calls = upstream(t, url => url.pathname.includes("/limited")
    ? new Response(null, {status: 429, headers: {"Retry-After": "90"}})
    : new Response(null, {status: 502}));
  await assert.rejects(checkChannel("transient"), errorStatus(503));
  await assert.rejects(kickChannel("transient"), errorStatus(503));
  assert.equal(calls.callCount(), 1);
  now+=31000;
  await assert.rejects(checkChannel("transient"), errorStatus(503));
  await assert.rejects(checkChannel("limited"), errorStatus(503));
  now+=50000;
  await assert.rejects(checkChannel("another"), errorStatus(503));
  await assert.rejects(kickClips("limited"), errorStatus(503));
  assert.equal(calls.callCount(),3);
  now+=41000;
  await assert.rejects(checkChannel("another"), errorStatus(503));
  assert.equal(calls.callCount(),4);
});

test("restores both media lists from storage across API restarts", async t => {
  const rows = new Map();
  const pool = {
    async query(sql,args) {
      if(sql.startsWith("DELETE")) return;
      const [path,json,fetched_at,expires_at] = args;
      if(sql.startsWith("SELECT")) return {rows:rows.has(path)?[rows.get(path)]:[]};
      assert.match(sql,/INSERT INTO kick_media_cache/);
      rows.set(path,{payload:JSON.parse(json),fetched_at,expires_at});
    }
  };
  const calls = upstream(t,url=>{
    if(url.pathname.endsWith("/clips")) return {clips:[{id:"one"}]};
    if(url.pathname.endsWith("/videos")) return [{session_title:"Video"}];
    return {slug:"restart",livestream:null};
  });
  for (let i=0;i<2;i++) {
    delete require.cache[require.resolve("../backend/dist/kick")];
    const api = require("../backend/dist/kick");
    const stop = api.setKickStorage(pool);
    try {
      const result = await api.checkChannel("restart");
      assert.equal(result.clips[0].id,"one");
      assert.equal(result.videos[0].title,"Video");
    } finally { stop(); }
  }
  assert.equal(calls.callCount(),4);
  assert.equal(rows.size,2);
  for (const [path,row] of rows)
    assert.equal(row.expires_at-row.fetched_at,(path.endsWith("videos")?6:24)*3600000);
});
