// Gheekhatam server: serves the game and runs the rooms.
// Each player simulates their own car (so controls never lag); the server only relays.
import http from 'node:http';
import os from 'node:os';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT) || 3000;
const MAX_PLAYERS = 8;
const COUNTDOWN_MS = 3500;
const FINISH_GRACE_MS = Number(process.env.FINISH_GRACE_MS) || 45000;
const MAX_ROOMS = 100;
const MAX_CARS = 5;
const MAX_COLORS = 8;
const MAX_MESSAGES_PER_SECOND = 90;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no look-alikes (0/O, 1/I)

// Only these files can be requested.
const file = (p) => fileURLToPath(new URL(p, import.meta.url));
const ROUTES = {
  '/': ['public/index.html', 'text/html'],
  '/style.css': ['public/style.css', 'text/css'],
  '/vendor/three.module.js': ['node_modules/three/build/three.module.js', 'text/javascript'],
  '/vendor/three.core.js': ['node_modules/three/build/three.core.js', 'text/javascript'],
};
for (const name of ['main', 'track', 'world', 'car', 'physics', 'audio']) {
  ROUTES[`/js/${name}.js`] = [`public/js/${name}.js`, 'text/javascript'];
}

const server = http.createServer(async (req, res) => {
  const route = ROUTES[req.url.split('?')[0]];
  if (!route) return res.writeHead(404).end('Not found');
  try {
    const body = await readFile(file(route[0]));
    res.writeHead(200, { 'Content-Type': `${route[1]}; charset=utf-8`, 'Cache-Control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(500).end('Could not read file. Did you run "npm install"?');
  }
});

const wss = new WebSocketServer({ server, maxPayload: 2048, perMessageDeflate: false });
const rooms = new Map();
let nextId = 1;

const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));
const broadcast = (room, msg, except) => {
  const data = JSON.stringify(msg);
  for (const p of room.players.values()) {
    if (p.ws !== except && p.ws.readyState === 1) p.ws.send(data);
  }
};

function newCode() {
  let code;
  do code = Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  while (rooms.has(code));
  return code;
}

const card = (p) => ({ id: p.id, name: p.name, slot: p.slot, car: p.car, color: p.color });
const choice = (value, count) => (Number.isInteger(value) && value >= 0 && value < count ? value : 0);

function lobbyState(room) {
  return {
    type: 'lobby',
    code: room.code,
    hostId: room.hostId,
    laps: room.laps,
    phase: room.phase,
    players: [...room.players.values()].map(card),
  };
}

function results(room) {
  return [...room.players.values()]
    .filter((p) => p.racing)
    .map((p) => ({ ...card(p), time: p.time, progress: p.progress }))
    .sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity) || b.progress - a.progress);
}

function endRace(room) {
  if (room.phase !== 'racing') return;
  clearTimeout(room.timer);
  room.timer = null;
  room.phase = 'lobby';
  broadcast(room, { type: 'results', results: results(room) });
  broadcast(room, lobbyState(room));
}

const allFinished = (room) => [...room.players.values()].every((p) => !p.racing || p.time !== null);

function join(player, room, { name, car, color }) {
  player.car = choice(car, MAX_CARS);
  player.color = choice(color, MAX_COLORS);
  player.room = room;
  player.name = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 14) || `Racer ${player.id}`;
  const used = new Set([...room.players.values()].map((p) => p.slot));
  player.slot = [...Array(MAX_PLAYERS).keys()].find((s) => !used.has(s));
  player.racing = false;
  room.players.set(player.id, player);
  send(player.ws, { type: 'joined', id: player.id });
  broadcast(room, lobbyState(room));
}

function leave(player) {
  const room = player.room;
  if (!room) return;
  player.room = null;
  room.players.delete(player.id);
  if (!room.players.size) {
    clearTimeout(room.timer);
    rooms.delete(room.code);
    return;
  }
  if (room.hostId === player.id) room.hostId = room.players.keys().next().value;
  broadcast(room, { type: 'left', id: player.id });
  broadcast(room, lobbyState(room));
  if (room.phase === 'racing' && allFinished(room)) endRace(room);
}

