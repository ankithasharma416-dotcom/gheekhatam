// Low-poly cars inspired by real ones, built from code (no downloads, no logos).
import * as THREE from 'three';

export const COLORS = ['#e10600', '#1266d6', '#ffd23f', '#22a85a', '#7a3fd1', '#ff7a18', '#eef0f4', '#16181d'];

// top/accel/grip are multipliers; every car is good at something.
// body and cabin are side profiles as [z (front +), y] points.
export const CARS = [
  {
    name: 'Ferrari 488', note: 'Fastest top speed', top: 1.05, accel: 1.0, grip: 0.97, width: 2.0, wheel: 0.44, axle: 1.4,
    body: [[-2.2, 0.35], [2.3, 0.3], [2.35, 0.55], [1.2, 0.85], [-0.6, 1.0], [-2.1, 1.02], [-2.25, 0.7]],
    cabin: [[-1.2, 0.95], [1.0, 0.85], [0.15, 1.35], [-0.5, 1.37]],
  },
  {
    name: 'BMW M4', note: 'Best all-rounder', top: 1.0, accel: 1.02, grip: 1.04, width: 1.9, wheel: 0.45, axle: 1.45,
    body: [[-2.3, 0.38], [2.2, 0.38], [2.3, 0.95], [1.1, 1.08], [-1.6, 1.12], [-2.35, 1.08]],
    cabin: [[-1.5, 1.05], [0.95, 1.02], [0.2, 1.66], [-0.85, 1.66]],
  },
  {
    name: 'Lamborghini Huracán', note: 'Quickest off the line', top: 1.02, accel: 1.09, grip: 0.95, width: 2.1, wheel: 0.45, axle: 1.4,
    body: [[-2.2, 0.32], [2.4, 0.28], [2.4, 0.42], [0.9, 0.9], [-1.0, 1.08], [-2.25, 1.0], [-2.3, 0.6]],
    cabin: [[-1.1, 1.0], [1.1, 0.82], [0.0, 1.32], [-0.4, 1.32]],
  },
  {
    name: 'Porsche 911', note: 'Sharpest handling', top: 0.99, accel: 1.02, grip: 1.12, width: 1.9, wheel: 0.44, axle: 1.35,
    body: [[-2.0, 0.35], [2.0, 0.35], [2.2, 0.65], [1.8, 0.9], [0.9, 0.98], [-1.2, 1.1], [-2.0, 0.95], [-2.2, 0.65]],
    cabin: [[-1.75, 0.98], [0.9, 0.95], [0.15, 1.55], [-0.45, 1.6], [-1.0, 1.42]],
  },
  {
    name: 'Mahindra Thar', note: 'Tough and grippy', top: 0.95, accel: 1.06, grip: 1.1, width: 2.0, wheel: 0.58, axle: 1.35,
    body: [[-1.9, 0.6], [2.0, 0.6], [2.0, 1.35], [0.8, 1.45], [-1.9, 1.45]],
    cabin: [[-1.85, 1.4], [0.75, 1.4], [0.5, 2.3], [-1.85, 2.3]],
  },
];

const shared = (color, extra) => new THREE.MeshLambertMaterial({ color, ...extra });
const glass = new THREE.MeshPhongMaterial({ color: 0x1b2b45, shininess: 140, specular: 0x99aaff });
const rubber = shared(0x121214);
const chrome = new THREE.MeshPhongMaterial({ color: 0xc9ced8, shininess: 120 });
const headlight = new THREE.MeshBasicMaterial({ color: 0xfff6cf });
const taillight = new THREE.MeshBasicMaterial({ color: 0xff1f3d });
const flame = new THREE.MeshBasicMaterial({ color: 0x4fd8ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
const shadow = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false });

const unit = new THREE.BoxGeometry(1, 1, 1);
const tyreGeo = new THREE.CylinderGeometry(1, 1, 1, 18).rotateZ(Math.PI / 2);
const flameGeo = new THREE.ConeGeometry(0.2, 1.4, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.7);
const shadowGeo = new THREE.PlaneGeometry(2.6, 5).rotateX(-Math.PI / 2);

// Side profile extruded across the car's width. Cached, as every race reuses them.
const cache = new Map();
function profile(pts, width) {
  const key = JSON.stringify([pts, width]);
  if (!cache.has(key)) {
    const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: width - 0.2, bevelEnabled: true, bevelSize: 0.1, bevelThickness: 0.1, bevelSegments: 2 });
    geo.translate(0, 0, -(width - 0.2) / 2);
    geo.rotateY(-Math.PI / 2); // shape x becomes car +z (forward)
    cache.set(key, geo);
  }
  return cache.get(key);
}

function nameTag(name) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 34px Segoe UI, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 6;
  g.strokeStyle = '#000';
  g.strokeText(name, 128, 32);
  g.fillStyle = '#fff';
  g.fillText(name, 128, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sprite.scale.set(5, 1.25, 1);
  sprite.position.y = 3.3;
  return sprite;
}

