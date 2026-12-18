// Mangalore at golden hour: sea, river, laterite walls, tiled roofs, palms and landmarks.
// Everything is built from code. Repeated things are instanced to stay fast.
import * as THREE from 'three';
import { points, places, wrap, toWorld, SCALE, SPACING, HALF_WIDTH as W } from './track.js';

const SAMPLES = points.length;
const SEA_EDGE = -415; // east coordinate where the Arabian Sea begins
const RIVER = { east: -235, half: 42, from: -520, to: 560 };

// Seeded random so every player sees the same city.
let seed = 11;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = (list) => list[Math.floor(random() * list.length)];

const materials = new Map();
const lambert = (color) => {
  if (!materials.has(color)) materials.set(color, new THREE.MeshLambertMaterial({ color }));
  return materials.get(color);
};
const flat = (color) => new THREE.MeshBasicMaterial({ color });

const unitBox = new THREE.BoxGeometry(1, 1, 1);

function box(parent, color, w, h, d, x, y, z, ry = 0) {
  const m = new THREE.Mesh(unitBox, lambert(color));
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  parent.add(m);
  return m;
}

function shape(parent, geo, color, x, y, z) {
  const m = new THREE.Mesh(geo, lambert(color));
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

function canvasTexture(width, height, draw) {
  const c = document.createElement('canvas');
  c.width = width; c.height = height;
  draw(c.getContext('2d'));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function sign(text, width, background = '#0b6b3a') {
  const tex = canvasTexture(512, 96, (g) => {
    g.fillStyle = background;
    g.fillRect(0, 0, 512, 96);
    g.strokeStyle = '#fff';
    g.lineWidth = 6;
    g.strokeRect(6, 6, 500, 84);
    g.fillStyle = '#fff';
    g.font = 'bold 46px Segoe UI, Nirmala UI, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 256, 50, 470);
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(width, width * 96 / 512), new THREE.MeshBasicMaterial({ map: tex }));
}

function instanced(scene, geo, mat, items) {
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const o = new THREE.Object3D();
  o.rotation.order = 'YXZ';
  items.forEach((it, i) => {
    o.position.set(it.x, it.y, it.z);
    o.rotation.set(it.rx ?? 0, it.ry ?? 0, 0);
    o.scale.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    if (it.color !== undefined) mesh.setColorAt(i, new THREE.Color(it.color));
  });
  mesh.computeBoundingSphere();
  scene.add(mesh);
  return mesh;
}

// Flat strip following the track between two sideways offsets.
function ribbon(scene, a, b, y, color, stepFilter) {
  const pos = [];
  for (let i = 0; i < SAMPLES; i++) {
    if (stepFilter && !stepFilter(i)) continue;
    const p = points[i];
    const q = points[wrap(i + 1)];
    const v = (s, off) => [s.x + s.nx * off, y, s.z + s.nz * off];
    pos.push(...v(p, a), ...v(q, a), ...v(p, b), ...v(p, b), ...v(q, a), ...v(q, b));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  scene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })));
}

// Flat rectangle given in map coordinates.
function area(scene, color, east0, east1, north0, north1, y) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry((east1 - east0) * SCALE, (north1 - north0) * SCALE), flat(color));
  m.rotation.x = -Math.PI / 2;
  const c = toWorld((east0 + east1) / 2, (north0 + north1) / 2);
  m.position.set(c.x, y, c.z);
  scene.add(m);
}

// Map coordinate of a world position.
const eastOf = (x) => -x / SCALE;
const northOf = (z) => z / SCALE;
const inRiver = (x, z) => Math.abs(eastOf(x) - RIVER.east) < RIVER.half && northOf(z) > RIVER.from && northOf(z) < RIVER.to;
const onBeachOrSea = (x) => eastOf(x) < -378;

// Is (x,z) at least `margin` away from every part of the road?
const clearOfRoad = (x, z, margin) => {
  for (let i = 0; i < SAMPLES; i += 4) {
    const p = points[i];
    if ((p.x - x) ** 2 + (p.z - z) ** 2 < margin ** 2) return false;
  }
  return true;
};

// A spot beside the road: `off` metres to the left (positive) or right (negative).
const beside = (index, off) => {
  const p = points[wrap(index)];
  return { x: p.x + p.nx * off, z: p.z + p.nz * off, ry: Math.atan2(p.tx, p.tz) };
};
const placeAt = (name) => places.find((p) => p.name === name).index;

