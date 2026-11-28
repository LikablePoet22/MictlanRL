// Gore de caricatura: gotas de sangre con física simple, manchas que se quedan en el piso,
// huesitos y ojitos que rebotan, números de daño, corazones de curación y chispas.
// Las manchas y huesos se guardan por cuarto: si vuelves, siguen ahí.
import { THREE, toon, glow, G, part, group, textSprite, disposeSprite, tween, ease } from './kit.js';

const BLOOD = [0xd0102a, 0xb00820, 0xe8203a];
const parts = []; // partículas vivas { obj, v, spin, life, kind, onLand }
let scene = null;
let floorGroup = null; // grupo del cuarto actual donde se pegan las manchas
let memory = null;     // { splats: [], bones: [] } del cuarto actual
const roomMemory = new Map();

export function initGore(s) { scene = s; }
export function setRoomFloor(roomId, g) {
  floorGroup = g;
  if (!roomMemory.has(roomId)) roomMemory.set(roomId, { splats: [], bones: [] });
  memory = roomMemory.get(roomId);
  for (const sp of memory.splats) addSplat(sp.x, sp.z, sp.s, sp.c, sp.r, false);
  for (const b of memory.bones) addBone(b.x, b.z, b.r, false);
}
export function clearParticles() { for (const p of parts) { scene.remove(p.obj); if (p.obj.isSprite) disposeSprite(p.obj); } parts.length = 0; }

const splatGeo = new THREE.CircleGeometry(1, 14);
const splatMats = new Map();
const splatMat = (c) => {
  if (!splatMats.has(c)) splatMats.set(c, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  return splatMats.get(c);
};
const dropMats = BLOOD.map((c) => toon(c));
function addSplat(x, z, s, c, r, remember = true) {
  if (!floorGroup) return;
  const m = new THREE.Mesh(splatGeo, splatMat(c));
  m.rotation.x = -Math.PI / 2; m.rotation.z = r;
  m.position.set(x, 0.012 + Math.random() * 0.004, z);
  m.scale.set(s, s * (0.6 + ((r * 7) % 0.4)), 1);
  m.renderOrder = 1;
  floorGroup.add(m);
  // gotitas satélite alrededor de la mancha (look de caricatura)
  for (let i = 0; i < 3; i++) {
    const d = new THREE.Mesh(splatGeo, m.material);
    d.rotation.x = -Math.PI / 2;
    const a = r * 3 + i * 2.1;
    d.position.set(x + Math.cos(a) * s * 1.35, m.position.y, z + Math.sin(a) * s * 1.35);
    d.scale.setScalar(s * 0.18);
    floorGroup.add(d);
  }
  if (remember && memory) { memory.splats.push({ x, z, s, c, r }); if (memory.splats.length > 90) memory.splats.shift(); }
}
function boneMesh() {
  const b = new THREE.Group();
  const m = toon(0xf6efe4);
  part(b, G.cyl, m, [0, 0, 0], [0.035, 0.26, 0.035], { rot: [0, 0, Math.PI / 2], ol: 0.02 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) part(b, G.sphLo, m, [sx * 0.14, 0, sz * 0.035], 0.05, { ol: 0.015 });
  return b;
}
function addBone(x, z, r, remember = true) {
  if (!floorGroup) return;
  const b = boneMesh();
  b.position.set(x, 0.05, z); b.rotation.y = r;
  floorGroup.add(b);
  if (remember && memory) { memory.bones.push({ x, z, r }); if (memory.bones.length > 30) memory.bones.shift(); }
}

const dropGeo = new THREE.SphereGeometry(1, 8, 6);
// chorro de sangre desde un punto, hacia una dirección
export function bloodBurst(pos, n = 14, dir = new THREE.Vector3(0, 1, 0), force = 3.2) {
  for (let i = 0; i < n; i++) {
    const c = BLOOD[i % BLOOD.length];
    const m = new THREE.Mesh(dropGeo, dropMats[i % BLOOD.length]);
    const s = 0.035 + Math.random() * 0.06;
    m.scale.setScalar(s);
    m.position.copy(pos);
    scene.add(m);
    const v = new THREE.Vector3((Math.random() - 0.5) * 2.4, Math.random() * 1.6 + 0.8, (Math.random() - 0.5) * 2.4)
      .addScaledVector(dir, 1.4).normalize().multiplyScalar(force * (0.5 + Math.random() * 0.7));
    parts.push({ obj: m, v, life: 3, kind: 'drop', size: s, color: c });
  }
}
// explosión de gore al morir: sangre, huesos, ojitos
export function gib(pos, scale = 1) {
  bloodBurst(pos, Math.round(34 * scale), new THREE.Vector3(0, 1, 0), 4.2 * Math.sqrt(scale));
  addSplat(pos.x, pos.z, 0.55 * scale + 0.2, 0xa80a22, Math.random() * 6);
  for (let i = 0; i < 3 + Math.round(2 * scale); i++) {
    const b = boneMesh();
    b.position.copy(pos);
    scene.add(b);
    parts.push({ obj: b, v: new THREE.Vector3((Math.random() - 0.5) * 5, 3 + Math.random() * 3, (Math.random() - 0.5) * 5), spin: new THREE.Vector3(Math.random() * 12, Math.random() * 12, Math.random() * 12), life: 4, kind: 'bone' });
  }
  for (let i = 0; i < 2; i++) {
    const e = new THREE.Group();
    part(e, G.sph, toon(0xffffff), [0, 0, 0], 0.09, { ol: 0.02 });
    part(e, G.sph, toon(0x1a0d1f), [0, 0, 0.07], [0.05, 0.05, 0.03], { outline: false });
    e.position.copy(pos);
    scene.add(e);
    parts.push({ obj: e, v: new THREE.Vector3((Math.random() - 0.5) * 4, 4 + Math.random() * 2, (Math.random() - 0.5) * 4), spin: new THREE.Vector3(8, 5, 3), life: 4, kind: 'eye' });
  }
}

// números flotantes
export function floatText(pos, text, o = {}) {
  const sp = textSprite(text, { px: 72, color: o.color ?? '#ffffff', scale: o.scale ?? 0.55, depthTest: false, order: 20 });
  sp.position.copy(pos);
  scene.add(sp);
  const y0 = pos.y;
  const dx = (Math.random() - 0.5) * 0.6;
  tween(o.dur ?? 1.1, (p) => {
    sp.position.y = y0 + p * 1.1;
    sp.position.x = pos.x + dx * p;
    const pop = p < 0.15 ? p / 0.15 * 1.35 : 1.35 - Math.min(0.35, (p - 0.15) * 2);
    sp.scale.set(sp.userData.w0 * pop, sp.userData.h0 * pop, 1);
    sp.material.opacity = p > 0.7 ? 1 - (p - 0.7) / 0.3 : 1;
  }, ease.lin).then(() => { scene.remove(sp); disposeSprite(sp); });
  sp.userData.w0 = sp.scale.x; sp.userData.h0 = sp.scale.y;
}

// chispitas (bloqueo, magia, jade…)
export function sparks(pos, color = 0xbfe4ff, n = 12, force = 3) {
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(dropGeo, glow(color));
    m.scale.setScalar(0.03 + Math.random() * 0.03);
    m.position.copy(pos);
    scene.add(m);
    parts.push({ obj: m, v: new THREE.Vector3((Math.random() - 0.5), Math.random(), (Math.random() - 0.5)).normalize().multiplyScalar(force), life: 0.5 + Math.random() * 0.4, kind: 'spark' });
  }
}
// corazoncitos que suben al curarte
export function hearts(pos, n = 4, emoji = '💖') {
  for (let i = 0; i < n; i++) {
    const sp = textSprite(emoji, { emoji: true, px: 64, scale: 0.35, depthTest: false, order: 19 });
    sp.position.set(pos.x + (Math.random() - 0.5) * 0.8, pos.y + Math.random() * 0.4, pos.z + (Math.random() - 0.5) * 0.4);
    scene.add(sp);
    parts.push({ obj: sp, v: new THREE.Vector3(0, 1.1 + Math.random() * 0.6, 0), life: 1.2, kind: 'float' });
  }
}
// llamita/fuego encima de algo que se quema
export function flames(pos, n = 8) {
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(G.cone, glow(i % 2 ? 0xff7a1a : 0xffc23d, 0.9));
    m.scale.set(0.06, 0.14, 0.06);
    m.position.set(pos.x + (Math.random() - 0.5) * 0.5, pos.y + Math.random() * 0.4, pos.z + (Math.random() - 0.5) * 0.4);
    scene.add(m);
    parts.push({ obj: m, v: new THREE.Vector3(0, 1.4 + Math.random(), 0), life: 0.6 + Math.random() * 0.3, kind: 'spark' });
  }
}

