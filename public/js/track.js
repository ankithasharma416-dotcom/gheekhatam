// "Mangaluru Circuit": a compressed loop through real Mangalore places.
// The order and rough directions follow the city; distances are squeezed to make a good lap.
import * as THREE from 'three';

export const HALF_WIDTH = 11;
export const SCALE = 1.3;
const SAMPLES = 2000;

// Map positions are (east, north). In the 3D world +z is north and -x is east.
export const toWorld = (east, north) => ({ x: -east * SCALE, z: north * SCALE });

const ROUTE = [
  [0, 0, 'Hampankatta · Clock Tower'], [0, 160, 'PVS Circle'], [15, 310, 'Lalbagh'],
  [110, 420, 'KPT'], [260, 430, 'Kadri'], [340, 540, 'Nanthoor'], [270, 660, 'Kottara'],
  [100, 710, 'Kuloor'], [-140, 725, 'Panambur Port'], [-330, 640, 'Panambur Beach'],
  [-365, 460, 'Panambur Beach'], [-345, 290, 'Tannirbhavi'], [-370, 130, 'Sultan Battery'],
  [-325, 10, 'Gurupura River Bridge'], [-225, -65, 'Gurupura River Bridge'], [-130, -130, 'Bunder · Old Port'],
  [-60, -230, 'Mangaladevi'], [5, -140, 'Town Hall'],
];

const curve = new THREE.CatmullRomCurve3(
  ROUTE.map(([e, n]) => { const p = toWorld(e, n); return new THREE.Vector3(p.x, 0, p.z); }),
  true, 'centripetal',
);
curve.arcLengthDivisions = 2000;

export const LENGTH = curve.getLength();
export const SPACING = LENGTH / SAMPLES;

// Evenly spaced points with direction (tx,tz) and left normal (nx,nz).
export const points = Array.from({ length: SAMPLES }, (_, i) => {
  const p = curve.getPointAt(i / SAMPLES);
  const t = curve.getTangentAt(i / SAMPLES);
  return { x: p.x, z: p.z, tx: t.x, tz: t.z, nx: t.z, nz: -t.x };
});

export const wrap = (i) => ((i % SAMPLES) + SAMPLES) % SAMPLES;

// Closest sample to (x,z), searching near the previous index (or everywhere if none).
export function nearest(x, z, hint) {
  const from = hint === undefined ? 0 : hint - 30;
  const to = hint === undefined ? SAMPLES : hint + 30;
  let best = 0;
  let bestDist = Infinity;
  for (let i = from; i < to; i++) {
    const p = points[wrap(i)];
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < bestDist) { bestDist = d; best = wrap(i); }
  }
  return best;
}

// Where each named stretch begins, as a sample index.
export const places = ROUTE.map(([e, n, name]) => {
  const p = toWorld(e, n);
  return { name, index: nearest(p.x, p.z) };
});

// Name of the closest place on the route.
export function placeName(index) {
  let best = places[0];
  let gap = Infinity;
  for (const place of places) {
    const d = Math.abs(place.index - index);
    const around = Math.min(d, SAMPLES - d);
    if (around < gap) { gap = around; best = place; }
  }
  return best.name;
}