wss.on('connection', (ws) => {
  const player = { id: nextId++, ws, room: null };
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));

  let windowStart = 0;
  let count = 0;
  ws.on('message', (raw) => {
    // Ignore floods, so one bad connection cannot slow everyone down.
    const now = Date.now();
    if (now - windowStart > 1000) {
      windowStart = now;
      count = 0;
    }
    if (++count > MAX_MESSAGES_PER_SECOND) return;
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const room = player.room;

    if (msg.type === 'host' && !room) {
      if (rooms.size >= MAX_ROOMS) return send(ws, { type: 'error', message: 'The server is busy. Try again soon.' });
      const created = { code: newCode(), hostId: player.id, laps: 3, phase: 'lobby', players: new Map(), timer: null };
      rooms.set(created.code, created);
      join(player, created, msg);
    } else if (msg.type === 'join' && !room) {
      const target = rooms.get(String(msg.code ?? '').toUpperCase().trim());
      if (!target) return send(ws, { type: 'error', message: 'No game with that code. Check it and try again.' });
      if (target.players.size >= MAX_PLAYERS) return send(ws, { type: 'error', message: 'That game is full (8 players).' });
      join(player, target, msg);
    } else if (!room) {
      return;
    } else if (msg.type === 'state' && player.racing) {
      if (!Array.isArray(msg.s) || msg.s.length !== 7 || !msg.s.every(Number.isFinite)) return;
      player.progress = msg.s[5];
      broadcast(room, { type: 'state', id: player.id, s: msg.s }, ws);
    } else if (msg.type === 'pick' && room.phase === 'lobby') {
      player.car = choice(msg.car, MAX_CARS);
      player.color = choice(msg.color, MAX_COLORS);
      broadcast(room, lobbyState(room));
    } else if (msg.type === 'laps' && player.id === room.hostId && room.phase === 'lobby') {
      room.laps = Math.min(5, Math.max(1, Math.round(Number(msg.laps)) || 3));
      broadcast(room, lobbyState(room));
    } else if (msg.type === 'start' && player.id === room.hostId && room.phase === 'lobby') {
      room.phase = 'racing';
      room.goAt = Date.now() + COUNTDOWN_MS;
      const grid = [...room.players.values()].sort((a, b) => a.slot - b.slot);
      for (const p of grid) Object.assign(p, { racing: true, time: null, progress: 0 });
      broadcast(room, {
        type: 'start',
        in: COUNTDOWN_MS,
        laps: room.laps,
        grid: grid.map(card),
      });
    } else if (msg.type === 'finish' && room.phase === 'racing' && player.racing && player.time === null) {
      const elapsed = Date.now() - room.goAt;
      if (elapsed <= 0) return;
      // Trust the player's own stopwatch if it is close to ours, so a slow connection costs nothing.
      const time = Number.isFinite(msg.time) && Math.abs(msg.time - elapsed) < 2000 ? Math.round(msg.time) : elapsed;
      player.time = time;
      broadcast(room, { type: 'finished', id: player.id, time });
      if (allFinished(room)) endRace(room);
      else if (!room.timer) {
        room.timer = setTimeout(() => endRace(room), FINISH_GRACE_MS);
        broadcast(room, { type: 'hurry', in: FINISH_GRACE_MS });
      }
    } else if (msg.type === 'leave') {
      leave(player);
    }
  });

  ws.on('close', () => leave(player));
  ws.on('error', () => {});
});

// Drop players whose connection silently died.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) ws.terminate();
    else {
      ws.isAlive = false;
      ws.ping();
    }
  }
}, 10000);

const portBusy = (err) => {
  if (err.code !== 'EADDRINUSE') throw err;
  console.error(`Port ${PORT} is busy. Gheekhatam is probably already running: close it and try again.`);
  process.exit(1);
};
server.on('error', portBusy);
wss.on('error', portBusy);

server.listen(PORT, () => {
  console.log(`\nGheekhatam is running!\n  You:                 http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family === 'IPv4' && !net.internal) console.log(`  Friends (same Wi-Fi): http://${net.address}:${PORT}`);
    }
  }
});
