// Modelos chibi hechos con primitivas: la calaverita (jugador), los 12 enemigos y el mercader.
// Cada modelo es un "rig": { root, body, head, idle(t), walk(fase, cantidad), height, style }.
// Todos se construyen mirando hacia +z; main.js los gira hacia donde deben ver.
import { THREE, toon, glow, G, part, group, cuteEyes } from './kit.js';

const INK = 0x1a0d1f;
const BONE = 0xf6efe4;

// ───────────────────────── jugador: calaverita de azúcar ─────────────────────────
export function makePlayer() {
  const root = group(null);
  const body = group(root);
  const legL = group(body, [-0.17, 0.34, 0]);
  const legR = group(body, [0.17, 0.34, 0]);
  for (const leg of [legL, legR]) {
    part(leg, G.cap, toon(0x3b2d50), [0, -0.12, 0], [0.11, 0.12, 0.11]);
    part(leg, G.sph, toon(0x2a1f38), [0, -0.3, 0.06], [0.13, 0.08, 0.17]);
  }
  // poncho/sarape
  part(body, G.cone, toon(0xe0338a), [0, 0.74, 0], [0.5, 0.62, 0.44]);
  part(body, G.torus, toon(0xffa31a), [0, 0.5, 0], [0.47, 0.47, 0.42], { rot: [Math.PI / 2, 0, 0], ol: 0.03 });
  part(body, G.torus, toon(0x1fc9a0), [0, 0.62, 0], [0.38, 0.38, 0.34], { rot: [Math.PI / 2, 0, 0], ol: 0.03 });
  const armL = group(body, [-0.33, 0.86, 0]);
  const armR = group(body, [0.33, 0.86, 0]);
  for (const [arm, sx] of [[armL, -1], [armR, 1]]) {
    part(arm, G.cap, toon(0xe0338a), [0, -0.12, 0], [0.08, 0.11, 0.08]);
    part(arm, G.sph, toon(BONE), [0, -0.3, 0], [0.1, 0.1, 0.1]);
    arm.rotation.z = sx * 0.35;
  }
  const head = group(body, [0, 1.4, 0]);
  part(head, G.sph, toon(BONE), [0, 0, 0], [0.6, 0.54, 0.54]);
  part(head, G.sph, toon(BONE), [0, -0.3, 0.06], [0.4, 0.22, 0.38]);
  for (const sx of [-1, 1]) {
    part(head, G.sph, toon(INK), [sx * 0.21, 0, 0.44], [0.16, 0.19, 0.1], { outline: false });
    part(head, G.sph, glow(0xffc23d), [sx * 0.21, -0.01, 0.52], [0.07, 0.08, 0.03], { outline: false });
    part(head, G.sph, glow(0xffffff), [sx * 0.21 + 0.04, 0.05, 0.54], [0.025, 0.025, 0.01], { outline: false });
    part(head, G.sph, toon(0xff8fb1), [sx * 0.36, -0.14, 0.38], [0.08, 0.05, 0.03], { outline: false });
    part(head, G.sph, toon(INK), [sx * 0.03, -0.15, 0.53], [0.035, 0.04, 0.02], { outline: false });
  }
  part(head, G.box, toon(INK), [0, -0.29, 0.43], [0.32, 0.014, 0.01], { outline: false });
  for (let i = -2; i <= 2; i++) part(head, G.box, toon(INK), [i * 0.07, -0.29, 0.435 - Math.abs(i) * 0.02], [0.012, 0.07, 0.01], { outline: false });
  // flor en la frente
  part(head, G.sph, toon(0xffa31a), [0, 0.3, 0.43], [0.05, 0.05, 0.02], { outline: false });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    part(head, G.sph, toon(0xe0338a), [Math.cos(a) * 0.08, 0.3 + Math.sin(a) * 0.08, 0.415], [0.045, 0.045, 0.02], { outline: false });
  }
  // cempasúchil en la oreja
  const fl = group(head, [0.46, 0.3, 0.12]);
  for (let i = 0; i < 7; i++) part(fl, G.sphLo, toon(i % 2 ? 0xffa31a : 0xffc23d), [Math.cos(i) * 0.07, Math.sin(i * 1.7) * 0.05, Math.sin(i) * 0.07], 0.07, { ol: 0.02 });

  const rig = { root, body, head, armL, armR, legL, legR, height: 2.05, style: 'walker' };
  rig.idle = (t) => {
    body.position.y = Math.sin(t * 2.2) * 0.025;
    head.rotation.z = Math.sin(t * 1.3) * 0.05;
    body.scale.y = 1 + Math.sin(t * 2.2) * 0.015;
  };
  rig.walk = (ph, amt) => {
    legL.rotation.x = Math.sin(ph) * 0.8 * amt;
    legR.rotation.x = -Math.sin(ph) * 0.8 * amt;
    armL.rotation.x = -Math.sin(ph) * 0.6 * amt;
    armR.rotation.x = Math.sin(ph) * 0.6 * amt;
    body.position.y = Math.abs(Math.sin(ph)) * 0.09 * amt;
  };
  return rig;
}

