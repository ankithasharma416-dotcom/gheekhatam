import * as THREE from 'three';
import { points, places, placeName, LENGTH, SPACING } from './track.js';
import { buildWorld, environment, SUN_DIRECTION } from './world.js';
import { createCar, CARS, COLORS } from './car.js';
import { createState, step, collide, resetToTrack, STEP } from './physics.js';
import { initAudio, engineSound, beep, toggleMute } from './audio.js';

const $ = (id) => document.getElementById(id);

// ---------- rendering ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: true, powerPreference: 'high-performance' });
let pixelRatio = Math.min(devicePixelRatio, 1.5);
renderer.setPixelRatio(pixelRatio);
// Film-like colour response, soft shadows and sky reflections.
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, 1, 0.5, 2600);
const sun = buildWorld(scene);
scene.environment = environment(renderer);
scene.environmentIntensity = 0.85;

// Keep the sun's shadow box centred on whatever the camera is looking at.
function followSun(x, z) {
  sun.target.position.set(x, 0, z);
  sun.position.set(x, 0, z).addScaledVector(SUN_DIRECTION, 200);
}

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
garage.toneMapping = THREE.ACESFilmicToneMapping;
const garageScene = new THREE.Scene();
garageScene.environment = environment(garage);
garageScene.add(new THREE.HemisphereLight(0xffe6cc, 0x30303a, 0.8));
const lamp = new THREE.DirectionalLight(0xffd2a0, 2.4);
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
  followSun(x + fx * 20, z + fz * 20);
  const fov = 65 + Math.min(Math.abs(me.speed) / 90, 1) * 14 + (me.boosting ? 9 : 0);
  camera.fov += (fov - camera.fov) * (1 - Math.exp(-5 * dt));
  camera.updateProjectionMatrix();

  engineSound(me.speed, input.gas, me.boosting, true);
  drawMinimap(x, z, race.camHeading);
  drawSpeedo(me, dt);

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
  $('position').innerHTML = `${place}<small>/${order.length}</small>`;
  $('lap').innerHTML = `${Math.min(laps, Math.max(1, Math.floor(me.progress / LENGTH) + 1))}<small>/${laps}</small>`;
  $('timer').textContent = formatTime(race.time ?? now - race.goAt);
  const here = placeName(me.index);
  const next = nextPlace(me.index, here);
  $('place').textContent = here;
  $('nextPlace').textContent = next.name;
  const metres = next.gap * SPACING;
  $('nextDist').textContent = metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`;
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
  $('banner').classList.toggle('count', wait > 0 && wait <= 3000);
  $('notice').textContent = race.endsAt && wait < -900
    ? `Race ends in ${Math.max(0, Math.ceil((race.endsAt - now) / 1000))}s` : '';
  // Key hints fade out once the race is well under way.
  $('help').classList.toggle('faded', now - race.goAt > 12000);
}

// The next named stretch of road ahead, and how many samples away it starts.
function nextPlace(index, here) {
  let best = null;
  for (const p of places) {
    if (p.name === here) continue;
    const gap = (p.index - index + points.length) % points.length;
    if (!best || gap < best.gap) best = { name: p.name, gap };
  }
  return best;
}

// ---------- minimap: round, turning with the car ----------
const mapCtx = $('minimap').getContext('2d');
const MAP_SCALE = 0.22; // screen pixels per metre
const SEA_X = 415 * 1.3; // world x where the Arabian Sea begins (see world.js)

function drawMinimap(cx, cz, heading) {
  const g = mapCtx;
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const k = 2 * MAP_SCALE; // the canvas is drawn at twice its shown size
  // World → screen with the car's direction pointing up.
  const ta = -k * fz;
  const tb = -k * fx;
  const tc = k * fx;
  const td = -k * fz;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, 400, 400);
  g.save();
  g.beginPath();
  g.arc(200, 200, 194, 0, Math.PI * 2);
  g.clip();
  g.fillStyle = 'rgba(38, 40, 36, 0.86)';
  g.fillRect(0, 0, 400, 400);
  g.setTransform(ta, tb, tc, td, 200 - (ta * cx + tc * cz), 200 - (tb * cx + td * cz));
  g.fillStyle = '#6b604c';
  g.fillRect(SEA_X - 48, -5000, 48, 10000);
  g.fillStyle = '#2b5872';
  g.fillRect(SEA_X, -5000, 5000, 10000);
  g.fillRect(-(-235 + 42) * 1.3, -520 * 1.3, 84 * 1.3, 1080 * 1.3); // Gurupura river
  g.beginPath();
  for (let i = 0; i < points.length; i += 4) g.lineTo(points[i].x, points[i].z);
  g.closePath();
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(0,0,0,0.55)';
  g.lineWidth = 9 / MAP_SCALE;
  g.stroke();
  g.strokeStyle = '#f29a2e';
  g.lineWidth = 5 / MAP_SCALE;
  g.stroke();
  for (const r of race.remotes.values()) {
    g.beginPath();
    g.arc(r.x, r.z, 5 / MAP_SCALE, 0, Math.PI * 2);
    g.fillStyle = COLORS[r.color];
    g.fill();
    g.lineWidth = 1.5 / MAP_SCALE;
    g.strokeStyle = '#fff';
    g.stroke();
  }
  g.restore();
  g.setTransform(2, 0, 0, 2, 0, 0);
  // Rim, north marker and the player's arrow.
  g.beginPath();
  g.arc(100, 100, 97, 0, Math.PI * 2);
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.lineWidth = 1.5;
  g.stroke();
  const nx = 100 + fx * 86;
  const ny = 100 - fz * 86;
  g.beginPath();
  g.arc(nx, ny, 9, 0, Math.PI * 2);
  g.fillStyle = 'rgba(15,15,17,0.9)';
  g.fill();
  g.fillStyle = '#fff';
  g.font = '700 11px Bahnschrift, "Segoe UI", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('N', nx, ny + 0.5);
  g.beginPath();
  g.moveTo(100, 89); g.lineTo(108, 109); g.lineTo(100, 104); g.lineTo(92, 109);
  g.closePath();
  g.shadowColor = 'rgba(0,0,0,0.6)';
  g.shadowBlur = 4;
  g.fillStyle = '#fff';
  g.fill();
  g.shadowBlur = 0;
}

// ---------- speedometer dial ----------
const dial = $('speedo').getContext('2d');
const DIAL_START = Math.PI * 0.75;
const DIAL_SWEEP = Math.PI * 1.5;
let shownRpm = 1;

function drawSpeedo(me, dt) {
  const g = dial;
  const v = Math.abs(me.speed);
  // Same fake five-speed gearbox as the engine sound.
  const s = Math.min(v / 90, 1) * 5;
  const gearIndex = Math.min(Math.floor(s), 4);
  const reverse = me.speed < -0.5;
  const rpm = reverse ? 1.2 + Math.min(v / 14, 1) * 4 : v < 0.5 ? 1 : 1.3 + (s - gearIndex) * 5.6;
  shownRpm += (rpm - shownRpm) * Math.min(1, dt * 12);
  const gear = reverse ? 'R' : String(gearIndex + 1);

  g.setTransform(2, 0, 0, 2, 0, 0);
  g.clearRect(0, 0, 240, 240);
  const cx = 120;
  const cy = 120;
  const R = 96;
  const back = g.createRadialGradient(cx, cy, 20, cx, cy, R + 14);
  back.addColorStop(0, 'rgba(12,12,14,0.55)');
  back.addColorStop(1, 'rgba(12,12,14,0.15)');
  g.fillStyle = back;
  g.beginPath();
  g.arc(cx, cy, R + 14, 0, Math.PI * 2);
  g.fill();

  // Rev band, then ticks and numbers 0-8 (x1000 rpm), red from 7.
  g.lineCap = 'round';
  g.beginPath();
  g.arc(cx, cy, R + 4, DIAL_START, DIAL_START + DIAL_SWEEP * Math.min(shownRpm / 8, 1));
  g.strokeStyle = shownRpm > 7 ? '#ff4b3e' : '#f29a2e';
  g.lineWidth = 4;
  g.stroke();
  g.lineCap = 'butt';
  g.font = '600 15px Bahnschrift, "Segoe UI", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i <= 16; i++) {
    const a = DIAL_START + (DIAL_SWEEP * i) / 16;
    const major = i % 2 === 0;
    const red = i >= 14;
    const inner = R - (major ? 13 : 7);
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
    g.strokeStyle = red ? '#ff4b3e' : 'rgba(255,255,255,0.85)';
    g.lineWidth = major ? 2.5 : 1.2;
    g.stroke();
    if (major) {
      g.fillStyle = red ? '#ff4b3e' : '#f2f2f2';
      g.fillText(String(i / 2), cx + Math.cos(a) * (R - 26), cy + Math.sin(a) * (R - 26));
    }
  }

  // Nitro as a thin inner arc.
  g.beginPath();
  g.arc(cx, cy, R - 40, DIAL_START, DIAL_START + DIAL_SWEEP);
  g.strokeStyle = 'rgba(255,255,255,0.12)';
  g.lineWidth = 3;
  g.stroke();
  g.beginPath();
  g.arc(cx, cy, R - 40, DIAL_START, DIAL_START + DIAL_SWEEP * me.nitro);
  g.strokeStyle = me.boosting ? '#7fe8ff' : '#2bb8e8';
  g.stroke();

  // Gear box, speed and unit.
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 1.5;
  g.strokeRect(cx - 11, cy - 54, 22, 22);
  g.fillStyle = '#fff';
  g.font = '700 15px Bahnschrift, "Segoe UI", sans-serif';
  g.fillText(gear, cx, cy - 42.5);
  g.font = '300 58px Bahnschrift, "Segoe UI", sans-serif';
  g.fillText(String(Math.round(v * 3.6)), cx, cy + 2);
  g.font = '600 12px Bahnschrift, "Segoe UI", sans-serif';
  g.fillText('KM/H', cx, cy + 36);
  g.fillStyle = me.boosting ? '#7fe8ff' : 'rgba(255,255,255,0.6)';
  g.font = '600 11px Bahnschrift, "Segoe UI", sans-serif';
  g.fillText('NITRO', cx, cy + 80);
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
    // Low, drone-like glide along the road behind the menus.
    orbit = (orbit + dt * 7) % points.length;
    const a = points[Math.floor(orbit)];
    const b = points[(Math.floor(orbit) + 45) % points.length];
    camera.position.lerp(new THREE.Vector3(a.x + a.nx * 5, 5.5, a.z + a.nz * 5), 1 - Math.exp(-2 * dt));
    camera.lookAt(b.x, 2, b.z);
    followSun(camera.position.x, camera.position.z);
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
