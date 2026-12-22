//! Proxy configuration never exposes URLs or credentials in logs or API errors.
use anyhow::{bail, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use percent_encoding::percent_decode_str;
use url::Url;
use std::{
    collections::HashSet,
    env,
    future::Future,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    },
};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt},
    net::TcpStream,
};
use tokio_rustls::{
    rustls::{pki_types::ServerName, ClientConfig, RootCertStore},
    TlsConnector,
};
use tokio_postgres::Client;
use tokio_socks::tcp::Socks5Stream;
use tokio_tungstenite::{
    client_async_tls_with_config,
    tungstenite::client::IntoClientRequest,
    MaybeTlsStream, WebSocketStream,
};
static NEXT_ROUTE: AtomicUsize = AtomicUsize::new(0);
pub(crate) trait Transport: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> Transport for T {}
type Socket = Box<dyn Transport>;

/// One proxy line from the saved list or a config file. A bare `localhost`
/// selects a direct connection. `origin` names the source in error messages.
fn parse_entry(line: &str, origin: &str) -> Result<Option<Url>> {
    if line.eq_ignore_ascii_case("localhost") {
        return Ok(None);
    }
    let normalized = if line.contains("://") {
        line.to_string()
    } else {
        format!("http://{line}")
    };
    let url = Url::parse(&normalized)
        .map_err(|_| anyhow::anyhow!("Invalid proxy ({origin})."))?;
    if !["http", "https", "socks5", "socks5h"].contains(&url.scheme())
        || url.host_str().is_none()
        || url.port_or_known_default().is_none()
    {
        bail!("Unsupported proxy ({origin}).");
    }
    Ok(Some(url))
}

async fn load_file(name: &str) -> Result<Vec<Option<Url>>> {
    let directory = env::var("PROXY_DIR").unwrap_or("/app/proxies".into());
    let path = std::path::Path::new(&directory).join(name);
    let contents = match tokio::fs::read_to_string(path).await {
        Ok(v) => v,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(_) => bail!("Cannot read proxy configuration file."),
    };
    let mut entries = Vec::new();
    for (i, line) in contents.lines().enumerate() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        entries.push(parse_entry(line, &format!("line {} of {name}", i + 1))?);
    }
    Ok(entries)
}

/// Enabled proxies saved from the admin panel, used for the viewer connection.
/// Falls back to the mounted config files when the saved list is empty, and to
/// a direct connection when both are empty. Invalid saved entries are skipped,
/// never fatal.
async fn list(db: &Client) -> Result<Vec<Option<Url>>> {
    let rows = db
        .query("SELECT url FROM proxies WHERE enabled ORDER BY created_at, id", &[])
        .await
        .context("Could not read the proxy list.")?;
    let mut entries = Vec::new();
    for row in rows {
        let raw: String = row.get(0);
        match parse_entry(raw.trim(), "saved list") {
            Ok(entry) => entries.push(entry),
            Err(e) => tracing::warn!("Skipping invalid proxy entry: {e}"),
        }
    }
    if entries.is_empty() {
        entries = load_file("tokens.txt").await?;
    }
    if entries.is_empty() {
        entries = load_file("default.txt").await?;
    }
    if entries.is_empty() {
        entries.push(None);
    }
    let mut seen = HashSet::new();
    entries.retain(|entry| seen.insert(entry.clone()));
    Ok(entries)
}

pub enum AttemptError {
    Retry(anyhow::Error),
    Stop(anyhow::Error),
}

pub async fn with_rotation<T, F, Fut>(
    db: &Client,
    max_attempts: usize,
    mut attempt: F,
) -> Result<T>
where
    F: FnMut(Option<Url>) -> Fut,
    Fut: Future<Output = std::result::Result<T, AttemptError>>,
{
    // ponytail: the list is re-read per connection (not cached), so an admin
    // edit applies to the next token/connection without a worker restart.
    let entries = list(db).await?;
    let next = &NEXT_ROUTE;
    let len = entries.len();
    let start = next.fetch_add(1, Ordering::Relaxed) % len;
    let count = max_attempts.min(len);
    let mut last_error = None;
    for offset in 0..count {
        match attempt(entries[(start + offset) % len].clone()).await {
            Ok(result) => return Ok(result),
            Err(AttemptError::Stop(error)) => return Err(error),
            Err(AttemptError::Retry(error)) => last_error = Some(error),
        }
    }
    match last_error {
        Some(error) if count == 1 => Err(error),
        Some(error) => bail!("Provider connection failed after {count} routes. Last error: {error}"),
        None => bail!("No provider routes attempted."),
    }
}

