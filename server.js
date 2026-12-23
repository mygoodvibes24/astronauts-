// Serves the game files and passes messages between the players in a room.
// The room's host runs the world in their browser; this server holds no game state.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';

const ROOT = fileURLToPath(new URL('./public', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const MAX_PLAYERS = 4;
const MAX_ROOMS = 500;

export function createGameServer() {
  const rooms = new Map(); // code -> { peers: Map(id -> socket), nextId }

  const http = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const file = normalize(join(ROOT, path.endsWith('/') ? `${path}index.html` : path));
      if (!file.startsWith(ROOT + sep)) throw new Error('outside public');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('Not found');
    }
  });

  const wss = new WebSocketServer({ server: http, maxPayload: 128 * 1024 });
  const send = (ws, m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };

  const leave = (ws) => {
    const room = rooms.get(ws.code);
    if (!room) return;
    room.peers.delete(ws.id);
    if (ws.id === 1) {
      rooms.delete(ws.code);
      for (const peer of room.peers.values()) { send(peer, { k: 'closed' }); peer.code = null; }
    } else send(room.peers.get(1), { k: 'left', id: ws.id });
    ws.code = null;
  };

  wss.on('connection', (ws) => {
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => leave(ws));
    ws.on('message', (data) => {
      let m;
      try { m = JSON.parse(data); } catch { return; }
      if (!m || typeof m !== 'object') return;

      if (m.k === 'create' && !ws.code) {
        if (rooms.size >= MAX_ROOMS) { send(ws, { k: 'error', m: 'Server is full' }); return; }
        let code;
        do { code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); } while (rooms.has(code));
        rooms.set(code, { peers: new Map([[1, ws]]), nextId: 2 });
        ws.code = code;
        ws.id = 1;
        send(ws, { k: 'joined', id: 1, code });
      } else if (m.k === 'join' && !ws.code) {
        const code = String(m.code || '').toUpperCase(), room = rooms.get(code);
        if (!room) { send(ws, { k: 'error', m: 'Room not found' }); return; }
        if (room.peers.size >= MAX_PLAYERS) { send(ws, { k: 'error', m: 'Room is full' }); return; }
        ws.id = room.nextId++;
        ws.code = code;
        room.peers.set(ws.id, ws);
        send(ws, { k: 'joined', id: ws.id, code });
        send(room.peers.get(1), { k: 'peer', id: ws.id, name: String(m.name || '').slice(0, 16) });
      } else if (m.k === 'm' && ws.code) {
        const room = rooms.get(ws.code);
        if (ws.id !== 1) send(room.peers.get(1), { k: 'm', from: ws.id, d: m.d });
        else if (m.to) { if (m.to !== 1) send(room.peers.get(m.to), { k: 'm', d: m.d }); }
        else for (const [id, peer] of room.peers) if (id !== 1) send(peer, { k: 'm', d: m.d });
      }
    });
  });

  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
  }, 30000);
  http.on('close', () => clearInterval(beat));
  http.closeAll = () => { for (const ws of wss.clients) ws.terminate(); wss.close(); http.close(); };
  return http;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 3000;
  createGameServer().listen(port, () => console.log(`ASTRONAUTS is running at http://localhost:${port}`));
}
