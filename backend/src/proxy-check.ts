import net from "node:net";

const schemes = new Set(["http", "https", "socks5", "socks5h"]);

type Proxy = {
  scheme: string;
  host: string;
  port: number;
  username: string;
  password: string;
};

function parse(raw: string): Proxy {
  const trimmed = raw.trim();
  const withScheme = trimmed.includes("://") ? trimmed : `http://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new Error("Enter a proxy as host:port or scheme://host:port.");
  }
  const scheme = url.protocol.replace(":", "").toLowerCase();
  if (!schemes.has(scheme))
    throw new Error("Supported proxy schemes are http, https, socks5 and socks5h.");
  if (!url.hostname) throw new Error("The proxy host is missing.");
  if (!url.port) throw new Error("Include the proxy port, for example host:10101.");
  const port = Number(url.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("The proxy port is invalid.");
  return {
    scheme,
    host: url.hostname,
    port,
    username: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
  };
}

/// Validate and store a proxy in a single canonical `scheme://[user:pass@]host:port` form.
export function normalizeProxy(raw: string): string {
  const { scheme, host, port, username, password } = parse(raw);
  const auth = username
    ? `${encodeURIComponent(username)}:${encodeURIComponent(password)}@`
    : "";
  return `${scheme}://${auth}${host}:${port}`;
}

export type ProxyCheck = { ok: boolean; detail: string };

/// Reach the provider through the proxy: an HTTP CONNECT tunnel for http/https,
/// a no-auth SOCKS5 greeting for socks5. Backend-side check, independent of the worker.
export function checkProxy(raw: string): Promise<ProxyCheck> {
  let proxy: Proxy;
  try {
    proxy = parse(raw);
  } catch (error) {
    return Promise.resolve({ ok: false, detail: (error as Error).message });
  }
  const timeout = Number(process.env.PROXY_CHECK_TIMEOUT_MS) || 6000;
  return proxy.scheme === "socks5" || proxy.scheme === "socks5h"
    ? socksCheck(proxy, timeout)
    : connectCheck(proxy, timeout);
}

function socksCheck(proxy: Proxy, timeout: number): Promise<ProxyCheck> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: proxy.host, port: proxy.port });
    let done = false;
    const finish = (ok: boolean, detail: string) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve({ ok, detail });
    };
    socket.setTimeout(timeout, () => finish(false, "Connection timed out."));
    socket.on("error", (error) => finish(false, error.message));
    socket.on("connect", () => socket.write(Buffer.from([0x05, 0x01, 0x00])));
    socket.on("data", (chunk) => {
      if (chunk[0] === 0x05 && chunk[1] === 0x00)
        finish(true, "SOCKS5 proxy accepted a no-auth handshake.");
      else if (chunk[0] === 0x05 && chunk[1] === 0xff)
        finish(false, "SOCKS5 proxy requires authentication.");
      else finish(false, "Unexpected SOCKS5 response.");
    });
  });
}

function connectCheck(proxy: Proxy, timeout: number): Promise<ProxyCheck> {
  const target = process.env.PROXY_CHECK_TARGET || "kick.com:443";
  return new Promise((resolve) => {
    const socket = net.connect({ host: proxy.host, port: proxy.port });
    let done = false;
    let buffer = "";
    const finish = (ok: boolean, detail: string) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve({ ok, detail });
    };
    socket.setTimeout(timeout, () => finish(false, "Connection timed out."));
    socket.on("error", (error) => finish(false, error.message));
    socket.on("connect", () => {
      let request = `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n`;
      if (proxy.username)
        request += `Proxy-Authorization: Basic ${Buffer.from(
          `${proxy.username}:${proxy.password}`,
        ).toString("base64")}\r\n`;
      socket.write(request + "\r\n");
    });
    socket.on("data", (chunk) => {
      buffer += chunk.toString("latin1");
      if (buffer.length > 16384) return finish(false, "Proxy response is too large.");
      if (!buffer.includes("\r\n\r\n")) return;
      const status = buffer.split(" ")[1];
      if (status === "200") finish(true, `Tunnel to ${target} established.`);
      else finish(false, `Proxy refused the tunnel (HTTP ${status || "?"}).`);
    });
  });
}