// ───────────────────────── piezas reutilizables ─────────────────────────
function quad(body, color, spread = [0.22, 0.3], h = 0.2) {
  const legs = [];
  for (const [x, z] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const l = group(body, [x * spread[0], h + 0.12, z * spread[1]]);
    part(l, G.cap, toon(color), [0, -0.12, 0], [0.09, 0.1, 0.09]);
    legs.push(l);
  }
  return legs;
}
function teeth(parent, y, z, n = 4, w = 0.05, color = 0xffffff) {
  for (let i = 0; i < n; i++) part(parent, G.cone, toon(color), [(i - (n - 1) / 2) * w * 1.3, y, z], [w * 0.5, w * 1.1, w * 0.5], { rot: [Math.PI, 0, 0], ol: 0.02 });
}
function skull(parent, p, s, o = {}) {
  const h = group(parent, p);
  part(h, G.sph, toon(o.bone ?? BONE), [0, 0, 0], [s, s * 0.92, s * 0.9]);
  part(h, G.sph, toon(o.bone ?? BONE), [0, -s * 0.5, s * 0.12], [s * 0.66, s * 0.36, s * 0.62]);
  for (const sx of [-1, 1]) {
    part(h, G.sph, toon(INK), [sx * s * 0.36, 0, s * 0.74], [s * 0.26, s * 0.31, s * 0.14], { outline: false });
    part(h, G.sph, glow(o.eye ?? 0xff3355), [sx * s * 0.36, -s * 0.02, s * 0.86], [s * 0.1, s * 0.12, s * 0.04], { outline: false });
  }
  part(h, G.sph, toon(INK), [0, -s * 0.27, s * 0.88], [s * 0.06, s * 0.08, s * 0.03], { outline: false });
  for (let i = -2; i <= 2; i++) part(h, G.box, toon(INK), [i * s * 0.12, -s * 0.52, s * 0.72], [s * 0.02, s * 0.13, s * 0.02], { outline: false });
  if (o.sugar) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      for (const sx of [-1, 1]) part(h, G.sphLo, toon(o.sugar[i % o.sugar.length]), [sx * s * 0.36 + Math.cos(a) * s * 0.27, Math.sin(a) * s * 0.3, s * 0.8], s * 0.035, { outline: false });
    }
  }
  return h;
}
function finish(rig, style, height) {
  rig.style = style; rig.height = height;
  if (!rig.walk) rig.walk = () => {};
  return rig;
}