const GRAV = -11;
export function tickGore(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life -= dt;
    const o = p.obj;
    if (p.kind === 'float') { o.position.addScaledVector(p.v, dt); o.material.opacity = Math.min(1, p.life * 1.5); }
    else if (p.kind === 'spark') { o.position.addScaledVector(p.v, dt); p.v.multiplyScalar(0.92); o.scale.multiplyScalar(0.96); }
    else {
      p.v.y += GRAV * dt;
      o.position.addScaledVector(p.v, dt);
      if (p.spin) { o.rotation.x += p.spin.x * dt; o.rotation.y += p.spin.y * dt; o.rotation.z += p.spin.z * dt; }
      const floorY = p.kind === 'drop' ? 0.01 : 0.06;
      if (o.position.y <= floorY) {
        if (p.kind === 'drop') {
          addSplat(o.position.x, o.position.z, p.size * (2.2 + Math.random() * 2.5), p.color, Math.random() * 6);
          p.life = 0;
        } else if (Math.abs(p.v.y) > 1.2) {
          o.position.y = floorY; p.v.y *= -0.35; p.v.x *= 0.6; p.v.z *= 0.6; if (p.spin) p.spin.multiplyScalar(0.5);
        } else {
          // se queda en el piso para siempre (los huesos se recuerdan)
          if (p.kind === 'bone') addBone(o.position.x, o.position.z, o.rotation.y);
          p.life = 0;
          if (p.kind === 'eye') { o.position.y = floorY; floorGroup?.add(o); parts.splice(i, 1); continue; }
        }
      }
    }
    if (p.life <= 0) { scene.remove(o); if (o.isSprite) disposeSprite(o); parts.splice(i, 1); }
  }
}