// ---------- sky, ground and water ----------
function sky(scene) {
  scene.background = canvasTexture(4, 512, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#27477f');
    grad.addColorStop(0.3, '#7d79ab');
    grad.addColorStop(0.46, '#ffb877');
    grad.addColorStop(1, '#ffd9a0');
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 512);
  });
  scene.fog = new THREE.Fog(0xf0b487, 220, 800);
  scene.add(new THREE.HemisphereLight(0xfff0dd, 0x55603a, 1.9));
  const sun = new THREE.DirectionalLight(0xffb366, 1.9);
  sun.position.set(300, 120, 60); // low in the west, over the sea
  scene.add(sun);
}

function land(scene) {
  area(scene, 0x5e7a35, SEA_EDGE, 900, -900, 1300, -0.12);
  area(scene, 0xd9bd85, SEA_EDGE, -378, -900, 1300, -0.09); // beach
  area(scene, 0x2c6f8e, -1500, SEA_EDGE, -900, 1300, -0.1); // Arabian Sea
  area(scene, 0xffe2c0, SEA_EDGE - 3, SEA_EDGE, -900, 1300, -0.07); // surf
  area(scene, 0x3c7f8c, RIVER.east - RIVER.half, RIVER.east + RIVER.half, RIVER.from, RIVER.to, -0.06);
}

// ---------- road ----------
function road(scene) {
  ribbon(scene, -W - 2.5, W + 2.5, -0.02, 0xa65a3a); // red laterite soil shoulders
  ribbon(scene, -W, W, 0, 0x45454c);
  ribbon(scene, -0.35, -0.12, 0.02, 0xf2c230);
  ribbon(scene, 0.12, 0.35, 0.02, 0xf2c230);
  for (const side of [-1, 1]) {
    ribbon(scene, side * (W - 0.9), side * (W - 0.6), 0.02, 0xe8e8e8);
    ribbon(scene, side * (W / 2 - 0.15), side * (W / 2 + 0.15), 0.02, 0xd8d8d8, (i) => i % 10 < 5);
  }

  // Black-and-yellow kerbs; railings on the bridge.
  const kerbs = [];
  const rails = [];
  for (let i = 0; i < SAMPLES; i += 2) {
    for (const side of [-1, 1]) {
      const at = beside(i, side * (W + 0.5));
      const bridge = inRiver(points[i].x, points[i].z);
      kerbs.push({ x: at.x, y: 0.3, z: at.z, ry: at.ry, color: (i / 2) % 2 ? 0xf2c230 : 0x202020 });
      if (bridge) rails.push({ x: at.x, y: 1.3, z: at.z, ry: at.ry });
    }
  }
  instanced(scene, new THREE.BoxGeometry(0.6, 0.6, SPACING * 2.1), new THREE.MeshLambertMaterial(), kerbs);
  instanced(scene, new THREE.BoxGeometry(0.4, 0.5, SPACING * 2.1), lambert(0xe9e4d8), rails);

  // Electric poles
  const poles = [];
  const arms = [];
  for (let i = 25; i < SAMPLES; i += 30) {
    const at = beside(i, (i % 60 < 30 ? 1 : -1) * (W + 4));
    if (inRiver(at.x, at.z)) continue;
    poles.push({ x: at.x, y: 4.5, z: at.z });
    arms.push({ x: at.x, y: 8.6, z: at.z, ry: at.ry });
  }
  instanced(scene, new THREE.CylinderGeometry(0.14, 0.2, 9, 6), lambert(0x8b8b86), poles);
  instanced(scene, new THREE.BoxGeometry(2.4, 0.12, 0.12), lambert(0x555550), arms);
}