// ───────────────────────── enemigos ─────────────────────────
function dog({ fur, belly, eye, spots, ears = 'cone', scale = 1, tailHand = false, fins = false }) {
  const root = group(null);
  const body = group(root);
  part(body, G.sph, toon(fur), [0, 0.55, 0], [0.46, 0.38, 0.6]);
  part(body, G.sph, toon(belly), [0, 0.47, 0.1], [0.34, 0.27, 0.46], { outline: false });
  const legs = quad(body, fur);
  const head = group(body, [0, 0.95, 0.42]);
  part(head, G.sph, toon(fur), [0, 0, 0], [0.4, 0.35, 0.35]);
  part(head, G.sph, toon(belly), [0, -0.09, 0.28], [0.2, 0.14, 0.17]);
  part(head, G.sph, toon(INK), [0, -0.03, 0.44], [0.06, 0.05, 0.04], { outline: false });
  teeth(head, -0.2, 0.34, 4, 0.05);
  for (const sx of [-1, 1]) {
    if (ears === 'cone') part(head, G.cone, toon(fur), [sx * 0.22, 0.32, -0.02], [0.11, 0.24, 0.08], { rot: [0, 0, -sx * 0.35] });
    else part(head, G.sph, toon(fur), [sx * 0.25, 0.27, -0.02], [0.11, 0.11, 0.06]);
    part(head, G.sph, toon(0xff8fb1), [sx * 0.27, -0.1, 0.24], [0.07, 0.04, 0.03], { outline: false });
  }
  cuteEyes(head, { y: 0.07, z: 0.27, dx: 0.15, r: 0.09, glowColor: eye });
  if (spots) for (let i = 0; i < 9; i++) part(body, G.sphLo, toon(spots), [Math.sin(i * 2.3) * 0.38, 0.62 + Math.cos(i * 1.7) * 0.15, Math.cos(i * 2.3) * 0.48], [0.06, 0.05, 0.06], { outline: false });
  if (fins) for (let i = 0; i < 4; i++) part(body, G.cone, toon(belly), [0, 0.93 - i * 0.03, 0.15 - i * 0.2], [0.06, 0.18, 0.12], { rot: [-0.4, 0, 0] });
  const tail = group(body, [0, 0.62, -0.55]);
  if (tailHand) {
    // la cola del ahuízotl termina en una mano
    let seg = tail;
    for (let i = 0; i < 4; i++) { const n = group(seg, [0, 0.12, -0.12]); part(n, G.sph, toon(fur), [0, 0, 0], 0.11); seg = n; }
    const hand = group(seg, [0, 0.2, 0]);
    part(hand, G.sph, toon(0xf2c9a8), [0, 0, 0], [0.16, 0.13, 0.08]);
    for (let f = 0; f < 4; f++) part(hand, G.cap, toon(0xf2c9a8), [(f - 1.5) * 0.07, 0.17, 0], [0.03, 0.05, 0.03]);
    part(hand, G.cap, toon(0xf2c9a8), [0.17, 0.02, 0], [0.03, 0.05, 0.03], { rot: [0, 0, -1] });
    tail.userData.hand = hand;
  } else part(tail, G.cone, toon(fur), [0, 0.1, -0.1], [0.07, 0.35, 0.07], { rot: [-0.9, 0, 0] });
  root.scale.setScalar(scale);
  const rig = { root, body, head, legs, tail };
  rig.idle = (t) => {
    body.position.y = Math.sin(t * 3) * 0.02;
    head.rotation.x = Math.sin(t * 2.1) * 0.06;
    tail.rotation.y = Math.sin(t * 6) * 0.4;
    if (tailHand) tail.rotation.x = -0.4 + Math.sin(t * 1.7) * 0.25;
  };
  rig.walk = (ph, amt) => legs.forEach((l, i) => { l.rotation.x = Math.sin(ph + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI / 2 : 0)) * 0.7 * amt; });
  return finish(rig, 'walker', 1.45 * scale);
}

function ghost() {
  const root = group(null);
  const body = group(root, [0, 0.25, 0]);
  const mat = toon(0xe8e4ff, { opacity: 0.88, emissive: 0x2a2060, ei: 0.4 });
  part(body, G.sph, mat, [0, 1.0, 0], [0.5, 0.55, 0.48]);
  const skirt = part(body, G.cone, mat, [0, 0.42, 0], [0.5, 0.75, 0.48], { rot: [Math.PI, 0, 0] });
  const head = group(body, [0, 1.05, 0.38]);
  for (const sx of [-1, 1]) {
    part(head, G.sph, toon(INK), [sx * 0.17, 0, 0.04], [0.09, 0.13, 0.05], { outline: false });
    part(head, G.sph, glow(0xffffff), [sx * 0.17 + 0.03, 0.05, 0.08], [0.025, 0.03, 0.01], { outline: false });
    part(head, G.sph, toon(0xff8fb1), [sx * 0.3, -0.13, 0.0], [0.07, 0.04, 0.03], { outline: false });
    part(body, G.sph, mat, [sx * 0.5, 0.8, 0.1], [0.11, 0.14, 0.1]);
  }
  part(head, G.torus, toon(INK), [0, -0.17, 0.05], [0.05, 0.06, 0.05], { outline: false });
  const rig = { root, body, head, skirt };
  rig.idle = (t) => { body.position.y = 0.25 + Math.sin(t * 2) * 0.12; skirt.rotation.z = Math.PI + Math.sin(t * 3) * 0.08; body.rotation.y = Math.sin(t) * 0.1; };
  return finish(rig, 'floater', 1.9);
}

