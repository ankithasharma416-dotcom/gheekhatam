import * as THREE from 'three';
import { points, placeName, LENGTH } from './track.js';
import { buildWorld } from './world.js';
import { createCar, CARS, COLORS } from './car.js';
import { createState, step, collide, resetToTrack, STEP } from './physics.js';
import { initAudio, engineSound, beep, toggleMute } from './audio.js';

const $ = (id) => document.getElementById(id);

// ---------- rendering ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: true, powerPreference: 'high-performance' });
let pixelRatio = Math.min(devicePixelRatio, 1.5);
renderer.setPixelRatio(pixelRatio);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, 1, 0.5, 900);
buildWorld(scene);

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---------- game state ----------
let ws = null;
let myId = null;
let lobby = null;
let race = null; // { laps, goAt, me, car, remotes, finished, ... }

const show = (id) => {
  for (const s of ['menu', 'lobby', 'results']) $(s).classList.toggle('hidden', s !== id);
  // The garage moves into whichever screen is open.
  const slot = id && $(id).querySelector('.garageSlot');
  if (slot) slot.append($('garage'));
};

// ---------- garage ----------
const saved = (key, count) => {
  const n = Number(localStorage.getItem(key));
  return Number.isInteger(n) && n >= 0 && n < count ? n : 0;
};
let myCar = saved('gheekhatam-car', CARS.length);
let myColor = saved('gheekhatam-color', COLORS.length);

const garage = new THREE.WebGLRenderer({ canvas: $('preview'), antialias: true, alpha: true });
garage.setPixelRatio(Math.min(devicePixelRatio, 2));
garage.setSize(320, 150, false);
const garageScene = new THREE.Scene();
garageScene.add(new THREE.HemisphereLight(0xffffff, 0x445066, 2.4));
const lamp = new THREE.DirectionalLight(0xffffff, 1.6);
lamp.position.set(3, 5, 4);
garageScene.add(lamp);
const garageCamera = new THREE.PerspectiveCamera(32, 320 / 150, 0.5, 50);
garageCamera.position.set(0, 3.1, 9.5);
garageCamera.lookAt(0, 0.8, 0);
let showCar = null;

function choose(car, color) {
  myCar = (car + CARS.length) % CARS.length;
  myColor = color;
  localStorage.setItem('gheekhatam-car', myCar);
  localStorage.setItem('gheekhatam-color', myColor);
  const angle = showCar?.group.rotation.y ?? 0.8;
  showCar?.dispose();
  showCar = createCar(myCar, myColor);
  showCar.group.rotation.y = angle;
  garageScene.add(showCar.group);
  $('carName').textContent = CARS[myCar].name;
  $('carNote').textContent = CARS[myCar].note;
  [...$('swatches').children].forEach((b, i) => b.classList.toggle('on', i === myColor));
  send({ type: 'pick', car: myCar, color: myColor });
}

$('swatches').replaceChildren(...COLORS.map((c, i) => {
  const b = document.createElement('button');
  b.style.background = c;
  b.setAttribute('aria-label', `Paint colour ${i + 1}`);
  b.onclick = () => choose(myCar, i);
  return b;
}));
$('prevCar').onclick = () => choose(myCar - 1, myColor);
$('nextCar').onclick = () => choose(myCar + 1, myColor);

// ---------- networking ----------
function connect(first) {
  if (ws && ws.readyState <= 1) return;
  $('error').textContent = 'Connecting…';
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws.onopen = () => send(first);
  ws.onmessage = (e) => onMessage(JSON.parse(e.data));
  ws.onclose = () => {
    endRace();
    lobby = myId = null;
    show('menu');
    $('error').textContent = 'Lost connection to the server. Is it still running?';
  };
}
const send = (msg) => ws?.readyState === 1 && ws.send(JSON.stringify(msg));

function request(msg) {
  initAudio();
  msg.name = $('name').value;
  msg.car = myCar;
  msg.color = myColor;
  localStorage.setItem('gheekhatam-name', msg.name);
  if (ws?.readyState === 1) send(msg);
  else connect(msg);
}