// ---------- houses, shops, palms ----------
function houses(scene, reserved) {
  const walls = [];
  const roofs = [];
  const flats = [];
  const tops = [];
  const taken = [...reserved]; // landmarks keep their space
  const free = (x, z, r) => !inRiver(x, z) && eastOf(x) > -376 && clearOfRoad(x, z, W + 5 + r)
    && taken.every((t) => (t.x - x) ** 2 + (t.z - z) ** 2 > (t.r + r) ** 2);

  for (let n = 0; n < 6000 && taken.length < 520 + reserved.length; n++) {
    const i = Math.floor(random() * SAMPLES);
    const at = beside(i, (random() < 0.5 ? -1 : 1) * (W + 9 + random() * random() * 75));
    const cityCentre = Math.hypot(eastOf(at.x), northOf(at.z) - 120) < 190;
    const tall = cityCentre && random() < 0.55;
    const w = tall ? 9 + random() * 7 : 6 + random() * 5;
    const d = tall ? 9 + random() * 6 : 5 + random() * 4;
    const r = Math.hypot(w, d) / 2 + 1;
    if (!free(at.x, at.z, r)) continue;
    taken.push({ x: at.x, z: at.z, r });
    if (tall) {
      const h = 12 + random() * 20;
      flats.push({ x: at.x, y: h / 2, z: at.z, ry: at.ry, sx: w, sy: h, sz: d, color: pick([0xf4ead2, 0xd9e6ea, 0xf0c9a8, 0xcfe3c4, 0xffffff]) });
      tops.push({ x: at.x, y: h + 0.3, z: at.z, ry: at.ry, sx: w + 0.6, sy: 0.6, sz: d + 0.6 });
    } else {
      const h = 3 + random() * 2.5;
      walls.push({ x: at.x, y: h / 2, z: at.z, ry: at.ry, sx: w, sy: h, sz: d, color: pick([0xfff3dc, 0xbfe0e8, 0xf6d58e, 0xd8efd0, 0xf3b9a0]) });
      roofs.push({ x: at.x, y: h + 1.2, z: at.z, ry: at.ry, sx: w * 1.2, sy: 2.4, sz: d * 1.25 });
    }
  }

  // Sloping Mangalore-tile roof: a prism with its ridge along x.
  const roofShape = new THREE.Shape([new THREE.Vector2(-0.5, -0.5), new THREE.Vector2(0.5, -0.5), new THREE.Vector2(0, 0.5)]);
  const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5).rotateY(Math.PI / 2);
  const windows = canvasTexture(64, 128, (g) => {
    g.fillStyle = '#f5f2ea';
    g.fillRect(0, 0, 64, 128);
    g.fillStyle = '#3b5568';
    for (let y = 8; y < 128; y += 20) for (let x = 6; x < 64; x += 20) g.fillRect(x, y, 12, 11);
  });
  instanced(scene, unitBox, new THREE.MeshLambertMaterial(), walls);
  instanced(scene, roofGeo, lambert(0xb4472e), roofs);
  instanced(scene, unitBox, new THREE.MeshLambertMaterial({ map: windows }), flats);
  instanced(scene, unitBox, lambert(0x9a8f80), tops);

  // Laterite compound walls along the roadside
  const blocks = [];
  for (let i = 0; i < SAMPLES; i += 6) {
    for (const side of [-1, 1]) {
      if (Math.floor(i / 60 + side) % 3) continue;
      const at = beside(i, side * (W + 5.5));
      if (!inRiver(at.x, at.z) && eastOf(at.x) > -376 && clearOfRoad(at.x, at.z, W + 4.5)) blocks.push({ x: at.x, y: 0.8, z: at.z, ry: at.ry });
    }
  }
  instanced(scene, new THREE.BoxGeometry(0.6, 1.6, SPACING * 5.6), lambert(0x9c4a2f), blocks);
  return taken;
}

function palms(scene, taken) {
  const trunks = [];
  const leaves = [];
  for (let n = 0; n < 9000 && trunks.length < 750; n++) {
    const i = Math.floor(random() * SAMPLES);
    const at = beside(i, (random() < 0.5 ? -1 : 1) * (W + 6.5 + random() * random() * 90));
    if (inRiver(at.x, at.z) || eastOf(at.x) < SEA_EDGE + 6 || !clearOfRoad(at.x, at.z, W + 6)) continue;
    if (taken.some((t) => (t.x - at.x) ** 2 + (t.z - at.z) ** 2 < t.r ** 2)) continue;
    const h = 7 + random() * 6;
    trunks.push({ x: at.x, y: h / 2, z: at.z, sy: h });
    const turn = random() * 6;
    for (let l = 0; l < 7; l++) leaves.push({ x: at.x, y: h, z: at.z, ry: turn + (l * Math.PI * 2) / 7, rx: random() * 0.25 - 0.05 });
  }
  // A drooping frond: a narrow pointed blade that bends down at the tip.
  const frond = new THREE.BufferGeometry();
  const tri = [0, 0, 0, -0.7, 0.4, 2, 0.7, 0.4, 2, -0.7, 0.4, 2, 0, -1.2, 4.6, 0.7, 0.4, 2];
  frond.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3));
  frond.computeVertexNormals();
  instanced(scene, new THREE.CylinderGeometry(0.18, 0.32, 1, 6), lambert(0x7a6248), trunks);
  instanced(scene, frond, new THREE.MeshLambertMaterial({ color: 0x3f8a32, emissive: 0x16330f, side: THREE.DoubleSide }), leaves);
}