function skullCandle() {
  const root = group(null);
  const body = group(root, [0, 0.2, 0]);
  const head = skull(body, [0, 0.85, 0], 0.42, { bone: 0xe9dcc4, eye: 0x7dff6a, sugar: [0x9b5de5, 0x1fc9a0, 0xffa31a] });
  part(body, G.cyl, toon(0xf4e9d0), [0, 1.37, 0], [0.08, 0.25, 0.08]);
  part(body, G.sph, toon(0xf4e9d0), [0.06, 1.3, 0.05], [0.03, 0.08, 0.03], { outline: false });
  const flame = part(body, G.cone, glow(0xffb020), [0, 1.6, 0], [0.06, 0.16, 0.06], { outline: false });
  const light = new THREE.PointLight(0xffa040, 1.2, 3); light.position.set(0, 1.65, 0); body.add(light);
  const rig = { root, body, head, flame };
  rig.idle = (t) => { body.position.y = 0.2 + Math.sin(t * 2.4) * 0.1; body.rotation.z = Math.sin(t * 1.6) * 0.12; flame.scale.y = 0.16 + Math.sin(t * 17) * 0.03; light.intensity = 1 + Math.sin(t * 13) * 0.3; };
  return finish(rig, 'floater', 1.9);
}

function tornado() {
  const root = group(null);
  const body = group(root);
  const funnel = part(body, G.cone, toon(0x9aa0b8, { opacity: 0.7 }), [0, 0.95, 0], [0.6, 1.3, 0.6], { rot: [Math.PI, 0, 0] });
  const shards = group(body);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const r = 0.45 + (i % 3) * 0.12;
    part(shards, G.cone, toon(0x111018, { emissive: 0x4b1d7a, ei: 0.6 }), [Math.cos(a) * r, 0.4 + (i % 3) * 0.45, Math.sin(a) * r], [0.07, 0.22, 0.07], { rot: [a, 0, 0.6] });
  }
  const head = group(body, [0, 1.3, 0.42]);
  cuteEyes(head, { y: 0, z: 0, dx: 0.14, r: 0.09, glowColor: 0xb57cff });
  for (const sx of [-1, 1]) part(head, G.box, toon(INK), [sx * 0.14, 0.13, 0.02], [0.15, 0.03, 0.02], { rot: [0, 0, sx * 0.35], outline: false });
  const rig = { root, body, head, shards, funnel };
  rig.idle = (t) => { shards.rotation.y = t * 2.6; funnel.rotation.y = -t * 4; body.position.y = Math.sin(t * 2) * 0.05; };
  return finish(rig, 'floater', 2.1);
}

function warrior() {
  const root = group(null);
  const body = group(root);
  const legL = group(body, [-0.15, 0.34, 0]); const legR = group(body, [0.15, 0.34, 0]);
  for (const l of [legL, legR]) part(l, G.cap, toon(BONE), [0, -0.14, 0], [0.06, 0.13, 0.06]);
  part(body, G.sph, toon(0xb3262e), [0, 0.42, 0], [0.3, 0.14, 0.24]);
  part(body, G.sph, toon(BONE), [0, 0.72, 0], [0.26, 0.28, 0.2]);
  for (let i = 0; i < 3; i++) part(body, G.torus, toon(BONE), [0, 0.64 + i * 0.09, 0], [0.22, 0.22, 0.18], { rot: [Math.PI / 2, 0, 0], ol: 0.02 });
  const armL = group(body, [-0.3, 0.88, 0]); const armR = group(body, [0.3, 0.88, 0]);
  for (const a of [armL, armR]) part(a, G.cap, toon(BONE), [0, -0.14, 0], [0.05, 0.13, 0.05]);
  // chimalli (escudo) y macuahuitl
  const shield = group(armL, [-0.08, -0.25, 0.12]);
  part(shield, G.cyl, toon(0xffa31a), [0, 0, 0], [0.3, 0.04, 0.3], { rot: [Math.PI / 2, 0, 0] });
  part(shield, G.torus, toon(0x1fc9a0), [0, 0, 0.03], [0.22, 0.22, 0.2], { ol: 0.02 });
  const club = group(armR, [0, -0.3, 0.1]);
  part(club, G.box, toon(0x8a5a2b), [0, 0.25, 0], [0.08, 0.6, 0.03]);
  for (let i = 0; i < 5; i++) for (const sx of [-1, 1]) part(club, G.cone, toon(0x111018, { emissive: 0x3a1060, ei: 0.4 }), [sx * 0.06, 0.05 + i * 0.11, 0], [0.025, 0.06, 0.02], { rot: [0, 0, -sx * Math.PI / 2], ol: 0.015 });
  armR.rotation.x = -0.5;
  const head = skull(body, [0, 1.25, 0], 0.32, { eye: 0xff3355 });
  for (let i = 0; i < 5; i++) part(head, G.cone, toon([0x1fc9a0, 0xe5383b, 0x2f7fff, 0x1fc9a0, 0xffa31a][i]), [(i - 2) * 0.1, 0.38, -0.18], [0.05, 0.38, 0.03], { rot: [-0.25, 0, (i - 2) * 0.22] });
  part(head, G.torus, toon(0xffa31a), [0, 0.18, 0], [0.31, 0.31, 0.3], { rot: [Math.PI / 2, 0, 0], ol: 0.02 });
  const rig = { root, body, head, armL, armR, legL, legR };
  rig.idle = (t) => { body.position.y = Math.sin(t * 2.5) * 0.02; head.rotation.y = Math.sin(t * 0.9) * 0.15; armR.rotation.x = -0.5 + Math.sin(t * 2.5) * 0.08; };
  rig.walk = (ph, amt) => { legL.rotation.x = Math.sin(ph) * 0.8 * amt; legR.rotation.x = -Math.sin(ph) * 0.8 * amt; };
  return finish(rig, 'walker', 1.75);
}