function onMessage(msg) {
  if (msg.type === 'joined') {
    myId = msg.id;
    $('error').textContent = '';
  } else if (msg.type === 'error') {
    $('error').textContent = msg.message;
  } else if (msg.type === 'lobby') {
    const first = !lobby;
    lobby = msg;
    renderLobby();
    if (first) show('lobby');
  } else if (msg.type === 'start') {
    startRace(msg);
  } else if (msg.type === 'state') {
    receiveState(msg);
  } else if (msg.type === 'left') {
    race?.remotes.get(msg.id)?.car.dispose();
    race?.remotes.delete(msg.id);
  } else if (msg.type === 'finished') {
    const r = race?.remotes.get(msg.id);
    if (r) r.time = msg.time;
    if (race && msg.id === myId) race.time = msg.time;
  } else if (msg.type === 'hurry') {
    if (race) race.endsAt = performance.now() + msg.in;
  } else if (msg.type === 'results') {
    showResults(msg.results);
  }
}

// ---------- menus ----------
function listItem(color, text, right) {
  const li = document.createElement('li');
  const dot = document.createElement('span');
  dot.className = 'dot';
  dot.style.background = COLORS[color];
  const name = document.createElement('span');
  name.textContent = text;
  li.append(dot, name);
  if (right) {
    const extra = document.createElement('span');
    extra.className = 'right';
    extra.textContent = right;
    li.append(extra);
  }
  return li;
}

function renderLobby() {
  const isHost = lobby.hostId === myId;
  $('roomCode').textContent = lobby.code;
  $('players').replaceChildren(...lobby.players.map((p) =>
    listItem(p.color, p.name + (p.id === myId ? ' (you)' : ''), `${CARS[p.car].name}${p.id === lobby.hostId ? ' · HOST' : ''}`)));
  $('laps').value = lobby.laps;
  $('laps').disabled = !isHost;
  $('startBtn').classList.toggle('hidden', !isHost);
  $('startBtn').disabled = lobby.phase === 'racing';
  $('waiting').classList.toggle('hidden', isHost && lobby.phase !== 'racing');
  $('waiting').textContent = lobby.phase === 'racing'
    ? 'A race is on. You will join the next one.'
    : 'Waiting for the host to start…';
}

