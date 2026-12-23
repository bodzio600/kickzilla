mod curl;
mod proxy;
use anyhow::{bail, Context, Result};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    env,
    sync::{
        atomic::{AtomicI32, Ordering},
        Arc,
    },
    time::Duration,
};
use tokio::{
    sync::{watch, Mutex},
    task::{JoinHandle},
    time::{interval, sleep, sleep_until, timeout, Instant},
};
use tokio_postgres::{Client as Db, NoTls};
use tokio_tungstenite::tungstenite::{Error as WebSocketError, Message};
use uuid::Uuid;
use proxy::AttemptError;

#[derive(Clone, Copy, PartialEq)]
struct WorkerSettings {
    proxy_attempts: usize,
    provider_timeout: Duration,
    channel_check_interval: Duration,
}

impl WorkerSettings {
    async fn load(db: &Db) -> Result<Self> {
        let row = db
            .query_one(
                "SELECT proxy_attempts, provider_timeout_seconds, channel_check_seconds
                 FROM app_settings WHERE id='worker'",
                &[],
            )
            .await
            .context("Could not read worker settings.")?;
        Ok(Self {
            proxy_attempts: row.get::<_, i32>(0) as usize,
            provider_timeout: Duration::from_secs(row.get::<_, i32>(1) as u64),
            channel_check_interval: Duration::from_secs(row.get::<_, i32>(2) as u64),
        })
    }
}

/// xorshift64 PRNG so the fluctuation never needs a `rand` dependency.
fn next_rand(state: &mut u64) -> u64 {
    let mut x = *state;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    *state = x;
    x
}

/// Ramp shape from 0 to 1 as a function of progress `k`, using a cubic Hermite
/// so the slope at each end is independently controllable. `start` and `end`
/// are 0..1: 0 is a gentle (flat) tangent, 1 the steepest. Both 0 gives the
/// smoothstep the landing page draws; both 0.5 gives a straight line. The
/// result is always 0 at k=0, 1 at k=1.
fn ramp_curve(start: f64, end: f64, k: f64) -> f64 {
    let k = k.clamp(0.0, 1.0);
    let m0 = start.clamp(0.0, 1.0) * 2.0;
    let m1 = end.clamp(0.0, 1.0) * 2.0;
    let k2 = k * k;
    let k3 = k2 * k;
    let h10 = k3 - 2.0 * k2 + k;
    let h01 = -2.0 * k3 + 3.0 * k2;
    let h11 = k3 - k2;
    (h10 * m0 + h01 + h11 * m1).clamp(0.0, 1.0)
}

/// Connections to hold: the ramp level plus fluctuation measured against the
/// target, so the crowd already wobbles at the very start of a ramp.
fn desired_connections(level: f64, drift: f64, target: usize) -> usize {
    (level + drift * target as f64).round().max(0.0) as usize
}

/// Level for one ramp segment: interpolate from `from` to `to` along the arrival
/// curve. Re-anchoring on every target change makes the crowd grow (or shrink)
/// from where it is now instead of jumping straight to the new target.
fn ramp_level(from: f64, to: f64, start: f64, end: f64, k: f64) -> f64 {
    from + (to - from) * ramp_curve(start, end, k)
}

/// One random-walk step of the fluctuation, expressed as a fraction of the
/// target (see `desired_connections`). The value never leaves
/// `[-amplitude, amplitude]`; amplitude 0 disables it. ponytail: xorshift PRNG
/// keeps this dependency-free; steps land roughly every eight seconds.
fn fluctuate(rng: &mut u64, drift: f64, amplitude: f64) -> f64 {
    if amplitude <= 0.0 {
        return 0.0;
    }
    if next_rand(rng) % 8 == 0 {
        let step = amplitude / 2.0;
        let dir = if next_rand(rng) & 1 == 0 { 1.0 } else { -1.0 };
        (drift + dir * step).clamp(-amplitude, amplitude)
    } else {
        drift
    }
}