function bat() {
  const root = group(null);
  const body = group(root, [0, 0.6, 0]);
  part(body, G.sph, toon(0x2a2238), [0, 0.6, 0], [0.32, 0.3, 0.28]);
  part(body, G.sph, toon(0x4a3b60), [0, 0.52, 0.1], [0.22, 0.2, 0.2], { outline: false });
  const head = group(body, [0, 0.72, 0.18]);
  cuteEyes(head, { y: 0, z: 0.08, dx: 0.12, r: 0.09, glowColor: 0xffe14a });
  for (const sx of [-1, 1]) {
    part(body, G.cone, toon(0x2a2238), [sx * 0.17, 0.95, 0], [0.09, 0.2, 0.07], { rot: [0, 0, -sx * 0.25] });
    part(head, G.cone, toon(0xffffff), [sx * 0.05, -0.16, 0.12], [0.025, 0.06, 0.025], { rot: [Math.PI, 0, 0], ol: 0.01 });
    part(head, G.sph, toon(0xff8fb1), [sx * 0.2, -0.09, 0.08], [0.05, 0.03, 0.02], { outline: false });
  }
  const wings = [];
  for (const sx of [-1, 1]) {
    const w = group(body, [sx * 0.25, 0.65, -0.02]);
    part(w, G.sph, toon(0x3b2d50), [sx * 0.42, 0, 0], [0.45, 0.04, 0.3]);
    for (let i = 0; i < 3; i++) part(w, G.cone, toon(0x2a2238), [sx * (0.25 + i * 0.22), 0, -0.28], [0.06, 0.12, 0.03], { rot: [Math.PI / 2, 0, 0], ol: 0.02 });
    wings.push([w, sx]);
  }
  const rig = { root, body, head, wings };
  rig.idle = (t) => { body.position.y = 0.6 + Math.sin(t * 4) * 0.12; wings.forEach(([w, sx]) => { w.rotation.z = sx * Math.sin(t * 16) * 0.6; }); };
  return finish(rig, 'flyer', 1.9);
}

