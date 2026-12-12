'use strict';
/*
 * Clarity signaling server — zero-dependency Node.js (built-in http/crypto only).
 *
 * Purpose: let two browsers in the same "room" exchange WebRTC SDP offers,
 * answers and ICE candidates, so Clarity's direct peer-to-peer calls can use
 * one shareable room link instead of copy-pasted invite/reply codes and
 * instead of a third-party public signaling cloud.
 *
 * Media NEVER passes through this server. It only relays small JSON
 * signaling messages; once connected, audio/video flows browser-to-browser.
 *
 * Protocol (JSON text frames):
 *   client -> server : { "type": "join", "room": "clarity-xxxx" }
 *   server -> client : { "type": "joined", "room": ..., "peers": <count> }
 *   server -> others : { "type": "peer-joined" } / { "type": "peer-left" }
 *   client -> server : { "type": "offer" | "answer" | "ice", ...payload }
 *                      (relayed verbatim to every other peer in the room)
 *
 * Run:  node signaling-server.js          (listens on PORT or 8080)
 * Put it behind HTTPS/WSS (e.g. a reverse proxy) for production use,
 * because browsers only allow camera access on secure origins.
 */

const http = require('http');
const crypto = require('crypto');

const PORT = process.env.PORT || 8080;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_ROOMS_PEERS = 8; // 1-to-1 is the design case; small groups tolerated

const rooms = new Map(); // room name -> Set of sockets

function acceptKey(key) {
  return crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
}

// --- Minimal RFC 6455 framing (text messages, ping/pong, close) ---

function encodeFrame(payload) {
  const data = Buffer.from(payload, 'utf8');
  const len = data.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81; header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81; header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, data]);
}

function attachFrameParser(socket, onMessage, onClose) {
  let buffer = Buffer.alloc(0);
  let fragments = [];

  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      if (buffer.length < 2) return;
      const fin = (buffer[0] & 0x80) !== 0;
      const opcode = buffer[0] & 0x0f;
      const masked = (buffer[1] & 0x80) !== 0;
      let len = buffer[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buffer.length < offset + 2) return;
        len = buffer.readUInt16BE(offset); offset += 2;
      } else if (len === 127) {
        if (buffer.length < offset + 8) return;
        len = Number(buffer.readBigUInt64BE(offset)); offset += 8;
      }
      const maskLen = masked ? 4 : 0;
      if (buffer.length < offset + maskLen + len) return;
      let payload = buffer.subarray(offset + maskLen, offset + maskLen + len);
      if (masked) {
        const mask = buffer.subarray(offset, offset + 4);
        const unmasked = Buffer.alloc(payload.length);
        for (let i = 0; i < payload.length; i++) unmasked[i] = payload[i] ^ mask[i % 4];
        payload = unmasked;
      }
      buffer = buffer.subarray(offset + maskLen + len);

      if (opcode === 0x8) { // close
        try { socket.end(); } catch (_) {}
        onClose();
        return;
      }
      if (opcode === 0x9) { // ping -> pong
        const pong = Buffer.from([0x8a, 0]);
        try { socket.write(pong); } catch (_) {}
        continue;
      }
      if (opcode === 0x1 || opcode === 0x0) { // text or continuation
        fragments.push(payload);
        if (fin) {
          const full = Buffer.concat(fragments).toString('utf8');
          fragments = [];
          onMessage(full);
        }
      }
    }
  });
  socket.on('error', onClose);
  socket.on('close', onClose);
}

// --- Room relay ---

function send(socket, obj) {
  if (socket.writable) {
    try { socket.write(encodeFrame(JSON.stringify(obj))); } catch (_) {}
  }
}

function leaveRoom(socket) {
  const room = socket.clarityRoom;
  if (!room) return;
  const peers = rooms.get(room);
  if (peers) {
    peers.delete(socket);
    for (const peer of peers) send(peer, { type: 'peer-left' });
    if (peers.size === 0) rooms.delete(room);
  }
  socket.clarityRoom = null;
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  res.writeHead(426, { 'Content-Type': 'text/plain' });
  res.end('Clarity signaling server: connect with a WebSocket.\n');
});

server.on('upgrade', (req, socket, head) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = acceptKey(key);
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );
  if (head && head.length) socket.unshift(head);

  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    leaveRoom(socket);
  };

  attachFrameParser(socket, (text) => {
    let msg;
    try { msg = JSON.parse(text); } catch (_) { return; }
    if (msg.type === 'join' && typeof msg.room === 'string' && msg.room) {
      leaveRoom(socket);
      let peers = rooms.get(msg.room);
      if (!peers) { peers = new Set(); rooms.set(msg.room, peers); }
      if (peers.size >= MAX_ROOMS_PEERS) {
        send(socket, { type: 'error', message: 'Room is full' });
        return;
      }
      peers.add(socket);
      socket.clarityRoom = msg.room;
      send(socket, { type: 'joined', room: msg.room, peers: peers.size });
      for (const peer of peers) {
        if (peer !== socket) send(peer, { type: 'peer-joined' });
      }
      return;
    }
    if ((msg.type === 'offer' || msg.type === 'answer' || msg.type === 'ice') && socket.clarityRoom) {
      const peers = rooms.get(socket.clarityRoom);
      if (!peers) return;
      for (const peer of peers) {
        if (peer !== socket) send(peer, msg);
      }
    }
  }, cleanup);
});

server.listen(PORT, () => {
  console.log(`Clarity signaling server listening on port ${PORT}`);
});