export function createCar(model, colorIndex, name) {
  const spec = CARS[model] ?? CARS[0];
  const group = new THREE.Group();
  const paint = new THREE.MeshPhongMaterial({ color: COLORS[colorIndex] ?? COLORS[0], shininess: 110, specular: 0x777777 });
  const add = (geo, mat, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    group.add(m);
    return m;
  };
  const block = (mat, w, h, d, x, y, z) => add(unit, mat, x, y, z).scale.set(w, h, d);

  add(shadowGeo, shadow, 0, 0.06, 0);
  add(profile(spec.body, spec.width), paint);
  add(profile(spec.cabin, spec.width - 0.35), glass);
  // Painted roof panel on top of the glass.
  const roofY = Math.max(...spec.cabin.map(([, y]) => y));
  const roofZ = spec.cabin.filter(([, y]) => y > roofY - 0.1).map(([z]) => z);
  block(paint, spec.width - 0.3, 0.14, Math.max(...roofZ) - Math.min(...roofZ) + 0.1, 0, roofY + 0.08, (Math.max(...roofZ) + Math.min(...roofZ)) / 2);

  const front = Math.max(...spec.body.map(([z]) => z)) + 0.11;
  const back = Math.min(...spec.body.map(([z]) => z)) - 0.11;
  const side = spec.width / 2 - 0.35;
  const thar = spec.name.includes('Thar');
  const lampY = thar ? 1.1 : 0.55;
  for (const s of [-1, 1]) {
    block(headlight, thar ? 0.3 : 0.45, thar ? 0.3 : 0.12, 0.06, s * side, lampY, front);
    block(taillight, thar ? 0.2 : 0.55, thar ? 0.4 : 0.12, 0.06, s * side, thar ? 1.1 : 0.78, back);
    block(paint, 0.28, 0.16, 0.22, s * (spec.width / 2 + 0.14), spec.cabin[0][1] + 0.12, spec.cabin[1][0] - 0.2); // mirrors
    block(rubber, 0.08, 0.2, spec.axle * 1.3, s * (spec.width / 2), thar ? 0.7 : 0.45, 0); // side skirts
  }

  switch (spec.name) {
    case 'Ferrari 488':
      block(rubber, 1.3, 0.2, 0.08, 0, 0.4, front);
      for (const s of [-1, 1]) block(rubber, 0.08, 0.3, 0.8, s * (spec.width / 2 + 0.01), 0.72, -0.8); // side intakes
      block(paint, 1.7, 0.08, 0.3, 0, 1.12, -2.1);
      break;
    case 'BMW M4':
      for (const s of [-1, 1]) {
        block(chrome, 0.44, 0.44, 0.04, s * 0.27, 0.66, front - 0.01); // twin grille
        block(rubber, 0.34, 0.34, 0.06, s * 0.27, 0.66, front);
      }
      block(rubber, 1.6, 0.14, 0.08, 0, 0.3, front);
      block(paint, 1.8, 0.07, 0.2, 0, 1.24, -2.3);
      break;
    case 'Lamborghini Huracán':
      block(rubber, 1.7, 0.1, 0.4, 0, 0.26, front - 0.1);
      block(rubber, 2.0, 0.08, 0.45, 0, 1.42, -2.05);
      for (const s of [-0.7, 0.7]) block(rubber, 0.1, 0.4, 0.15, s, 1.2, -2.05);
      break;
    case 'Porsche 911':
      block(taillight, spec.width - 0.3, 0.08, 0.04, 0, 0.78, back);
      block(paint, 1.5, 0.08, 0.35, 0, 1.12, -1.75);
      break;
    default: // Thar
      for (let x = -0.45; x <= 0.46; x += 0.15) block(rubber, 0.07, 0.4, 0.05, x, 1.08, front);
      block(rubber, 2.1, 0.28, 0.3, 0, 0.65, front);
      block(rubber, 1.95, 0.1, 2.6, 0, 2.42, -0.65);
      const spare = add(tyreGeo, rubber, 0, 1.35, back - 0.15);
      spare.scale.set(0.28, 0.5, 0.5);
      spare.rotation.y = Math.PI / 2;
  }

  const wheels = [];
  const r = spec.wheel;
  for (const [x, z] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x * (spec.width / 2 - 0.02), r, z * spec.axle);
    const spin = new THREE.Group();
    const part = (geo, mat, sx, sy, sz, px = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.scale.set(sx, sy, sz);
      m.position.x = px;
      spin.add(m);
    };
    part(tyreGeo, rubber, 0.42, r, r);
    part(tyreGeo, chrome, 0.06, r * 0.62, r * 0.62, x * 0.22);
    part(unit, rubber, 0.04, r * 1.1, 0.1, x * 0.26);
    part(unit, rubber, 0.04, 0.1, r * 1.1, x * 0.26);
    pivot.add(spin);
    group.add(pivot);
    wheels.push({ pivot, spin, front: z > 0 });
  }

  const flames = [-0.5, 0.5].map((x) => add(flameGeo, flame, x, 0.5, back));
  flames.forEach((f) => (f.visible = false));
  if (name) group.add(nameTag(name));

  return {
    group,
    dispose() {
      group.removeFromParent();
      paint.dispose();
      group.traverse((o) => {
        if (o.isSprite) { o.material.map.dispose(); o.material.dispose(); }
      });
    },
    animate(speed, steer, boosting, dt) {
      for (const w of wheels) {
        w.spin.rotation.x += (speed * dt) / r;
        if (w.front) w.pivot.rotation.y = steer * 0.4;
      }
      for (const f of flames) {
        f.visible = boosting;
        if (boosting) f.scale.z = 0.8 + Math.random() * 0.6;
      }
    },
  };
}