function snake() {
  const root = group(null);
  const body = group(root);
  const c1 = 0x1f4a3a, c2 = 0x2f7a5a;
  [[0.2, 0.5], [0.42, 0.4], [0.6, 0.3]].forEach(([y, r], i) => part(body, G.torus, toon(i % 2 ? c2 : c1), [0, y, 0], [r, r, r * 1.4], { rot: [Math.PI / 2, 0, i] }));
  const neck = group(body, [0, 0.62, 0.05]);
  part(neck, G.cap, toon(c1), [0, 0.2, 0.05], [0.12, 0.2, 0.12], { rot: [0.3, 0, 0] });
  const head = group(neck, [0, 0.48, 0.15]);
  part(head, G.sph, toon(c2), [0, 0, 0], [0.3, 0.24, 0.34]);
  part(head, G.sph, toon(0xc9e86a), [0, -0.08, 0.1], [0.22, 0.12, 0.26], { outline: false });
  cuteEyes(head, { y: 0.1, z: 0.22, dx: 0.14, r: 0.08, glowColor: 0xffe14a });
  for (const sx of [-1, 1]) part(head, G.cone, toon(0xffffff), [sx * 0.08, -0.13, 0.27], [0.025, 0.07, 0.025], { rot: [Math.PI, 0, 0], ol: 0.01 });
  const tongue = group(head, [0, -0.08, 0.33]);
  for (const sx of [-1, 1]) part(tongue, G.box, toon(0xe5383b), [sx * 0.025, 0, 0.08], [0.02, 0.015, 0.16], { rot: [0, sx * 0.3, 0], outline: false });
  const rig = { root, body, head, neck, tongue };
  rig.idle = (t) => { neck.rotation.z = Math.sin(t * 1.8) * 0.2; neck.rotation.x = Math.sin(t * 1.3) * 0.1; tongue.scale.z = (Math.sin(t * 7) > 0.6 ? 1 : 0.01); };
  return finish(rig, 'slither', 1.5);
}

function tzitzimitl() {
  const root = group(null);
  const body = group(root, [0, 0.15, 0]);
  part(body, G.cone, toon(0x14183a), [0, 0.7, 0], [0.55, 1.2, 0.5]);
  for (let i = 0; i < 14; i++) part(body, G.sphLo, glow(0xffe14a), [Math.sin(i * 2.1) * (0.18 + (i % 5) * 0.06), 0.25 + (i % 7) * 0.13, 0.3 + Math.cos(i * 2.1) * 0.05], 0.03, { outline: false });
  const head = skull(body, [0, 1.45, 0], 0.36, { eye: 0xffe14a, bone: 0xece2d0 });
  for (let i = 0; i < 7; i++) part(head, G.sph, toon(0x0c0a14), [Math.cos(i) * 0.3, 0.15 + Math.sin(i * 1.4) * 0.12, -0.2 - (i % 3) * 0.08], 0.2, { ol: 0.03 });
  const claws = [];
  for (const sx of [-1, 1]) {
    const a = group(body, [sx * 0.42, 0.95, 0.1]);
    part(a, G.cap, toon(BONE), [0, -0.12, 0], [0.05, 0.14, 0.05]);
    for (let f = 0; f < 3; f++) part(a, G.cone, toon(BONE), [(f - 1) * 0.04, -0.36, 0], [0.02, 0.09, 0.02], { rot: [Math.PI, 0, 0], ol: 0.01 });
    claws.push(a);
  }
  const rig = { root, body, head, armL: claws[0], armR: claws[1] };
  rig.idle = (t) => { body.position.y = 0.15 + Math.sin(t * 1.7) * 0.08; claws.forEach((c, i) => { c.rotation.x = Math.sin(t * 2 + i) * 0.2; }); };
  return finish(rig, 'floater', 2.2);
}

function butterfly() {
  const root = group(null);
  const body = group(root, [0, 0.4, 0]);
  part(body, G.cap, toon(0x1a1424), [0, 1.0, 0], [0.2, 0.45, 0.2]);
  const head = skull(body, [0, 1.7, 0.05], 0.3, { eye: 0xff4fd8, sugar: [0xe0338a, 0xffa31a] });
  for (let i = 0; i < 5; i++) part(head, G.cone, toon(0x111018, { emissive: 0x5a1a70, ei: 0.6 }), [(i - 2) * 0.1, 0.33, 0], [0.04, 0.18, 0.04], { rot: [0, 0, (i - 2) * 0.25] });
  const wings = [];
  for (const sx of [-1, 1]) {
    const w = group(body, [sx * 0.1, 1.1, -0.1]);
    part(w, G.sph, toon(0x111018), [sx * 0.75, 0.25, 0], [0.8, 0.6, 0.05]);
    part(w, G.sph, toon(0xe0338a), [sx * 0.72, 0.27, 0.03], [0.62, 0.45, 0.04], { outline: false });
    part(w, G.sph, toon(0xffa31a), [sx * 0.6, 0.3, 0.06], [0.28, 0.2, 0.03], { outline: false });
    part(w, G.sph, toon(0x111018), [sx * 0.5, -0.45, 0], [0.45, 0.38, 0.05]);
    part(w, G.sph, toon(0xffa31a), [sx * 0.5, -0.44, 0.03], [0.32, 0.26, 0.04], { outline: false });
    for (let i = 0; i < 6; i++) { const a = -0.6 + i * 0.35; part(w, G.cone, toon(0xd8d8f0, { emissive: 0x222244, ei: 0.5 }), [sx * (0.75 + Math.cos(a) * 0.82), 0.25 + Math.sin(a) * 0.62, 0], [0.05, 0.16, 0.02], { rot: [0, 0, -sx * (Math.PI / 2 - a)], ol: 0.015 }); }
    wings.push([w, sx]);
  }
  const rig = { root, body, head, wings };
  rig.idle = (t) => { body.position.y = 0.4 + Math.sin(t * 2.2) * 0.12; wings.forEach(([w, sx]) => { w.rotation.y = -sx * (0.35 + Math.sin(t * 5) * 0.35); }); };
  root.scale.setScalar(1.35);
  return finish(rig, 'flyer', 3.1);
}