// ---------- landmarks ----------
function landmark(scene, x, z, ry = 0) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  scene.add(g);
  return g;
}

// A spot beside a named stretch, moved outward until it is clear of every part of the road.
function spot(name, side, radius, shift = 0) {
  const index = placeAt(name) + shift;
  for (let off = W + radius + 3; off < W + radius + 120; off += 3) {
    const at = beside(index, side * off);
    if (clearOfRoad(at.x, at.z, W + radius + 1) && !inRiver(at.x, at.z)) return { ...at, face: at.ry - side * Math.PI / 2 };
  }
  const at = beside(index, side * (W + radius + 3));
  return { ...at, face: at.ry - side * Math.PI / 2 };
}

function nameBoard(g, text, width, y, z = 0) {
  const s = sign(text, width, '#7a2233');
  s.position.set(0, y, z);
  g.add(s);
}

function clockTower(scene) {
  const at = spot('Hampankatta · Clock Tower', 1, 6, 30);
  const g = landmark(scene, at.x, at.z, at.face);
  box(g, 0xa85038, 8, 2, 8, 0, 1, 0);
  box(g, 0xf1e3c6, 5, 20, 5, 0, 12, 0);
  box(g, 0xa85038, 6.4, 5, 6.4, 0, 24.5, 0);
  shape(g, new THREE.ConeGeometry(5, 5, 4).rotateY(Math.PI / 4), 0xa85038, 0, 29.5, 0);
  const face = canvasTexture(128, 128, (c) => {
    c.fillStyle = '#fff'; c.beginPath(); c.arc(64, 64, 60, 0, 7); c.fill();
    c.strokeStyle = '#222'; c.lineWidth = 8; c.stroke();
    c.beginPath(); c.moveTo(64, 20); c.lineTo(64, 64); c.lineTo(96, 76); c.stroke();
  });
  const dial = new THREE.PlaneGeometry(3.8, 3.8);
  const mat = new THREE.MeshBasicMaterial({ map: face, transparent: true });
  for (let k = 0; k < 4; k++) {
    const d = new THREE.Mesh(dial, mat);
    d.position.set(Math.sin(k * Math.PI / 2) * 3.25, 24.5, Math.cos(k * Math.PI / 2) * 3.25);
    d.rotation.y = k * Math.PI / 2;
    g.add(d);
  }
  nameBoard(g, 'Clock Tower', 7, 5, 4.1);
}

function kadriTemple(scene) {
  const at = spot('Kadri', 1, 14);
  const g = landmark(scene, at.x, at.z, at.face);
  box(g, 0xf4ead2, 18, 6, 14, 0, 3, 0);
  [[21, 8], [15, 11], [9, 14]].forEach(([w, y]) =>
    shape(g, new THREE.ConeGeometry(w / 1.35, 3.2, 4).rotateY(Math.PI / 4), 0x9b3b26, 0, y - 0.4, 0));
  shape(g, new THREE.SphereGeometry(0.8, 8, 6), 0xf2b630, 0, 15.6, 0);
  box(g, 0xf2b630, 0.5, 14, 0.5, 0, 7, 11);
  nameBoard(g, 'Kadri Manjunatha Temple', 14, 4, 7.1);
}

function kudroliTemple(scene) {
  const at = spot('Bunder · Old Port', -1, 16, -40);
  const g = landmark(scene, at.x, at.z, at.face);
  const colors = [0xfff6e0, 0xf2b630];
  for (let k = 0; k < 7; k++) box(g, colors[k % 2], 16 - k * 1.8, 2.6, 9 - k * 0.8, 0, 1.3 + k * 2.6, 0);
  for (const x of [-1.6, 0, 1.6]) shape(g, new THREE.ConeGeometry(0.6, 2.4, 8), 0xf2b630, x, 19.4, 0);
  box(g, 0x6b2b1b, 4, 5, 0.4, 0, 2.5, 4.6);
  nameBoard(g, 'Kudroli Gokarnanatha', 12, 7, 5.1);
}