#[derive(Clone, Debug, PartialEq)]
struct Config {
    id: Uuid,
    channel: String,
    target: i32,
    delay: i32,
    ramp: i32,
    fluctuation: i32,
    ramp_start: i32,
    ramp_end: i32,
}
struct Runtime {
    count: AtomicI32,
    observed: AtomicI32,
    status: Mutex<String>,
    error: Mutex<Option<String>>,
    live: Mutex<Option<bool>>,
}
impl Runtime {
    fn new() -> Self {
        Self {
            count: AtomicI32::new(0),
            observed: AtomicI32::new(-1),
            status: Mutex::new("starting".into()),
            error: Mutex::new(None),
            live: Mutex::new(None),
        }
    }
}
struct Job {
    config: Config,
    config_tx: watch::Sender<Config>,
    task: JoinHandle<()>,
    runtime: Arc<Runtime>,
}
struct Connected(Arc<Runtime>);
impl Drop for Connected {
    fn drop(&mut self) {
        self.0.count.fetch_sub(1, Ordering::Relaxed);
    }
}

async fn event(db: &Db, id: Uuid, level: &str, message: &str) {
    if let Err(e) = db
        .execute(
            "INSERT INTO events(subscription_id,level,message) VALUES($1,$2,$3)",
            &[&id, &level, &message],
        )
        .await
    {
        tracing::warn!("event write: {e}");
    }
}
fn http_base() -> String {
    env::var("KICK_HTTP_BASE").unwrap_or("https://kick.com".into())
}
fn ws_base() -> String {
    env::var("KICK_WS_BASE").unwrap_or("wss://websockets.kick.com".into())
}
/// Kick 403s the viewer-token endpoint without this header. The original bot
/// hardcodes the public web client token; same default here, KICK_CLIENT_TOKEN
/// overrides it.
const CLIENT_TOKEN: &str =
    "e1393935a959b4020a4491574f6490129f678acdaa92760471263db43487f823";