function lord() {
  const root = group(null);
  const body = group(root);
  const legL = group(body, [-0.22, 0.45, 0]); const legR = group(body, [0.22, 0.45, 0]);
  for (const l of [legL, legR]) { part(l, G.cap, toon(BONE), [0, -0.2, 0], [0.08, 0.18, 0.08]); part(l, G.sph, toon(BONE), [0, -0.42, 0.06], [0.12, 0.06, 0.16]); }
  part(body, G.sph, toon(0x3a1d2e), [0, 0.55, 0], [0.42, 0.2, 0.32]);
  part(body, G.sph, toon(BONE), [0, 0.95, 0], [0.42, 0.4, 0.32]);
  for (let i = 0; i < 4; i++) part(body, G.torus, toon(0xe8dcc8), [0, 0.82 + i * 0.1, 0.02], [0.36 - i * 0.02, 0.36 - i * 0.02, 0.27], { rot: [Math.PI / 2, 0, 0], ol: 0.02 });
  // su hígado colgando (el toque gore del señor de los muertos)
  const liver = part(body, G.sph, toon(0x9b1020, { emissive: 0x400008, ei: 0.4 }), [0.08, 0.72, 0.3], [0.13, 0.15, 0.08]);
  part(body, G.cyl, toon(0x9b1020), [0.08, 0.84, 0.3], [0.015, 0.12, 0.015], { outline: false });
  const armL = group(body, [-0.48, 1.18, 0]); const armR = group(body, [0.48, 1.18, 0]);
  for (const [a, sx] of [[armL, -1], [armR, 1]]) {
    part(a, G.cap, toon(BONE), [0, -0.22, 0], [0.07, 0.2, 0.07]);
    for (let f = 0; f < 3; f++) part(a, G.cone, toon(BONE), [(f - 1) * 0.05, -0.52, 0], [0.025, 0.1, 0.025], { rot: [Math.PI, 0, 0], ol: 0.012 });
    a.rotation.z = sx * 0.25;
  }
  const staff = group(armR, [0, -0.45, 0.05]);
  part(staff, G.cyl, toon(0x3b2416), [0, 0.3, 0], [0.04, 1.6, 0.04]);
  skull(staff, [0, 1.15, 0], 0.13, { eye: 0xff3355 });
  const head = skull(body, [0, 1.75, 0.02], 0.5, { eye: 0xff2233, bone: 0xf2e8d6 });
  teeth(head, -0.36, 0.42, 6, 0.06);
  const crown = group(head, [0, 0.28, -0.12]);
  for (let i = 0; i < 9; i++) { const a = (i - 4) * 0.22; part(crown, G.cone, toon(i % 2 ? 0x4a2e1e : 0x1a1a1a), [Math.sin(a) * 0.45, 0.3 + Math.cos(a) * 0.2, -0.05], [0.07, 0.6, 0.03], { rot: [-0.2, 0, -a] }); }
  part(crown, G.torus, toon(0xffa31a), [0, 0.05, 0.12], [0.5, 0.5, 0.45], { rot: [Math.PI / 2, 0, 0], ol: 0.02 });
  for (const sx of [-1, 1]) part(head, G.cyl, toon(0xffa31a), [sx * 0.52, -0.05, 0], [0.12, 0.03, 0.12], { rot: [0, 0, Math.PI / 2] });
  const aura = part(root, G.sph, glow(0xff1030, 0.16), [0, 1.3, 0], [1.3, 1.6, 1.1], { outline: false, shadow: false });
  aura.visible = false;
  root.scale.setScalar(1.25);
  const rig = { root, body, head, armL, armR, legL, legR, liver, aura };
  rig.idle = (t) => { body.position.y = Math.sin(t * 1.8) * 0.03; liver.rotation.z = Math.sin(t * 3) * 0.3; head.rotation.z = Math.sin(t * 0.8) * 0.06; if (aura.visible) aura.scale.setScalar(1.25 + Math.sin(t * 4) * 0.08); };
  rig.walk = (ph, amt) => { legL.rotation.x = Math.sin(ph) * 0.6 * amt; legR.rotation.x = -Math.sin(ph) * 0.6 * amt; };
  return finish(rig, 'walker', 3.0);
}

