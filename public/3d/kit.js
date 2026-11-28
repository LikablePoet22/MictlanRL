// Kit básico de la vista 3D: materiales toon, contorno de caricatura, primitivas,
// sprites de texto/emoji, animaciones (tweens) y un RNG con semilla para decorar.
import * as THREE from 'three';
export { THREE };

// ───────── materiales toon (3 tonos, look de caricatura) ─────────
const grad = (() => {
  const t = new THREE.DataTexture(new Uint8Array([70, 160, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();
export function toon(color, o = {}) {
  return new THREE.MeshToonMaterial({
    color, gradientMap: grad,
    emissive: o.emissive ?? 0x000000, emissiveIntensity: o.ei ?? 1,
    transparent: !!o.opacity && o.opacity < 1, opacity: o.opacity ?? 1,
    side: o.side ?? THREE.FrontSide,
  });
}
export const glow = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });

// ───────── geometrías unitarias compartidas ─────────
export const G = {
  sph: new THREE.SphereGeometry(1, 22, 16),
  sphLo: new THREE.SphereGeometry(1, 10, 8),
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 18),
  cone: new THREE.ConeGeometry(1, 1, 18),
  cap: new THREE.CapsuleGeometry(1, 1, 6, 14),
  torus: new THREE.TorusGeometry(1, 0.18, 10, 28),
  disk: new THREE.CircleGeometry(1, 28),
  plane: new THREE.PlaneGeometry(1, 1),
};
const OUTLINE = new THREE.MeshBasicMaterial({ color: 0x1a0d1f, side: THREE.BackSide });

// part(padre, geometría, material, posición, escala, opciones) -> mesh
export function part(parent, geo, mat, p = [0, 0, 0], s = [1, 1, 1], o = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...p);
  if (typeof s === 'number') m.scale.setScalar(s); else m.scale.set(...s);
  if (o.rot) m.rotation.set(...o.rot);
  m.castShadow = o.shadow ?? true;
  if (o.outline !== false && geo !== G.plane && geo !== G.disk) {
    const ol = new THREE.Mesh(geo, OUTLINE);
    ol.scale.setScalar(1 + (o.ol ?? 0.07) / Math.max(0.05, Math.min(...m.scale.toArray())) * 0.5);
    ol.castShadow = false;
    ol.userData.outline = true;
    m.add(ol);
  }
  parent.add(m);
  return m;
}
export function group(parent, p = [0, 0, 0]) { const g = new THREE.Group(); g.position.set(...p); if (parent) parent.add(g); return g; }

// ojos tiernos: esclerótica + pupila + brillo
export function cuteEyes(parent, { y = 0, z = 0.5, dx = 0.2, r = 0.12, pupil = 0x1a0d1f, sclera = 0xffffff, glowColor = null } = {}) {
  const eyes = [];
  for (const sx of [-1, 1]) {
    const e = group(parent, [sx * dx, y, z]);
    part(e, G.sph, toon(sclera), [0, 0, 0], [r, r * 1.15, r * 0.55], { ol: 0.04 });
    const pm = glowColor ? glow(glowColor) : toon(pupil);
    part(e, G.sph, pm, [0, -r * 0.1, r * 0.42], [r * 0.6, r * 0.72, r * 0.3], { outline: false });
    part(e, G.sph, glow(0xffffff), [r * 0.22, r * 0.25, r * 0.62], [r * 0.2, r * 0.2, r * 0.1], { outline: false });
    eyes.push(e);
  }
  return eyes;
}

// ───────── sprites de texto / emoji ─────────
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
export function textSprite(text, o = {}) {
  const fs = o.px ?? 64;
  const font = o.emoji ? `${fs}px ${EMOJI_FONT}` : `${o.weight ?? 800} ${fs}px "Space Grotesk", system-ui, ${EMOJI_FONT}`;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + fs * 0.6;
  const h = Math.ceil(fs * 1.45);
  c.width = w; c.height = h;
  ctx.font = font;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (o.bg) {
    ctx.fillStyle = o.bg;
    const r = h * 0.3;
    ctx.beginPath(); ctx.roundRect(2, 2, w - 4, h - 4, r); ctx.fill();
  }
  if (o.stroke !== false && !o.emoji) { ctx.lineWidth = fs * 0.16; ctx.strokeStyle = o.stroke ?? '#1a0d1f'; ctx.lineJoin = 'round'; ctx.strokeText(text, w / 2, h / 2 + fs * 0.04); }
  ctx.fillStyle = o.color ?? '#fff';
  ctx.fillText(text, w / 2, h / 2 + fs * 0.04);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: o.depthTest ?? true, depthWrite: false });
  const sp = new THREE.Sprite(mat);
  const sc = o.scale ?? 0.5;
  sp.scale.set(sc * w / h, sc, 1);
  sp.renderOrder = o.order ?? 5;
  return sp;
}
export function disposeSprite(sp) { sp.material.map?.dispose(); sp.material.dispose(); }

// ───────── tweens (animaciones con promesas) ─────────
const tasks = [];
export const clock = { speed: 1, t: 0 };
export const ease = {
  lin: (p) => p,
  inOut: (p) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2),
  out: (p) => 1 - (1 - p) ** 3,
  in: (p) => p * p * p,
  back: (p) => 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2,
  bounce: (p) => { const n = 7.5625, d = 2.75; if (p < 1 / d) return n * p * p; if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75; if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375; return n * (p -= 2.625 / d) * p + 0.984375; },
};
export function tween(dur, fn, e = ease.inOut) {
  return new Promise((res) => { tasks.push({ t: 0, dur: Math.max(0.001, dur), fn, e, res }); });
}
export const wait = (s) => tween(s, () => {});
export function tickTweens(dt) {
  for (let i = tasks.length - 1; i >= 0; i--) {
    const k = tasks[i];
    k.t += dt * clock.speed;
    const p = Math.min(1, k.t / k.dur);
    k.fn(k.e(p), p);
    if (p >= 1) { tasks.splice(i, 1); k.res(); }
  }
}
export function flushTweens() { while (tasks.length) { const k = tasks.pop(); k.fn(k.e(1), 1); k.res(); } }
export const lerp = (a, b, p) => a + (b - a) * p;

// ───────── RNG con semilla (decoración igual cada vez que vuelves al cuarto) ─────────
export function rng(seedStr) {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) { h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  const r = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  r.range = (lo, hi) => lo + r() * (hi - lo);
  r.pick = (arr) => arr[Math.floor(r() * arr.length)];
  return r;
}

export function disposeTree(obj) {
  obj.traverse((o) => {
    if (o.isSprite) disposeSprite(o);
    else if (o.isMesh && o.material && !o.userData.outline && o.material !== OUTLINE) {
      if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose()); else o.material.dispose();
    }
  });
}