function chapel(scene) {
  const at = spot('PVS Circle', -1, 14);
  const g = landmark(scene, at.x, at.z, at.face);
  box(g, 0xf6efe2, 22, 12, 10, 0, 6, 0);
  box(g, 0xb4472e, 23, 1, 11, 0, 12.5, 0);
  for (const x of [-9, 9]) {
    box(g, 0xf6efe2, 5, 18, 5, x, 9, 2);
    shape(g, new THREE.ConeGeometry(3.4, 6, 4).rotateY(Math.PI / 4), 0xb4472e, x, 21, 2);
  }
  for (let x = -5; x <= 5; x += 2.5) box(g, 0x7a3b2a, 1.2, 4, 0.2, x, 3, 5.1);
  nameBoard(g, 'St Aloysius Chapel', 11, 9, 5.2);
}

function sultanBattery(scene) {
  const at = spot('Sultan Battery', -1, 7);
  const g = landmark(scene, at.x, at.z, at.face);
  shape(g, new THREE.CylinderGeometry(5.5, 6.5, 9, 16), 0x2f2d2b, 0, 4.5, 0);
  shape(g, new THREE.CylinderGeometry(6.2, 6.2, 1.2, 16), 0x3d3a36, 0, 9.6, 0);
  for (let k = 0; k < 12; k++) box(g, 0x2f2d2b, 1.4, 1.4, 0.9, Math.sin(k / 12 * 6.283) * 5.8, 10.8, Math.cos(k / 12 * 6.283) * 5.8, k / 12 * 6.283);
  nameBoard(g, 'Sultan Battery', 8, 5, 6.6);
}

function townHall(scene) {
  const at = spot('Town Hall', -1, 14);
  const g = landmark(scene, at.x, at.z, at.face);
  box(g, 0xf0d9a8, 24, 9, 10, 0, 4.5, 0);
  box(g, 0xb4472e, 26, 1.4, 12, 0, 9.6, 0);
  for (let x = -10; x <= 10; x += 4) box(g, 0xffffff, 0.8, 8, 0.8, x, 4, 6);
  box(g, 0xffffff, 23, 0.8, 2.4, 0, 8.4, 5.8);
  nameBoard(g, 'Town Hall', 9, 11.6, 6);
}

// Container cranes and stacked boxes at New Mangalore Port.
function port(scene) {
  for (const shift of [-55, 15, 70]) {
    const at = spot('Panambur Port', -1, 22, shift);
    const g = landmark(scene, at.x, at.z, at.face);
    for (const x of [-7, 7]) box(g, 0xd9472b, 1.2, 28, 1.2, x, 14, -4);
    box(g, 0xd9472b, 18, 1.6, 2, 0, 28, -4);
    box(g, 0xd9472b, 1.4, 1.4, 26, 0, 29.6, 5);
    box(g, 0x333333, 0.2, 14, 0.2, 0, 22, 15);
    for (let k = 0; k < 9; k++) {
      box(g, pick([0x2d6cb5, 0xc9492f, 0x3f8a58, 0xd8a12c]), 6, 2.6, 2.8, -7 + (k % 3) * 7, 1.3 + Math.floor(k / 3) * 2.7, 4);
    }
  }
}

function beach(scene) {
  const start = placeAt('Panambur Beach') - 60;
  for (let k = 0; k < 16; k++) {
    const p = points[wrap(start + k * 14)];
    const x = -SCALE * (-392 - random() * 14);
    const g = landmark(scene, x, p.z, random() * 6);
    box(g, 0x8b6a48, 0.18, 2.6, 0.18, 0, 1.3, 0);
    shape(g, new THREE.ConeGeometry(2.6, 1.2, 8), pick([0xe8483f, 0xf2c230, 0x2bb8ff, 0xff7ab0]), 0, 3, 0);
  }
  // Kites and fishing boats
  for (let k = 0; k < 9; k++) {
    const kite = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6).rotateZ(Math.PI / 4), new THREE.MeshBasicMaterial({ color: pick([0xff3b4e, 0x41e07a, 0xffd23f, 0xb85cff]), side: THREE.DoubleSide }));
    kite.position.set(-SCALE * (-400 - random() * 40), 16 + random() * 14, SCALE * (380 + random() * 320));
    kite.rotation.y = Math.PI / 2;
    scene.add(kite);
    const boat = landmark(scene, -SCALE * (-445 - random() * 140), SCALE * (-100 + random() * 800), random() * 6);
    box(boat, pick([0x2d6cb5, 0x9c4a2f, 0x2f7d5c]), 2.6, 1.2, 8, 0, 0.6, 0);
    box(boat, 0xf4ead2, 1.8, 1.4, 2, 0, 1.9, -1.6);
  }
}