const BUILDERS = {
  perro_sombra: () => dog({ fur: 0x3b2d50, belly: 0x5a4675, eye: 0xff5577 }),
  anima_errante: ghost,
  calavera_maldita: skullCandle,
  ahuizotl: () => dog({ fur: 0x2c6e8f, belly: 0x8fd6e0, eye: 0xffe14a, tailHand: true, fins: true, scale: 1.7 }),
  viento_obsidiana: tornado,
  guerrero_caido: warrior,
  murcielago: bat,
  itzpapalotl: butterfly,
  jaguar: () => dog({ fur: 0xf2a33a, belly: 0xffe2b0, eye: 0x7dff6a, spots: 0x3a2410, ears: 'round', scale: 1.15 }),
  serpiente: snake,
  tzitzimitl,
  mictlantecuhtli: lord,
};
// el estado trae el nombre del enemigo, no su id
const BY_NAME = {
  'Perro Sombra': 'perro_sombra', 'Ánima Errante': 'anima_errante', 'Calavera Maldita': 'calavera_maldita', 'Ahuízotl': 'ahuizotl',
  'Viento de Obsidiana': 'viento_obsidiana', 'Guerrero Caído': 'guerrero_caido', 'Murciélago de Obsidiana': 'murcielago', 'Itzpapálotl': 'itzpapalotl',
  'Jaguar Devorador': 'jaguar', 'Serpiente de Aguas Negras': 'serpiente', 'Tzitzimitl': 'tzitzimitl', 'Mictlantecuhtli': 'mictlantecuhtli',
  // nombres en inglés (los de arriba quedan para partidas guardadas antes de traducir)
  'Shadow Dog': 'perro_sombra', 'Wandering Soul': 'anima_errante', 'Cursed Skull': 'calavera_maldita', 'Obsidian Wind': 'viento_obsidiana', 'Fallen Warrior': 'guerrero_caido', 'Obsidian Bat': 'murcielago', 'Devouring Jaguar': 'jaguar', 'Black Water Serpent': 'serpiente',
};
export function makeEnemy(name) {
  const b = BUILDERS[BY_NAME[name]] || BUILDERS.perro_sombra;
  return b();
}

// ───────────────────────── mercader de la tienda ─────────────────────────
export function makeMerchant() {
  const root = group(null);
  const body = group(root);
  part(body, G.cone, toon(0x1fc9a0), [0, 0.6, 0], [0.42, 0.55, 0.38]);
  const head = skull(body, [0, 1.2, 0], 0.36, { eye: 0x7dff6a, sugar: [0xe0338a, 0xffa31a, 0x1fc9a0] });
  part(head, G.cyl, toon(0xe9c46a), [0, 0.3, 0], [0.75, 0.04, 0.75]);
  part(head, G.cone, toon(0xe9c46a), [0, 0.52, 0], [0.32, 0.42, 0.32]);
  part(head, G.torus, toon(0xe0338a), [0, 0.36, 0], [0.33, 0.33, 0.33], { rot: [Math.PI / 2, 0, 0], ol: 0.02 });
  for (const sx of [-1, 1]) part(head, G.cap, toon(INK), [sx * 0.12, -0.22, 0.33], [0.035, 0.09, 0.035], { rot: [0, 0, sx * 1.2], outline: false });
  const rig = { root, body, head };
  rig.idle = (t) => { head.rotation.z = Math.sin(t * 1.5) * 0.08; body.position.y = Math.sin(t * 2) * 0.02; };
  return finish(rig, 'walker', 1.9);
}