fn client_token() -> String {
    env::var("KICK_CLIENT_TOKEN")
        .ok()
        .filter(|token| !token.is_empty())
        .unwrap_or_else(|| CLIENT_TOKEN.into())
}
async fn channel_info(
    channel: &str,
    settings: WorkerSettings,
) -> Result<(i64, Option<i64>, Option<i32>)> {
    // Use the dashboard's single-flight cache for Kick. Custom providers
    // (including the test server) stay isolated and never receive the key.
    let base = http_base();
    let key = env::var("CHANNEL_CACHE_KEY").ok()
        .filter(|key| !key.is_empty() && base.trim_end_matches('/') == "https://kick.com");
    let http = curl::client(None, settings.provider_timeout)
        .context("Could not initialize HTTP client.")?;
    let request = match key {
        Some(key) => http.get(format!(
            "http://backend:8100/api/internal/channel/{}?interval={}",
            channel, settings.channel_check_interval.as_secs()
        )).header("x-channel-cache-key", key),
        None => http.get(format!("{}/api/v2/channels/{}", base, channel)),
    };
    let response = match curl::send(request, false).await {
        Ok(response) => response,
        Err(AttemptError::Retry(error) | AttemptError::Stop(error)) => return Err(error),
    };
    let code = response.status();
    if code.as_u16() == 404 {
        bail!("Channel not found (HTTP 404).");
    }
    if !code.is_success() {
        bail!("Channel lookup returned HTTP {code}.");
    }
    let v: Value = response.json().await?;
    let id = v["id"].as_i64().context("Channel response has no ID.")?;
    Ok((
        id,
        v["livestream"]["id"].as_i64(),
        v["livestream"]["viewer_count"].as_i64().map(|n| n as i32),
    ))
}
async fn connection(
    channel_id: i64,
    stream_id: i64,
    db: &Db,
    runtime: Arc<Runtime>,
    settings: WorkerSettings,
) -> Result<()> {
    let ws_base = ws_base();
    let token_url = format!(
        "{}/viewer/v1/token",
        ws_base
            .replacen("wss://", "https://", 1)
            .replacen("ws://", "http://", 1)
    );
    let socket_url = url::Url::parse(&format!("{ws_base}/viewer/v1/connect"))
        .context("Invalid provider WebSocket URL.")?;
    let mut socket = proxy::with_rotation(db, settings.proxy_attempts, |selected_proxy| {
        let token_url = &token_url;
        let mut socket_url = socket_url.clone();
        async move {
            let http = curl::client(selected_proxy.as_ref(), settings.provider_timeout)
                .map_err(AttemptError::Retry)?;
            let proxied = selected_proxy.is_some();
            // Warm-up hit on kick.com before asking for a token: the session
            // then carries the cookies and referer chain a real viewer has,
            // instead of a hand-set Origin/Referer pair (mirrors token.py).
            let _ = curl::send(http.get(http_base()), proxied).await;
            let request = http
                .get(token_url.as_str())
                .header("X-CLIENT-TOKEN", client_token());
            let response = curl::send(request, proxied).await?;
            let code = response.status();
            if !code.is_success() {
                // Banned exit IP for the token proxy — rotate to the next
                // route (matches token.py looping on non-200) instead of
                // stopping on the first one.
                return Err(AttemptError::Retry(anyhow::anyhow!(
                    "Viewer token returned HTTP {code}."
                )));
            }
            let value: Value = response.json().await.context("Invalid viewer token response.")
                .map_err(AttemptError::Stop)?;
            let token = value["data"]["token"].as_str().context("Missing viewer token.")
                .map_err(AttemptError::Stop)?;
            socket_url.query_pairs_mut().append_pair("token", token);
            timeout(
                settings.provider_timeout,
                proxy::websocket(&socket_url, selected_proxy.as_ref()),
            )
            .await
            .context("WebSocket connection timed out.")
            .map_err(AttemptError::Retry)?
            .map_err(|error| {
                if let Some(WebSocketError::Http(response)) = error.downcast_ref::<WebSocketError>() {
                    AttemptError::Stop(anyhow::anyhow!(
                        "Provider WebSocket returned HTTP {}.",
                        response.status()
                    ))
                } else {
                    AttemptError::Retry(error)
                }
            })
        }
    })
    .await?;
    socket
        .send(Message::Text(
            json!({"type":"channel_handshake","data":{"message":{"channelId":channel_id}}})
                .to_string()
                .into(),
        ))
        .await?;
    runtime.count.fetch_add(1, Ordering::Relaxed);
    let _connected = Connected(runtime.clone());
    let mut hs = interval(Duration::from_secs(15));
    let mut ping = interval(Duration::from_secs(30));
    let mut tracking = interval(Duration::from_secs(120));
    let idle = sleep(Duration::from_secs(90));
    tokio::pin!(idle);
    loop {
        tokio::select! {
         _=hs.tick()=>{socket.send(Message::Text(json!({"type":"channel_handshake","data":{"message":{"channelId":channel_id}}}).to_string().into())).await?;},
         _=ping.tick()=>{socket.send(Message::Text(json!({"type":"ping"}).to_string().into())).await?;socket.send(Message::Ping(Vec::new().into())).await?;},
         _=tracking.tick()=>{socket.send(Message::Text(json!({"type":"user_event","data":{"message":{"name":"tracking.user.watch.livestream","channel_id":channel_id,"livestream_id":stream_id}}}).to_string().into())).await?;},
         message=socket.next()=>match message {Some(Ok(Message::Close(_)))|None=>bail!("Viewer socket closed."),Some(Err(e))=>return Err(e.into()),Some(Ok(Message::Ping(data)))=>{socket.send(Message::Pong(data)).await?;idle.as_mut().reset(tokio::time::Instant::now()+Duration::from_secs(90));},Some(Ok(_))=>idle.as_mut().reset(tokio::time::Instant::now()+Duration::from_secs(90))},
         _=&mut idle=>bail!("Viewer socket heartbeat timed out."),
        }
    }
}
/// Connection tasks for one job. Aborting the owning job drops this collection,
/// which aborts every socket task — without this, dropping a bare `JoinHandle`
/// detaches it and a paused or removed job leaves its viewers connected.
struct Connections(Vec<JoinHandle<()>>);
impl Connections {
    fn new() -> Self {
        Self(Vec::new())
    }
    fn push(&mut self, handle: JoinHandle<()>) {
        self.0.push(handle);
    }
    fn pop(&mut self) -> Option<JoinHandle<()>> {
        self.0.pop()
    }
    fn len(&self) -> usize {
        self.0.len()
    }
    fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
    fn abort_all(&mut self) {
        for handle in self.0.drain(..) {
            handle.abort();
        }
    }
}
impl Drop for Connections {
    fn drop(&mut self) {
        self.abort_all();
    }
}

/// One connection worker: connect and, whenever the socket drops, back off and
/// retry. It runs until aborted (target lowered, stream ended, job stopped).
fn spawn_connection(
    tasks: &mut Connections,
    channel_id: i64,
    stream_id: i64,
    db: Arc<Db>,
    runtime: Arc<Runtime>,
    settings: watch::Receiver<WorkerSettings>,
) {
    tasks.push(tokio::spawn(async move {
        let mut retry = 3u64;
        loop {
            let request_settings = *settings.borrow();
            let started = Instant::now();
            if let Err(e) = connection(channel_id, stream_id, &db, runtime.clone(), request_settings).await
            {
                *runtime.error.lock().await = Some(e.to_string());
            }
            // A socket that held for a minute was healthy: reconnect fast again.
            if started.elapsed() > Duration::from_secs(60) {
                retry = 3;
            }
            sleep(Duration::from_secs(retry)).await;
            retry = (retry * 2).min(20);
        }
    }));
}