const formatTime = (ms) => {
  const t = Math.max(0, ms) / 1000;
  return `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
};

function showResults(results) {
  if (!race) return;
  endRace();
  $('resultList').replaceChildren(...results.map((r, i) =>
    listItem(r.color, `${i + 1}. ${r.name}`, r.time === null ? 'did not finish' : formatTime(r.time))));
  show('results');
}

$('name').value = localStorage.getItem('gheekhatam-name') ?? '';
$('code').value = (new URLSearchParams(location.search).get('join') ?? '').toUpperCase().slice(0, 5);
$('hostBtn').onclick = () => request({ type: 'host' });
$('joinBtn').onclick = () => request({ type: 'join', code: $('code').value });
$('code').onkeydown = (e) => e.key === 'Enter' && $('joinBtn').click();
$('startBtn').onclick = () => { $('startBtn').blur(); send({ type: 'start' }); };
$('laps').onchange = () => send({ type: 'laps', laps: Number($('laps').value) });
$('againBtn').onclick = () => show('lobby');
$('leaveBtn').onclick = () => {
  send({ type: 'leave' });
  lobby = null;
  show('menu');
  $('error').textContent = '';
};
$('copyBtn').onclick = async () => {
  const link = `${location.origin}/?join=${lobby.code}`;
  try {
    await navigator.clipboard.writeText(link);
    $('copyBtn').textContent = 'Copied!';
  } catch {
    prompt('Copy this link:', link); // clipboard is blocked on plain http
  }
  setTimeout(() => ($('copyBtn').textContent = 'Copy invite link'), 1500);
};

// ---------- input ----------
const keys = new Set(); // held now
const tapped = new Set(); // pressed since the last frame, so quick taps are never lost

// Some keyboards, remote desktops and embedded browsers leave e.code empty; fall back to e.key.
const KEY_NAMES = { ' ': 'Space', Spacebar: 'Space', Up: 'ArrowUp', Down: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight', Shift: 'ShiftLeft' };
const keyName = (e) => e.code || KEY_NAMES[e.key] || (e.key?.length === 1 ? `Key${e.key.toUpperCase()}` : e.key);

// Only a text box the player can see may keep keys for itself.
const typing = (e) => e.target.matches?.('input, textarea') && e.target.offsetParent !== null;

addEventListener('keydown', (e) => {
  if (!race || typing(e)) return;
  const name = keyName(e);
  if (/^(Arrow|Space)/.test(name)) e.preventDefault();
  keys.add(name);
  tapped.add(name);
  if (name === 'KeyR' && !e.repeat && performance.now() > race.goAt) resetToTrack(race.me);
  if (name === 'KeyM' && !e.repeat) toggleMute();
}, true);
addEventListener('keyup', (e) => keys.delete(keyName(e)), true);
addEventListener('blur', () => keys.clear());
// Clicking the game takes keyboard focus back from anything else on the page.
$('game').addEventListener('pointerdown', () => document.activeElement?.blur());

const down = (...codes) => codes.some((c) => keys.has(c) || tapped.has(c));
const readInput = () => {
  const input = {
    gas: down('KeyW', 'ArrowUp'),
    brake: down('KeyS', 'ArrowDown'),
    steer: (down('KeyA', 'ArrowLeft') ? 1 : 0) - (down('KeyD', 'ArrowRight') ? 1 : 0),
    drift: down('Space'),
    nitro: down('ShiftLeft', 'ShiftRight'),
  };
  tapped.clear();
  return input;
};

// ---------- race ----------
function startRace({ grid, laps, in: delay }) {
  endRace();
  const gridIndex = grid.findIndex((p) => p.id === myId);
  if (gridIndex < 0) return;
  const mine = grid[gridIndex];
  const car = createCar(mine.car, mine.color);
  scene.add(car.group);
  const remotes = new Map();
  grid.forEach((p, i) => {
    if (p.id === myId) return;
    const state = createState(i);
    const remote = { ...state, name: p.name, color: p.color, car: createCar(p.car, p.color, p.name), samples: [], offset: Infinity, jitter: 0, time: null };
    scene.add(remote.car.group);
    remotes.set(p.id, remote);
  });
  race = {
    laps, goAt: performance.now() + delay, me: createState(gridIndex, CARS[mine.car]), car, remotes,
    color: mine.color, time: null, sentFinish: false, endsAt: 0,
    accumulator: 0, lastSend: 0, lastHud: 0, count: 4, prev: null,
    camHeading: null,
  };
  race.prev = { x: race.me.x, z: race.me.z, heading: race.me.heading };
  keys.clear();
  tapped.clear();
  document.activeElement?.blur(); // so no button or list keeps the arrow keys
  show(null);
  $('hud').classList.remove('hidden');
}

function endRace() {
  if (!race) return;
  race.car.dispose();
  for (const r of race.remotes.values()) r.car.dispose();
  race = null;
  $('hud').classList.add('hidden');
  engineSound(0, false, false, false);
}

// Other players' cars are drawn slightly in the past and blended between updates.
// The delay grows on jittery internet connections and shrinks on good ones.
function receiveState({ id, s }) {
  const r = race?.remotes.get(id);
  if (!r) return;
  const [t, x, z, heading, speed, progress, boosting] = s;
  r.offset = Math.min(r.offset + 0.5, performance.now() - t); // fastest packet seen, slowly forgotten
  r.jitter = Math.max(performance.now() - t - r.offset, r.jitter * 0.98);
  r.samples.push({ t, x, z, heading, speed, progress, boosting });
  if (r.samples.length > 30) r.samples.shift();
}

function updateRemote(r, now, dt) {
  const s = r.samples;
  if (!s.length) return;
  const t = now - r.offset - Math.min(300, 60 + r.jitter);
  while (s.length > 2 && s[1].t <= t) s.shift();
  const a = s[0];
  const b = s[1] ?? a;
  // k above 1 guesses ahead for up to 200ms when packets are late.
  const k = b === a ? 1 : Math.max(0, Math.min((t - a.t) / (b.t - a.t), 1 + 200 / (b.t - a.t)));
  const x = a.x + (b.x - a.x) * k;
  const z = a.z + (b.z - a.z) * k;
  const turn = Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading));
  r.heading = a.heading + turn * k;
  r.vx = Math.sin(r.heading) * b.speed;
  r.vz = Math.cos(r.heading) * b.speed;
  r.x = x;
  r.z = z;
  r.progress = b.progress;
  r.car.group.position.set(x, 0, z);
  r.car.group.rotation.y = r.heading;
  r.car.animate(b.speed, 0, b.boosting === 1, dt);
}

const standings = () => [
  { id: myId, name: 'You', color: race.color, progress: race.me.progress, time: race.time },
  ...[...race.remotes.entries()].map(([id, r]) => ({ id, name: r.name, color: r.color, progress: r.progress, time: r.time })),
].sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity) || b.progress - a.progress);

function updateRace(now, dt) {
  const { me } = race;
  const racing = now >= race.goAt;

  const count = Math.max(0, Math.ceil((race.goAt - now) / 1000));
  if (count !== race.count && count <= 3) {
    race.count = count;
    beep(count ? 440 : 880, count ? 0.18 : 0.6);
  }

  const input = race.sentFinish
    ? { gas: false, brake: me.speed > 8, steer: 0, drift: false, nitro: false }
    : readInput();

  race.accumulator = Math.min(race.accumulator + dt, 0.1);
  while (race.accumulator >= STEP) {
    race.prev.x = me.x;
    race.prev.z = me.z;
    race.prev.heading = me.heading;
    if (racing) {
      step(me, input);
      collide(me, race.remotes.values());
    }
    race.accumulator -= STEP;
  }

  if (!race.sentFinish && racing && me.progress >= race.laps * LENGTH) {
    race.sentFinish = true;
    send({ type: 'finish', time: Math.round(now - race.goAt) });
    beep(660, 0.5);
  }

  // Blend between the last two physics steps so motion is smooth on any screen.
  const a = race.accumulator / STEP;
  const x = race.prev.x + (me.x - race.prev.x) * a;
  const z = race.prev.z + (me.z - race.prev.z) * a;
  const heading = race.prev.heading + (me.heading - race.prev.heading) * a;
  race.car.group.position.set(x, 0, z);
  race.car.group.rotation.y = heading;
  race.car.animate(me.speed, me.steer, me.boosting, dt);
  for (const r of race.remotes.values()) updateRemote(r, now, dt);

  // Chase camera
  race.camHeading ??= heading;
  const diff = Math.atan2(Math.sin(heading - race.camHeading), Math.cos(heading - race.camHeading));
  race.camHeading += diff * (1 - Math.exp(-6 * dt));
  const fx = Math.sin(race.camHeading);
  const fz = Math.cos(race.camHeading);
  const shake = me.boosting ? 0.06 : 0;
  camera.position.set(x - fx * 9.5 + (Math.random() - 0.5) * shake, 4 + (Math.random() - 0.5) * shake, z - fz * 9.5);
  camera.lookAt(x + fx * 6, 1.2, z + fz * 6);
  const fov = 65 + Math.min(Math.abs(me.speed) / 90, 1) * 14 + (me.boosting ? 9 : 0);
  camera.fov += (fov - camera.fov) * (1 - Math.exp(-5 * dt));
  camera.updateProjectionMatrix();

  engineSound(me.speed, input.gas, me.boosting, true);

  if (now - race.lastSend >= 33) {
    race.lastSend = now;
    send({ type: 'state', s: [now, me.x, me.z, me.heading, me.speed, me.progress, me.boosting ? 1 : 0] });
  }
  if (now - race.lastHud >= 80) {
    race.lastHud = now;
    updateHud(now);
  }
}

const ordinal = (n) => n + (['st', 'nd', 'rd'][n - 1] ?? 'th');

function updateHud(now) {
  const { me, laps } = race;
  const order = standings();
  const place = order.findIndex((p) => p.id === myId) + 1;
  $('position').textContent = `${ordinal(place)} / ${order.length}`;
  $('lap').textContent = `Lap ${Math.min(laps, Math.max(1, Math.floor(me.progress / LENGTH) + 1))} / ${laps}`;
  $('timer').textContent = formatTime(race.time ?? now - race.goAt);
  $('place').textContent = placeName(me.index);
  $('speed').textContent = Math.round(Math.abs(me.speed) * 3.6);
  $('nitro').firstElementChild.style.transform = `scaleX(${me.nitro})`;
  $('standings').replaceChildren(...order.map((p, i) => listItem(p.color, `${i + 1}. ${p.name}`)));

  let banner = '';
  const wait = race.goAt - now;
  const p = points[me.index];
  if (wait > 0) banner = wait > 3000 ? 'GET READY' : String(Math.ceil(wait / 1000));
  else if (wait > -900) banner = 'GO!';
  else if (race.sentFinish) {
    banner = `FINISHED ${ordinal(place)}`;
  } else if (Math.sin(me.heading) * p.tx + Math.cos(me.heading) * p.tz < -0.3 && me.speed > 5) banner = 'WRONG WAY';
  else if (race.endsAt) banner = '';
  $('banner').textContent = banner;
  if (race.endsAt && wait < -900) {
    $('timer').textContent += `  ·  race ends in ${Math.max(0, Math.ceil((race.endsAt - now) / 1000))}s`;
  }
  drawMinimap();
}

// ---------- minimap ----------
const mapCtx = $('minimap').getContext('2d');
const xs = points.map((p) => p.x);
const zs = points.map((p) => p.z);
const bounds = { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
const mapScale = 176 / Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ);
// Both axes are flipped so the map matches the view when heading up the start straight.
const mapX = (x) => 100 - (x - (bounds.minX + bounds.maxX) / 2) * mapScale;
const mapY = (z) => 100 - (z - (bounds.minZ + bounds.maxZ) / 2) * mapScale;

function drawMinimap() {
  mapCtx.clearRect(0, 0, 200, 200);
  mapCtx.beginPath();
  points.forEach((p, i) => (i % 8 ? null : mapCtx.lineTo(mapX(p.x), mapY(p.z))));
  mapCtx.closePath();
  mapCtx.strokeStyle = '#8b93c9';
  mapCtx.lineWidth = 5;
  mapCtx.stroke();
  const dot = (c, color, r) => {
    mapCtx.beginPath();
    mapCtx.arc(mapX(c.x), mapY(c.z), r, 0, Math.PI * 2);
    mapCtx.fillStyle = COLORS[color];
    mapCtx.fill();
  };
  for (const r of race.remotes.values()) dot(r, r.color, 4);
  dot(race.me, race.color, 6);
}

// ---------- main loop ----------
let last = performance.now();
let slowFrames = 0;
let frames = 0;
let orbit = 0;

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;

  // If the machine struggles, lower the resolution rather than stutter.
  if (!document.hidden && dt > 1 / 48) slowFrames++;
  if (++frames === 120) {
    if (slowFrames > 60 && pixelRatio > 0.6) {
      pixelRatio = Math.max(0.6, pixelRatio - 0.25);
      renderer.setPixelRatio(pixelRatio);
      resize();
    }
    frames = slowFrames = 0;
  }

  if (race) updateRace(now, dt);
  else {
    // Slow fly-around behind the menus.
    orbit = (orbit + dt * 18) % points.length;
    const a = points[Math.floor(orbit)];
    const b = points[(Math.floor(orbit) + 60) % points.length];
    camera.position.lerp(new THREE.Vector3(a.x, 22, a.z), 1 - Math.exp(-2 * dt));
    camera.lookAt(b.x, 0, b.z);
  }
  renderer.render(scene, camera);

  if ($('garage').offsetParent) {
    showCar.group.rotation.y += dt * 0.7;
    garage.render(garageScene, garageCamera);
  }
});

choose(myCar, myColor);
show('menu');

// Browsers pause drawing in hidden tabs; keep telling others where we are.
setInterval(() => {
  if (!race || !document.hidden) return;
  const { me } = race;
  send({ type: 'state', s: [performance.now(), me.x, me.z, me.heading, 0, me.progress, 0] });
}, 250);
