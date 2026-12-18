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

// Physically based materials: they pick up the sunset sky as reflections.
const glass = new THREE.MeshPhysicalMaterial({ color: 0x0b0f18, metalness: 0.9, roughness: 0.04, clearcoat: 1 });
const rubber = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.9 });
const chrome = new THREE.MeshStandardMaterial({ color: 0xd8dce2, metalness: 1, roughness: 0.18 });
const headlight = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1d0, emissiveIntensity: 2.2 });
const taillight = new THREE.MeshStandardMaterial({ color: 0x300004, emissive: 0xff0414, emissiveIntensity: 1.7 });
const plateBack = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6 });
const flame = new THREE.MeshBasicMaterial({ color: 0x4fd8ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
// Soft contact shadow right under the car (the sun adds the long shadow).
const shadowTexture = (() => {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 64, 4, 32, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.75)');
  grad.addColorStop(0.6, 'rgba(0,0,0,0.45)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.setTransform(1, 0, 0, 2, 0, -64);
  g.fillRect(0, 0, 64, 128);
  return new THREE.CanvasTexture(c);
})();
const shadow = new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false });

const unit = new THREE.BoxGeometry(1, 1, 1);
const tyreGeo = new THREE.CylinderGeometry(1, 1, 1, 18).rotateZ(Math.PI / 2);
const flameGeo = new THREE.ConeGeometry(0.2, 1.4, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.7);
const shadowGeo = new THREE.PlaneGeometry(3, 5.8).rotateX(-Math.PI / 2);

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

// A Mangaluru (KA 19) number plate, the same for a given car and colour.
function numberPlate(model, colorIndex) {
  const letters = 'ABCDEFGHJKMNPRSTUVWXYZ';
  const n = model * 8 + colorIndex;
  const text = `KA 19 ${letters[(n * 7) % letters.length]}${letters[(n * 13 + 5) % letters.length]} ${String(1000 + ((n * 2719) % 9000)).padStart(4, '0')}`;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#f4f4ef';
  g.fillRect(0, 0, 256, 64);
  g.strokeStyle = '#111';
  g.lineWidth = 4;
  g.strokeRect(3, 3, 250, 58);
  g.fillStyle = '#111';
  g.font = 'bold 38px Bahnschrift, "DIN Alternate", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 34, 236);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 });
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
  const paint = new THREE.MeshPhysicalMaterial({
    color: COLORS[colorIndex] ?? COLORS[0], metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06,
  });
  const plate = numberPlate(model, colorIndex);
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

  // Full-width LED light bar and number plate at the back.
  if (!thar) block(taillight, spec.width - 0.3, 0.08, 0.06, 0, 0.86, back - 0.01);
  const plateY = thar ? 0.75 : 0.5;
  block(plateBack, 0.98, 0.26, 0.03, 0, plateY, back - 0.005);
  const plateFace = add(new THREE.PlaneGeometry(0.92, 0.22), plate, 0, plateY, back - 0.03);
  plateFace.rotation.y = Math.PI;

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
  group.traverse((o) => {
    if (o.isMesh && o.material !== shadow && o.material !== flame) o.castShadow = true;
  });

  return {
    group,
    dispose() {
      group.removeFromParent();
      paint.dispose();
      plate.map.dispose();
      plate.dispose();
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
