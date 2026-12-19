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
    task::{JoinHandle, JoinSet},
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

#[derive(Clone, Debug, PartialEq)]
struct Config {
    id: Uuid,
    channel: String,
    target: i32,
    delay: i32,
    ramp: i32,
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
async fn channel_info(
    channel: &str,
    settings: WorkerSettings,
) -> Result<(i64, Option<i64>, Option<i32>)> {
    let url = format!("{}/api/v2/channels/{}", http_base(), channel);
    let response = proxy::with_rotation(false, settings.proxy_attempts, |selected_proxy| {
        let url = &url;
        async move {
            let http = proxy::http(selected_proxy.as_ref(), settings.provider_timeout)
                .map_err(AttemptError::Retry)?;
            proxy::send(http.get(url.as_str()), selected_proxy.is_some()).await
        }
    })
    .await?;
    let code = response.status();
    if !code.is_success() {
        bail!("Channel lookup returned HTTP {code}. No viewer connections were created.");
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
    let socket_url = reqwest::Url::parse(&format!("{ws_base}/viewer/v1/connect"))
        .context("Invalid provider WebSocket URL.")?;
    let mut socket = proxy::with_rotation(true, settings.proxy_attempts, |selected_proxy| {
        let token_url = &token_url;
        let mut socket_url = socket_url.clone();
        async move {
            let http = proxy::http(selected_proxy.as_ref(), settings.provider_timeout)
                .map_err(AttemptError::Retry)?;
            let mut request = http.get(token_url.as_str());
            if let Ok(token) = env::var("KICK_CLIENT_TOKEN") {
                if !token.is_empty() {
                    request = request.header("X-CLIENT-TOKEN", token);
                }
            }
            let response = proxy::send(request, selected_proxy.is_some()).await?;
            let code = response.status();
            if !code.is_success() {
                return Err(AttemptError::Stop(anyhow::anyhow!(
                    "Viewer token returned HTTP {code}. Check provider access and KICK_CLIENT_TOKEN."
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
async fn run_job(
    config: Config,
    runtime: Arc<Runtime>,
    db: Arc<Db>,
    mut settings: watch::Receiver<WorkerSettings>,
) {
    let mut tasks = JoinSet::new();
    let mut last_stream = None;
    let mut last_error = String::new();
    let mut last_check = None;
    let mut delayed = false;
    loop {
        if let Some(started) = last_check {
            loop {
                let check_interval = settings.borrow().channel_check_interval;
                tokio::select! {
                    _ = sleep_until(started + check_interval) => break,
                    changed = settings.changed() => if changed.is_err() { return; },
                }
            }
        }
        last_check = Some(Instant::now());
        let request_settings = *settings.borrow_and_update();
        match channel_info(&config.channel, request_settings).await {
            Ok((channel_id, stream_id, observed)) => {
                runtime
                    .observed
                    .store(observed.unwrap_or(-1), Ordering::Relaxed);
                *runtime.live.lock().await = Some(stream_id.is_some());
                if stream_id.is_none() {
                    tasks.abort_all();
                    while tasks.join_next().await.is_some() {}
                    *runtime.status.lock().await = "waiting_for_live".into();
                    *runtime.error.lock().await = None;
                    last_stream = None;
                    delayed = false;
                    continue;
                }
                let stream_id = stream_id.unwrap();
                if last_stream != Some(stream_id) {
                    tasks.abort_all();
                    while tasks.join_next().await.is_some() {}
                    last_stream = Some(stream_id);
                    *runtime.status.lock().await = "ramping".into();
                    event(
                        &db,
                        config.id,
                        "info",
                        "Stream is live. Starting viewer connections.",
                    )
                    .await;
                    for index in 0..config.target {
                        let runtime = runtime.clone();
                        let settings = settings.clone();
                        let delay = if delayed { 0 } else { config.delay };
                        let ramp = config.ramp;
                        tasks.spawn(async move {
                            sleep(Duration::from_millis(
                                (delay as u64) * 1000
                                    + (index as u64) * (ramp as u64) * 1000
                                        / (config.target as u64),
                            ))
                            .await;
                            let mut retry = 5u64;
                            loop {
                                let request_settings = *settings.borrow();
                                match connection(channel_id, stream_id, runtime.clone(), request_settings).await {
                                    Ok(_) => {}
                                    Err(e) => {
                                        *runtime.error.lock().await = Some(e.to_string());
                                    }
                                };
                                sleep(Duration::from_secs(retry)).await;
                                retry = (retry * 2).min(60);
                            }
                        });
                    }
                    delayed = true;
                }
                let count = runtime.count.load(Ordering::Relaxed);
                *runtime.status.lock().await = if count >= config.target {
                    "running"
                } else if count > 0 {
                    "ramping"
                } else if runtime.error.lock().await.is_some() {
                    "connection_error"
                } else {
                    "ramping"
                }
                .into();
                if count >= config.target {
                    *runtime.error.lock().await = None;
                }
            }
            Err(e) => {
                tasks.abort_all();
                while tasks.join_next().await.is_some() {}
                last_stream = None;
                runtime.observed.store(-1, Ordering::Relaxed);
                *runtime.live.lock().await = None;
                *runtime.status.lock().await = "lookup_error".into();
                *runtime.error.lock().await = Some(e.to_string());
            }
        }
        let error = runtime.error.lock().await.clone().unwrap_or_default();
        if !error.is_empty() && error != last_error {
            event(&db, config.id, "error", &error).await;
            last_error = error;
        }
    }
}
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
          let rows=db.query("SELECT id,channel,target_viewers,start_delay_seconds,ramp_seconds FROM subscriptions WHERE desired_state='running' AND expires_at>now() ORDER BY created_at",&[]).await?;
          let configs:Vec<Config>=rows.into_iter().map(|r|Config{id:r.get(0),channel:r.get(1),target:r.get(2),delay:r.get(3),ramp:r.get(4)}).collect();
          let remove:Vec<Uuid>=jobs.iter().filter(|(id,j)|!configs.iter().any(|c|&c.id==*id && c==&j.config)||j.task.is_finished()).map(|(id,_)|*id).collect();
          for id in remove {if let Some(job)=jobs.remove(&id){job.task.abort();let _=job.task.await;db.execute("UPDATE subscriptions SET active_viewers=0,status=CASE WHEN expires_at<=now() THEN 'expired' ELSE 'paused' END,runtime_at=now() WHERE id=$1",&[&id]).await?;event(&db,id,"info","Viewer connections stopped.").await;}}
          let mut used:i32=jobs.values().map(|j|j.config.target).sum();
          for config in configs {if jobs.contains_key(&config.id){continue;} if used+config.target>cap {db.execute("UPDATE subscriptions SET status='capacity_limit',active_viewers=0,runtime_at=now(),last_error='Worker capacity reached. Try again later.' WHERE id=$1",&[&config.id]).await?;continue;}
           used+=config.target;let runtime=Arc::new(Runtime::new());let task=tokio::spawn(run_job(config.clone(),runtime.clone(),db.clone(),settings_rx.clone()));jobs.insert(config.id,Job{config,task,runtime});
          }
          for (id,job) in &jobs {let count=job.runtime.count.load(Ordering::Relaxed);let observed=job.runtime.observed.load(Ordering::Relaxed);let observed=if observed<0{None}else{Some(observed)};let mut status=job.runtime.status.lock().await.clone();let error=job.runtime.error.lock().await.clone();if count==0&&error.is_some()&&status=="ramping"{status="connection_error".into();}else if count>=job.config.target {status="running".into();}let live=*job.runtime.live.lock().await;
           db.execute("UPDATE subscriptions SET active_viewers=$1,observed_viewers=$2,status=$3,last_error=$4,stream_live=$5,runtime_at=now() WHERE id=$6",&[&count,&observed,&status,&error,&live,&id]).await?;
           if iteration%5==0{db.execute("INSERT INTO viewer_samples(subscription_id,active_viewers,observed_viewers) VALUES($1,$2,$3)",&[&id,&count,&observed]).await?;}
          }
          if iteration%1200==0 {db.execute("DELETE FROM viewer_samples WHERE created_at<now()-interval '30 days'",&[]).await?;db.execute("DELETE FROM events WHERE created_at<now()-interval '30 days'",&[]).await?;db.execute("DELETE FROM sessions WHERE expires_at<now()",&[]).await?;}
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
