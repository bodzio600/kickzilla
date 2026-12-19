//! Rust port of the Python bot's `curl_cffi` usage.
//!
//! Kick sits behind Cloudflare and 403s generic rustls/OpenSSL TLS
//! fingerprints. `curl_cffi` solved this in the original bot with
//! `impersonate="chrome"`; the Rust counterpart is `wreq` (BoringSSL with
//! Chrome's JA3/JA4 + HTTP/2 settings). Every HTTP call to kick.com — the
//! viewer-token fetch AND the channel API — must go through this module.
use crate::proxy::AttemptError;
use anyhow::{Context, Result};
use std::time::Duration;
use url::Url;
use wreq_util::emulate::Profile;

/// curl_cffi `AsyncSession(impersonate="chrome", proxies=...)`.
pub fn client(proxy: Option<&Url>, timeout: Duration) -> Result<wreq::Client> {
    let mut builder = wreq::Client::builder()
        // The emulation preset also sets the real Chrome User-Agent and
        // browser headers — do NOT override user_agent like reqwest did.
        .emulation(Profile::Chrome149)
        // Keeps cookies across the kick.com warm-up hit and the token fetch,
        // so the session looks like a real viewer's (token.py does the same).
        .cookie_store(true)
        .timeout(timeout)
        .no_proxy();
    if let Some(url) = proxy {
        builder = builder
            .proxy(wreq::Proxy::all(url.as_str()).context("Invalid HTTP proxy configuration.")?);
    }
    builder.build().context("Could not initialize HTTP client.")
}

/// proxy.rs send() for the wreq transport. Proxy URLs are never logged.
pub async fn send(
    request: wreq::RequestBuilder,
    proxied: bool,
) -> Result<wreq::Response, AttemptError> {
    let response = request.send().await.map_err(|_| {
        // ponytail: every transport error is retryable; with_rotation already
        // bounds the attempts, so the old Stop-vs-Retry split is not needed.
        AttemptError::Retry(anyhow::anyhow!(
            "Provider request failed. Check the network and proxy configuration."
        ))
    })?;
    if proxied && response.status() == wreq::StatusCode::PROXY_AUTHENTICATION_REQUIRED {
        return Err(AttemptError::Retry(anyhow::anyhow!(
            "Proxy authentication failed (HTTP 407)."
        )));
    }
    Ok(response)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn client_builds_with_and_without_proxy() {
        let timeout = Duration::from_secs(5);
        assert!(client(None, timeout).is_ok());
        let proxy = Url::parse("http://user:pass@127.0.0.1:8080").unwrap();
        assert!(client(Some(&proxy), timeout).is_ok());
    }
}