fn credentials(url: &Url) -> (String, String) {
    (
        percent_decode_str(url.username())
            .decode_utf8_lossy()
            .to_string(),
        percent_decode_str(url.password().unwrap_or(""))
            .decode_utf8_lossy()
            .to_string(),
    )
}
async fn transport(proxy: &Url, target: &Url) -> Result<Socket> {
    let host = proxy.host_str().context("Proxy host is missing.")?;
    let port = proxy
        .port_or_known_default()
        .context("Proxy port is missing.")?;
    let target_host = target.host_str().context("WebSocket host is missing.")?;
    let target_port = target
        .port_or_known_default()
        .context("WebSocket port is missing.")?;
    if matches!(proxy.scheme(), "socks5" | "socks5h") {
        let (user, password) = credentials(proxy);
        let socket = if user.is_empty() {
            Socks5Stream::connect((host, port), (target_host, target_port)).await
        } else {
            Socks5Stream::connect_with_password(
                (host, port),
                (target_host, target_port),
                &user,
                &password,
            )
            .await
        }
        .context("SOCKS proxy connection failed.")?;
        return Ok(Box::new(socket));
    }
    let tcp = TcpStream::connect((host, port))
        .await
        .context("Proxy TCP connection failed.")?;
    let mut socket: Socket = if proxy.scheme() == "https" {
        let roots = RootCertStore::from_iter(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        let config = ClientConfig::builder()
            .with_root_certificates(roots)
            .with_no_client_auth();
        let connector = TlsConnector::from(Arc::new(config));
        let name = ServerName::try_from(host.to_string()).context("Invalid proxy TLS hostname.")?;
        Box::new(
            connector
                .connect(name, tcp)
                .await
                .context("Proxy TLS connection failed.")?,
        )
    } else {
        Box::new(tcp)
    };
    let authority = if target_host.contains(':') {
        format!("[{target_host}]:{target_port}")
    } else {
        format!("{target_host}:{target_port}")
    };
    let mut request = format!("CONNECT {authority} HTTP/1.1\r\nHost: {authority}\r\n");
    if !proxy.username().is_empty() {
        let (user, password) = credentials(proxy);
        request.push_str(&format!(
            "Proxy-Authorization: Basic {}\r\n",
            STANDARD.encode(format!("{user}:{password}"))
        ));
    }
    request.push_str("\r\n");
    socket
        .write_all(request.as_bytes())
        .await
        .context("Proxy CONNECT write failed.")?;
    let mut headers = Vec::new();
    let mut byte = [0u8; 1];
    while !headers.ends_with(b"\r\n\r\n") {
        if headers.len() >= 16384 {
            bail!("Proxy CONNECT response is too large.");
        }
        socket
            .read_exact(&mut byte)
            .await
            .context("Proxy CONNECT read failed.")?;
        headers.push(byte[0]);
    }
    let status = std::str::from_utf8(&headers)
        .unwrap_or("")
        .lines()
        .next()
        .unwrap_or("")
        .split_whitespace()
        .nth(1)
        .unwrap_or("");
    if status != "200" {
        bail!(
            "Proxy CONNECT rejected (HTTP {}).",
            status
                .chars()
                .filter(|c| c.is_ascii_digit())
                .collect::<String>()
        );
    }
    Ok(socket)
}
pub async fn websocket(
    url: &Url,
    proxy: Option<&Url>,
) -> Result<WebSocketStream<MaybeTlsStream<Socket>>> {
    let socket: Socket = if let Some(proxy) = proxy {
        transport(proxy, url).await?
    } else {
        let host = url.host_str().context("WebSocket host missing.")?;
        let port = url
            .port_or_known_default()
            .context("WebSocket port missing.")?;
        Box::new(
            TcpStream::connect((host, port))
                .await
                .context("WebSocket TCP connection failed.")?,
        )
    };
    let mut request = url
        .as_str()
        .into_client_request()
        .context("Invalid WebSocket request.")?;
    request
        .headers_mut()
        .insert("Origin", "https://kick.com".parse()?);
    let (socket, _) = client_async_tls_with_config(request, socket, None, None)
        .await
        .context("WebSocket handshake failed. Check provider access.")?;
    Ok(socket)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn credentials_decode_without_logging() {
        let url = Url::parse("http://test%40user:p%3Ass@127.0.0.1:8080").unwrap();
        assert_eq!(credentials(&url), ("test@user".into(), "p:ss".into()));
    }
}