async fn run_job(
    identity: Config,
    runtime: Arc<Runtime>,
    db: Arc<Db>,
    mut settings: watch::Receiver<WorkerSettings>,
    mut config_rx: watch::Receiver<Config>,
) {
    // Connections live in a plain Vec of handles, so growing the target adds
    // tasks and shrinking it aborts the tail — existing sockets are never torn
    // down by a settings change (only a channel/stream change resets them).
    let mut tasks = Connections::new();
    let mut current: Option<(i64, i64)> = None; // (channel_id, stream_id) while live
    let mut last_stream = None;
    let mut last_error = String::new();
    let mut next_check = Instant::now();
    let mut start_at: Option<Instant> = None;
    let mut ramp_begin = Instant::now(); // when the current ramp segment opened
    let mut ramp_from = 0.0f64; // level when the current segment began
    let mut ramp_target = 0usize; // target for the current segment
    let mut level = 0.0f64; // last computed connection level
    let mut drift = 0.0f64; // fluctuation as a fraction of the target
    let mut offline_checks = 0u32; // consecutive "not live" answers
    let mut rng = (0x2545F4914F6CDD1Du64 ^ identity.id.as_u128() as u64) | 1;
    let mut ticker = interval(Duration::from_secs(1));
    loop {
        tokio::select! {
            _ = ticker.tick() => {}
            _ = sleep_until(next_check) => {
                next_check = Instant::now() + settings.borrow().channel_check_interval;
                let request_settings = *settings.borrow();
                match channel_info(&identity.channel, request_settings).await {
                    Ok((channel_id, stream_id, observed)) => {
                        runtime.observed.store(
                            observed.unwrap_or(-1),
                            Ordering::Relaxed,
                        );
                        *runtime.live.lock().await = Some(stream_id.is_some());
                        if stream_id.is_some() {
                            offline_checks = 0;
                        } else {
                            offline_checks += 1;
                        }
                        if let Some(stream_id) = stream_id {
                            if last_stream != Some(stream_id) {
                                tasks.abort_all();
                                drift = 0.0;
                                level = 0.0;
                                ramp_from = 0.0;
                                ramp_target = config_rx.borrow().target.max(0) as usize;
                                last_stream = Some(stream_id);
                                current = Some((channel_id, stream_id));
                                let delay = config_rx.borrow().delay.max(0) as u64;
                                ramp_begin = Instant::now() + Duration::from_secs(delay);
                                start_at = (delay > 0).then_some(ramp_begin);
                                *runtime.status.lock().await = "ramping".into();
                                event(
                                    &db,
                                    identity.id,
                                    "info",
                                    "Stream is live. Starting viewer connections.",
                                )
                                .await;
                            }
                        } else if offline_checks >= 2 || current.is_none() {
                            // One "offline" answer can be a provider glitch; only a
                            // second one in a row ends the stream's connections.
                            tasks.abort_all();
                            current = None;
                            last_stream = None;
                            start_at = None;
                            drift = 0.0;
                            level = 0.0;
                            ramp_from = 0.0;
                            ramp_target = 0;
                            *runtime.status.lock().await = "waiting_for_live".into();
                            *runtime.error.lock().await = None;
                        }
                    }
                    Err(e) => {
                        // A failed lookup says nothing about the stream: keep the
                        // running connections and the ramp, and just retry.
                        runtime.observed.store(-1, Ordering::Relaxed);
                        if current.is_none() {
                            *runtime.live.lock().await = None;
                            *runtime.status.lock().await = "lookup_error".into();
                        }
                        *runtime.error.lock().await = Some(e.to_string());
                    }
                }
            }
            changed = settings.changed() => {
                if changed.is_err() { return; }
                // Honor a shortened channel-check interval at once instead of
                // waiting out the previously scheduled (longer) gap.
                next_check = Instant::now() + settings.borrow().channel_check_interval;
            },
            changed = config_rx.changed() => if changed.is_err() { return; },
        }
        if let Some((channel_id, stream_id)) = current {
            let requested = config_rx.borrow_and_update().clone();
            let target = requested.target.max(0) as usize;
            let ramp = requested.ramp.max(0) as f64;
            if let Some(at) = start_at {
                if Instant::now() >= at {
                    start_at = None;
                }
            }
            if start_at.is_none() {
                // Ramp: connections move from `ramp_from` toward `ramp_target`
                // over `ramp` seconds along the arrival curve, so viewers
                // trickle in slowly at first and again near the end. A target
                // change re-anchors the segment at the current level, so growth
                // stays gradual instead of jumping to the new target at once.
                // The whole time the level wanders by the subscription's
                // fluctuation percent so the chart never sits flat.
                if target != ramp_target {
                    ramp_from = level;
                    ramp_target = target;
                    ramp_begin = Instant::now();
                }
                let elapsed = Instant::now().saturating_duration_since(ramp_begin).as_secs_f64();
                let k = if ramp <= 0.0 {
                    1.0
                } else {
                    (elapsed / ramp).min(1.0)
                };
                level = ramp_level(
                    ramp_from,
                    ramp_target as f64,
                    requested.ramp_start as f64 / 100.0,
                    requested.ramp_end as f64 / 100.0,
                    k,
                );
                drift = fluctuate(&mut rng, drift, requested.fluctuation as f64 / 100.0);
                let desired = desired_connections(level, drift, ramp_target);
                while tasks.len() < desired {
                    spawn_connection(
                        &mut tasks,
                        channel_id,
                        stream_id,
                        db.clone(),
                        runtime.clone(),
                        settings.clone(),
                    );
                }
                while tasks.len() > desired {
                    if let Some(handle) = tasks.pop() {
                        handle.abort();
                    }
                }
            }
            let count = runtime.count.load(Ordering::Relaxed);
            let reached = ramp <= 0.0
                || Instant::now().saturating_duration_since(ramp_begin).as_secs_f64() >= ramp;
            *runtime.status.lock().await = if reached {
                "running"
            } else if count > 0 || !tasks.is_empty() {
                "ramping"
            } else if runtime.error.lock().await.is_some() {
                "connection_error"
            } else {
                "ramping"
            }
            .into();
            if reached {
                *runtime.error.lock().await = None;
            }
        }
        let error = runtime.error.lock().await.clone().unwrap_or_default();
        if !error.is_empty() && error != last_error {
            event(&db, identity.id, "error", &error).await;
            last_error = error;
        }
    }
}
/// Hourly cleanup. Every table that grows on its own has an age and a row limit.
/// Orders that were ever paid or reached a Stripe payment are never deleted.
const RETENTION: &str = "
DELETE FROM events e USING (
  SELECT id, row_number() OVER (PARTITION BY subscription_id ORDER BY id DESC) AS n FROM events
) r WHERE r.id=e.id AND (r.n>1000 OR e.created_at<now()-interval '30 days');
DELETE FROM sessions WHERE expires_at<now();
DELETE FROM email_tokens WHERE expires_at<now()-interval '1 hour';
DELETE FROM orders o USING (
  SELECT id, row_number() OVER (PARTITION BY user_id ORDER BY created_at DESC) AS n FROM orders
  WHERE status IN ('cancelled','failed') AND paid_at IS NULL AND payment_intent IS NULL
    AND stripe_subscription IS NULL AND stripe_invoice IS NULL AND subscription_id IS NULL
) r WHERE r.id=o.id AND (r.n>50 OR o.created_at<now()-interval '90 days');
";
async fn connect_db() -> Result<Arc<Db>> {
    let (db, connection) = tokio_postgres::connect(
        &env::var("DATABASE_URL").context("DATABASE_URL is required")?,
        NoTls,
    )
    .await?;
    tokio::spawn(async move {
        if let Err(e) = connection.await {
            tracing::error!("database connection: {e}");
        }
    });
    Ok(Arc::new(db))
}
#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .init();
    let db = connect_db().await?;
    if env::args().any(|a| a == "--healthcheck") {
        let r=db.query_one("SELECT EXISTS(SELECT 1 FROM worker_runtime WHERE id='main' AND last_seen>now()-interval '15 seconds')",&[]).await?;
        if !r.get::<_, bool>(0) {
            bail!("Worker heartbeat is stale");
        }
        return Ok(());
    }
    let cap: i32 = env::var("MAX_TOTAL_VIEWERS")
        .unwrap_or("600".into())
        .parse()?;
    let (settings_tx, settings_rx) = watch::channel(WorkerSettings::load(&db).await?);
    let mut jobs: HashMap<Uuid, Job> = HashMap::new();
    let mut tick = interval(Duration::from_secs(3));
    let mut iteration = 0u64;
    tracing::info!("KickZILLA worker started; no jobs run without a dashboard request.");
    let mut terminate = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;
    loop {
        tokio::select! {
         _=tokio::signal::ctrl_c()=>break,
         _=terminate.recv()=>break,
         _=tick.tick()=>{
          if db.is_closed(){bail!("Database disconnected; exiting for a clean container restart.");}
          let settings = WorkerSettings::load(&db).await?;
          settings_tx.send_if_modified(|current| {
              if *current == settings {
                  return false;
              }
              *current = settings;
              true
          });
          db.execute("INSERT INTO worker_runtime(id,last_seen,version) VALUES('main',now(),'1.0.0') ON CONFLICT(id) DO UPDATE SET last_seen=now(),version=EXCLUDED.version",&[]).await?;
          db.execute("UPDATE subscriptions SET status='expired',active_viewers=0 WHERE expires_at<=now() AND status<>'expired'",&[]).await?;
          let rows=db.query("SELECT id,channel,target_viewers,start_delay_seconds,ramp_seconds,fluctuation_percent,ramp_start_percent,ramp_end_percent FROM subscriptions WHERE desired_state='running' AND expires_at>now() ORDER BY created_at",&[]).await?;
          let configs:Vec<Config>=rows.into_iter().map(|r|Config{id:r.get(0),channel:r.get(1),target:r.get(2),delay:r.get(3),ramp:r.get(4),fluctuation:r.get(5),ramp_start:r.get(6),ramp_end:r.get(7)}).collect();
          // Restart only when the channel changed or the task died — a target
          // or ramp change is pushed into the running job so its existing
          // connections survive (see run_job's ramp reconciliation).
          let remove:Vec<Uuid>=jobs.iter().filter(|(id,j)|j.task.is_finished()||!configs.iter().any(|c|&c.id==*id&&c.channel==j.config.channel)).map(|(id,_)|*id).collect();
          for id in remove {if let Some(job)=jobs.remove(&id){job.task.abort();let _=job.task.await;db.execute("UPDATE subscriptions SET active_viewers=0,status=CASE WHEN expires_at<=now() THEN 'expired' ELSE 'paused' END,runtime_at=now() WHERE id=$1",&[&id]).await?;event(&db,id,"info","Viewer connections stopped.").await;}}
          for config in &configs {if let Some(job)=jobs.get_mut(&config.id){if &job.config!=config{job.config=config.clone();let _=job.config_tx.send(config.clone());}}}
          let mut used:i32=jobs.values().map(|j|j.config.target).sum();
          for config in configs {if jobs.contains_key(&config.id){continue;} if used+config.target>cap {db.execute("UPDATE subscriptions SET status='capacity_limit',active_viewers=0,runtime_at=now(),last_error='Worker capacity reached. Try again later.' WHERE id=$1",&[&config.id]).await?;continue;}
           used+=config.target;let runtime=Arc::new(Runtime::new());let (config_tx,config_rx)=watch::channel(config.clone());let task=tokio::spawn(run_job(config.clone(),runtime.clone(),db.clone(),settings_rx.clone(),config_rx));jobs.insert(config.id,Job{config,config_tx,task,runtime});
          }
          for (id,job) in &jobs {let count=job.runtime.count.load(Ordering::Relaxed);let observed=job.runtime.observed.load(Ordering::Relaxed);let observed=if observed<0{None}else{Some(observed)};let mut status=job.runtime.status.lock().await.clone();let error=job.runtime.error.lock().await.clone();if count==0&&error.is_some()&&status=="ramping"{status="connection_error".into();}else if count>=job.config.target {status="running".into();}let live=*job.runtime.live.lock().await;
           db.execute("UPDATE subscriptions SET active_viewers=$1,observed_viewers=$2,status=$3,last_error=$4,stream_live=$5,runtime_at=now() WHERE id=$6",&[&count,&observed,&status,&error,&live,&id]).await?;
           if iteration%5==0{db.execute("INSERT INTO viewer_samples(subscription_id,active_viewers,observed_viewers,channel) VALUES($1,$2,$3,$4)",&[&id,&count,&observed,&job.config.channel]).await?;}
          }
          // Drain old samples in bounded transactions, including when no jobs run.
          db.execute("DELETE FROM viewer_samples WHERE id IN (
              SELECT id FROM viewer_samples WHERE created_at < now() - interval '72 hours'
              ORDER BY created_at LIMIT 5000 FOR UPDATE SKIP LOCKED
          )", &[]).await?;
          if iteration%1200==0 {db.batch_execute(RETENTION).await?;}
          iteration+=1;
         }
        }
    }
    for (id, job) in jobs {
        job.task.abort();
        let _ = job.task.await;
        db.execute("UPDATE subscriptions SET active_viewers=0,status='worker_offline',runtime_at=now() WHERE id=$1",&[&id]).await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn linear_ramp_is_a_straight_line() {
        for step in 0..=10 {
            let k = step as f64 / 10.0;
            assert!((ramp_curve(0.5, 0.5, k) - k).abs() < 1e-9);
        }
    }

    #[test]
    fn smoothstep_ramp_starts_and_ends_gently() {
        assert_eq!(ramp_curve(0.0, 0.0, 0.0), 0.0);
        assert!((ramp_curve(0.0, 0.0, 1.0) - 1.0).abs() < 1e-9);
        // At the quarter point a smoothstep is well behind a straight line.
        assert!(ramp_curve(0.0, 0.0, 0.25) < 0.25);
        let mut previous = 0.0;
        for step in 0..=20 {
            let value = ramp_curve(0.0, 0.0, step as f64 / 20.0);
            assert!(value >= previous, "ramp must be monotonic");
            previous = value;
        }
    }

    #[test]
    fn ramp_speeds_shift_the_curve() {
        // A fast start climbs ahead of the gentle default early on...
        assert!(ramp_curve(1.0, 0.0, 0.25) > ramp_curve(0.0, 0.0, 0.25));
        // ...while a fast end steepens the final approach into the target.
        let slow = (ramp_curve(0.0, 0.0, 1.0) - ramp_curve(0.0, 0.0, 0.99)) / 0.01;
        let fast = (ramp_curve(0.0, 1.0, 1.0) - ramp_curve(0.0, 1.0, 0.99)) / 0.01;
        assert!(fast > slow, "fast end must steepen the approach ({fast} vs {slow})");
    }

    #[test]
    fn target_change_ramps_from_the_current_level() {
        // A jump from 20 to 100 with a steady curve reaches 60 halfway, never 100.
        assert!((ramp_level(20.0, 100.0, 0.5, 0.5, 0.5) - 60.0).abs() < 1e-9);
        assert_eq!(ramp_level(20.0, 100.0, 0.5, 0.5, 0.0), 20.0);
        assert!((ramp_level(20.0, 100.0, 0.5, 0.5, 1.0) - 100.0).abs() < 1e-9);
        // Shrinking also eases down from the current level rather than dropping.
        assert!((ramp_level(100.0, 20.0, 0.5, 0.5, 0.5) - 60.0).abs() < 1e-9);
    }

    #[test]
    fn fluctuation_stays_in_bounds_and_moves() {
        let amplitude = 0.05;
        let mut rng = 42u64;
        let mut drift = 0.0f64;
        let mut changed = 0;
        for _ in 0..2000 {
            let next = fluctuate(&mut rng, drift, amplitude);
            assert!(next.abs() <= amplitude + 1e-9, "drift {next} left the band");
            if (next - drift).abs() > 1e-9 {
                changed += 1;
            }
            drift = next;
        }
        assert!(changed > 50, "fluctuation barely moved ({changed} steps)");
    }

    #[test]
    fn fluctuation_shows_from_the_start_of_a_ramp() {
        // 10% of a 25 target moves the crowd even while the ramp level is ~0.
        assert!(desired_connections(0.0, 0.1, 25) > 0);
        assert_eq!(desired_connections(0.0, -0.1, 25), 0);
        assert_eq!(desired_connections(25.0, 0.0, 25), 25);
        assert_eq!(desired_connections(25.0, 0.1, 25), 28);
    }

    #[test]
    fn zero_amplitude_disables_fluctuation() {
        let mut rng = 7u64;
        let mut drift = 0.0;
        for _ in 0..1000 {
            drift = fluctuate(&mut rng, drift, 0.0);
            assert_eq!(drift, 0.0);
        }
    }
}