// Parked autos and city buses give the streets their Kudla feel.
function traffic(scene) {
  const wheel = new THREE.CylinderGeometry(0.4, 0.4, 0.3, 10).rotateZ(Math.PI / 2);
  for (let i = 90; i < SAMPLES; i += 105) {
    const at = beside(i, (i % 2 ? 1 : -1) * (W + 3));
    if (inRiver(at.x, at.z) || onBeachOrSea(at.x) || !clearOfRoad(at.x, at.z, W + 2.4)) continue;
    const g = landmark(scene, at.x, at.z, at.ry);
    const bus = i % 3 === 0;
    if (bus) {
      box(g, 0x2f62b8, 2.6, 2.2, 9, 0, 1.7, 0);
      box(g, 0x1c2430, 2.66, 0.9, 8.4, 0, 2.3, 0);
      box(g, 0xf2f2f2, 2.6, 0.5, 9, 0, 3.05, 0);
    } else {
      box(g, 0x1d1d1d, 1.6, 0.8, 2.4, 0, 0.8, 0);
      box(g, 0xf2c230, 1.65, 0.3, 2.45, 0, 1.3, 0);
      box(g, 0x1d1d1d, 0.1, 0.8, 0.1, -0.7, 1.8, 0.9);
      box(g, 0x1d1d1d, 0.1, 0.8, 0.1, 0.7, 1.8, 0.9);
      box(g, 0x1d1d1d, 1.6, 0.9, 0.2, 0, 1.8, -1.1);
      box(g, 0xf2c230, 1.75, 0.25, 2.5, 0, 2.3, 0);
    }
    for (const x of [-1, 1]) for (const z of bus ? [-3, 3] : [-0.8, 0.8]) shape(g, wheel, 0x111111, x * (bus ? 1.2 : 0.8), 0.4, z);
  }
}

// Green road signs over the track, and the start arch.
function gantries(scene) {
  const seen = new Set();
  for (const place of places) {
    if (seen.has(place.name)) continue;
    seen.add(place.name);
    const start = place.index === places[0].index;
    const at = beside(place.index, 0);
    const g = landmark(scene, at.x, at.z, at.ry);
    for (const side of [-1, 1]) box(g, start ? 0xf2b630 : 0x9aa0a6, 0.6, 12, 0.6, side * (W + 1.4), 6, 0);
    box(g, start ? 0xf2b630 : 0x9aa0a6, W * 2 + 3, 0.5, 0.5, 0, 12, 0);
    const board = sign(start ? 'ಮಂಗಳೂರು · START / FINISH' : place.name, start ? 20 : 14, start ? '#a3262f' : '#0b6b3a');
    board.position.set(0, 11.6, -0.4);
    board.rotation.y = Math.PI; // face oncoming drivers
    g.add(board);
    if (start) {
      const chequer = canvasTexture(256, 32, (c) => {
        for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) {
          c.fillStyle = (i + j) % 2 ? '#fff' : '#111';
          c.fillRect(i * 16, j * 16, 16, 16);
        }
      });
      const line = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, 2.8), new THREE.MeshBasicMaterial({ map: chequer }));
      line.rotation.x = -Math.PI / 2;
      line.position.y = 0.05;
      g.add(line);
    }
  }
}

export function buildWorld(scene) {
  sky(scene);
  land(scene);
  road(scene);
  // Landmarks first, so houses and palms can keep out of their way.
  const before = scene.children.length;
  clockTower(scene);
  kadriTemple(scene);
  kudroliTemple(scene);
  chapel(scene);
  sultanBattery(scene);
  townHall(scene);
  port(scene);
  const reserved = scene.children.slice(before).map((g) => ({ x: g.position.x, z: g.position.z, r: 17 }));
  const taken = houses(scene, reserved);
  palms(scene, taken);
  beach(scene);
  traffic(scene);
  gantries(scene);
}
