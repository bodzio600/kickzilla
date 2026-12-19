const http = require("node:http");
const { createHash } = require("node:crypto");
let online = true,
  open = 0,
  handshakes = 0;
const server = http.createServer((req, res) => {
  res.setHeader("Content-Type", "application/json");
  if (req.url === "/health") return res.end("{}");
  if (req.url === "/metrics")
    return res.end(JSON.stringify({ open, handshakes }));
  if (req.url === "/offline") {
    online = false;
    return res.end("{}");
  }
  if (req.url === "/online") {
    online = true;
    return res.end("{}");
  }
  if (req.url === "/api/v2/channels/missing") {
    res.statusCode = 404;
    return res.end("{}");
  }
  if (req.url === "/api/v2/channels/blocked") {
    res.statusCode = 403;
    return res.end("{}");
  }
  if (req.url.startsWith("/api/v2/channels/"))
    return res.end(
      JSON.stringify({
        id: 42,
        livestream: online ? { id: 100, viewer_count: 7 } : null,
      }),
    );
  if (req.url === "/viewer/v1/token")
    return res.end(JSON.stringify({ data: { token: "local-test-token" } }));
  res.statusCode = 404;
  res.end("{}");
});
function frame(socket, opcode, data) {
  if (data.length < 126)
    socket.write(
      Buffer.concat([Buffer.from([0x80 | opcode, data.length]), data]),
    );
}
server.on("upgrade", (req, socket) => {
  if (!req.url.includes("token=local-test-token")) return socket.destroy();
  const accept = createHash("sha1")
    .update(
      req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11",
    )
    .digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " +
      accept +
      "\r\n\r\n",
  );
  open++;
  let buffer = Buffer.alloc(0);
  const heartbeat = setInterval(
    () => frame(socket, 1, Buffer.from('{"type":"pong"}')),
    20000,
  );
  socket.on("error", () => {});
  socket.on("end", () => socket.end());
  socket.on("close", () => {
    open--;
    clearInterval(heartbeat);
  });
  socket.on("data", (data) => {
    buffer = Buffer.concat([buffer, data]);
    while (buffer.length >= 2) {
      const opcode = buffer[0] & 15,
        masked = !!(buffer[1] & 128);
      let length = buffer[1] & 127,
        offset = 2;
      if (length === 126) {
        if (buffer.length < 4) return;
        length = buffer.readUInt16BE(2);
        offset = 4;
      }
      if (length === 127) return socket.destroy();
      const size = offset + (masked ? 4 : 0) + length;
      if (buffer.length < size) return;
      const mask = masked ? buffer.subarray(offset, offset + 4) : null;
      if (masked) offset += 4;
      const payload = Buffer.from(buffer.subarray(offset, offset + length));
      if (mask)
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      buffer = buffer.subarray(size);
      if (opcode === 8) {
        frame(socket, 8, payload);
        socket.end();
        return;
      }
      if (opcode === 9) frame(socket, 10, payload);
      if (opcode === 1) {
        const value = JSON.parse(payload.toString());
        if (value.type === "channel_handshake") handshakes++;
      }
    }
  });
});
server.listen(8080, "0.0.0.0");
