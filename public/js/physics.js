// Arcade driving model, run at a fixed 120 steps per second.
import { points, nearest, wrap, SPACING, HALF_WIDTH } from './track.js';

export const STEP = 1 / 120;
const TOP_SPEED = 68;
const NITRO_SPEED = 90;
const WALL = HALF_WIDTH - 0.9;

const STOCK = { top: 1, accel: 1, grip: 1 };

export function createState(gridIndex, spec = STOCK) {
  // Two-wide grid just behind the start line.
  const back = 6 + Math.floor(gridIndex / 2) * 7 + (gridIndex % 2) * 2.5;
  const index = wrap(-Math.round(back / SPACING));
  const p = points[index];
  const side = gridIndex % 2 ? -4.5 : 4.5;
  return {
    x: p.x + p.nx * side,
    z: p.z + p.nz * side,
    heading: Math.atan2(p.tx, p.tz),
    vx: 0, vz: 0,
    speed: 0, steer: 0,
    nitro: 0.5, boosting: false,
    spec,
    index,
    progress: -back, // metres driven past the start line
  };
}

export function step(car, input, dt = STEP) {
  car.steer += (input.steer - car.steer) * Math.min(1, dt * 9);

  let fx = Math.sin(car.heading);
  let fz = Math.cos(car.heading);
  const forward = car.vx * fx + car.vz * fz;

  // Turning: needs some speed, gets calmer when very fast.
  const grab = Math.min(Math.abs(forward) / 14, 1) / (1 + Math.abs(forward) / 110);
  car.heading += car.steer * 2.1 * car.spec.grip * grab * (input.drift ? 1.45 : 1) * Math.sign(forward) * dt;
  fx = Math.sin(car.heading);
  fz = Math.cos(car.heading);
  const lx = fz;
  const lz = -fx;
  let v = car.vx * fx + car.vz * fz;
  let slide = car.vx * lx + car.vz * lz;

  car.boosting = input.nitro && car.nitro > 0 && v > 5;
  const top = (car.boosting ? NITRO_SPEED : TOP_SPEED) * car.spec.top;
  if (car.boosting) {
    v += 30 * car.spec.accel * dt;
    car.nitro = Math.max(0, car.nitro - dt * 0.33);
  }
  if (input.gas && v < top) v += 27 * car.spec.accel * (1 - 0.7 * Math.max(0, v) / top) * dt;
  if (input.brake) {
    if (v > 0.5) v -= 48 * dt;
    else v = Math.max(-14, v - 14 * dt);
  }
  v -= v * (input.gas ? 0.02 : 0.25) * dt;
  if (v > top) v -= (v - top) * 1.2 * dt;

  // Tyres remove sideways motion; the handbrake lets the car slide.
  const kept = slide * Math.exp(-(input.drift ? 1.6 : 8 * car.spec.grip) * dt);
  if (!input.drift && v > 0) v += Math.abs(slide - kept) * 0.25;
  slide = kept;
  if (input.drift && v > 20) v -= v * 0.07 * dt;

  // Drifting fills nitro fast.
  const drifting = Math.abs(slide) > 5 && v > 20;
  car.nitro = Math.min(1, car.nitro + dt * (drifting ? 0.28 : 0.025));

  car.vx = fx * v + lx * slide;
  car.vz = fz * v + lz * slide;
  car.x += car.vx * dt;
  car.z += car.vz * dt;
  car.speed = v;

  trackLimits(car);
}

// Keep the car inside the barriers and measure how far it has driven.
export function trackLimits(car) {
  const i = nearest(car.x, car.z, car.index);
  let delta = i - car.index;
  const half = points.length / 2;
  if (delta > half) delta -= points.length;
  if (delta < -half) delta += points.length;
  car.index = i;

  const p = points[i];
  const along = (car.x - p.x) * p.tx + (car.z - p.z) * p.tz;
  const across = (car.x - p.x) * p.nx + (car.z - p.z) * p.nz;
  // Whole samples from the index, plus the fraction past the current sample.
  car.progress = Math.round((car.progress + delta * SPACING) / SPACING) * SPACING;
  const fromStart = i * SPACING;
  const lapBase = Math.round((car.progress - fromStart) / (points.length * SPACING));
  car.progress = lapBase * points.length * SPACING + fromStart + along;

  if (Math.abs(across) <= WALL) return;
  const side = Math.sign(across);
  const push = across - side * WALL;
  car.x -= p.nx * push;
  car.z -= p.nz * push;
  const into = (car.vx * p.nx + car.vz * p.nz) * side;
  if (into <= 0) return;
  car.vx -= p.nx * side * into * 1.3; // small bounce
  car.vz -= p.nz * side * into * 1.3;
  const loss = 1 - Math.min(0.35, into / 90);
  car.vx *= loss;
  car.vz *= loss;
  // Swing the nose back along the road so you don't stick to the wall.
  const facing = Math.sin(car.heading) * p.tx + Math.cos(car.heading) * p.tz >= 0 ? 1 : -1;
  const target = Math.atan2(p.tx * facing, p.tz * facing);
  const diff = Math.atan2(Math.sin(target - car.heading), Math.cos(target - car.heading));
  car.heading += diff * 0.12;
}

// Push our car away from other cars (each player resolves their own).
export function collide(car, others) {
  for (const o of others) {
    for (const a of [-1.2, 1.2]) {
      for (const b of [-1.2, 1.2]) {
        const dx = car.x + Math.sin(car.heading) * a - (o.x + Math.sin(o.heading) * b);
        const dz = car.z + Math.cos(car.heading) * a - (o.z + Math.cos(o.heading) * b);
        const d = Math.hypot(dx, dz);
        if (d >= 2.1 || d < 0.001) continue;
        const nx = dx / d;
        const nz = dz / d;
        const overlap = (2.1 - d) * 0.5;
        car.x += nx * overlap;
        car.z += nz * overlap;
        const closing = (car.vx - o.vx) * nx + (car.vz - o.vz) * nz;
        if (closing < 0) {
          car.vx -= nx * closing * 0.6;
          car.vz -= nz * closing * 0.6;
        }
      }
    }
  }
}

export function resetToTrack(car) {
  const p = points[car.index];
  car.x = p.x;
  car.z = p.z;
  car.heading = Math.atan2(p.tx, p.tz);
  car.vx = car.vz = car.speed = car.steer = 0;
}
