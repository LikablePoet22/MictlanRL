// Cuartos 3D: piso con baldosas, paredes, puertas (con rejas que bajan en las peleas),
// decoración según el piso del Mictlán y el contenido de cada tipo de sala.
import { THREE, toon, glow, G, part, group, textSprite, rng, tween, ease } from './kit.js';
import { makeMerchant } from './models.js';

export const W = 13, D = 8; // x de -6.5 a 6.5, z de -4 a 4 (la cámara ve desde +z)
const HX = W / 2, HZ = D / 2;

export const THEMES = {
  1: { tiles: ['#3d5a5c', '#36504f', '#41605f'], grout: '#22323a', wall: 0x43385a, trim: 0x5f4f80, fog: 0x161d2c, sky: 0xa6dcff, ground: 0x2a1f38, accent: 0x4fd1c5, key: 0xfff0dd },
  2: { tiles: ['#3b3344', '#342d3d', '#40374a'], grout: '#1f1a26', wall: 0x2b2336, trim: 0x4a3b60, fog: 0x1a1220, sky: 0xd4b8ff, ground: 0x1f1428, accent: 0xb57cff, key: 0xffe6f0 },
  3: { tiles: ['#1f2a26', '#1a2420', '#24302b'], grout: '#0d1311', wall: 0x1a1b26, trim: 0x2c2e40, fog: 0x07090c, sky: 0x7fa0a0, ground: 0x0a0c10, accent: 0xff6a3d, key: 0xffd8b0 },
};
export const DOORS = {
  north: { pos: new THREE.Vector3(0, 0, -HZ), inside: new THREE.Vector3(0, 0, -HZ + 0.9), outside: new THREE.Vector3(0, 0, -HZ - 1.4), rotY: 0 },
  south: { pos: new THREE.Vector3(0, 0, HZ), inside: new THREE.Vector3(0, 0, HZ - 0.9), outside: new THREE.Vector3(0, 0, HZ + 2.2), rotY: 0 },
  east: { pos: new THREE.Vector3(HX, 0, 0), inside: new THREE.Vector3(HX - 0.9, 0, 0), outside: new THREE.Vector3(HX + 1.4, 0, 0), rotY: Math.PI / 2 },
  west: { pos: new THREE.Vector3(-HX, 0, 0), inside: new THREE.Vector3(-HX + 0.9, 0, 0), outside: new THREE.Vector3(-HX - 1.4, 0, 0), rotY: Math.PI / 2 },
};
export const OPPOSITE = { north: 'south', south: 'north', east: 'west', west: 'east' };
export const ROOM_ICON = { treasure: '👑', shop: '💰', grave: '🪦', altar: '🌑', boss: '💀' };

const texCache = new Map();
function floorTexture(theme, floor) {
  if (texCache.has(floor)) return texCache.get(floor);
  const c = document.createElement('canvas'); c.width = 1024; c.height = 640;
  const ctx = c.getContext('2d');
  const r = rng('floor' + floor);
  ctx.fillStyle = theme.grout; ctx.fillRect(0, 0, c.width, c.height);
  const tw = 1024 / 13, th = 640 / 8;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 13; x++) {
    ctx.fillStyle = theme.tiles[Math.floor(r() * theme.tiles.length)];
    ctx.beginPath(); ctx.roundRect(x * tw + 3, y * th + 3, tw - 6, th - 6, 10); ctx.fill();
    if (r() < 0.25) { ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x * tw + r() * tw, y * th + 6); ctx.lineTo(x * tw + r() * tw, y * th + th - 6); ctx.stroke(); }
    if (r() < 0.12) { ctx.fillStyle = 'rgba(255,255,255,.05)'; ctx.beginPath(); ctx.arc(x * tw + tw / 2, y * th + th / 2, tw * 0.25, 0, 7); ctx.fill(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  texCache.set(floor, t);
  return t;
}

// Construye un cuarto. info = { id, type, floor, exits: {dir: {type}|null}, contents, locked }
export function buildRoom(info) {
  const theme = THEMES[info.floor] || THEMES[1];
  const r = rng(info.id);
  const root = group(null);
  const animated = []; // funciones (t) para decoración que se mueve
  const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshToonMaterial({ map: floorTexture(theme, info.floor) }));
  floorMesh.rotation.x = -Math.PI / 2; floorMesh.receiveShadow = true;
  root.add(floorMesh);
  // suelo oscuro alrededor (para que las puertas "den" a algo)
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: theme.fog }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.02; root.add(outer);
  const decals = group(root); // aquí se pegan las manchas de sangre

  // ───── paredes (atrás y a los lados) ─────
  const wallMat = toon(theme.wall), trimMat = toon(theme.trim);
  const wallH = 2.6;
  const wall = (x, z, w, d) => { const m = part(root, G.box, wallMat, [x, wallH / 2, z], [w, wallH, d], { ol: 0.02 }); m.receiveShadow = true; return m; };
  const hasN = !!info.exits.north, hasE = !!info.exits.east, hasW = !!info.exits.west;
  const gap = 1.7;
  // con puerta: dos tramos, de la esquina hasta el hueco (centro = (borde + hueco/2) / 2)
  if (hasN) { wall(-(HX + gap / 2) / 2, -HZ - 0.15, HX - gap / 2, 0.3); wall((HX + gap / 2) / 2, -HZ - 0.15, HX - gap / 2, 0.3); } else wall(0, -HZ - 0.15, W, 0.3);
  for (const [sx, has] of [[1, hasE], [-1, hasW]]) {
    if (has) { wall(sx * (HX + 0.15), -(HZ + gap / 2) / 2, 0.3, HZ - gap / 2); wall(sx * (HX + 0.15), (HZ + gap / 2) / 2, 0.3, HZ - gap / 2); } else wall(sx * (HX + 0.15), 0, 0.3, D);
  }
  part(root, G.box, trimMat, [0, wallH + 0.08, -HZ - 0.15], [W + 0.6, 0.16, 0.42], { ol: 0.02 });
  for (const sx of [-1, 1]) part(root, G.box, trimMat, [sx * (HX + 0.15), wallH + 0.08, 0], [0.42, 0.16, D + 0.6], { ol: 0.02 });
  // pilares en las esquinas
  for (const sx of [-1, 1]) part(root, G.box, trimMat, [sx * (HX + 0.1), wallH / 2 + 0.1, -HZ - 0.1], [0.55, wallH + 0.2, 0.55], { ol: 0.02 });

  // ───── puertas ─────
  const doors = {};
  for (const [dir, ex] of Object.entries(info.exits)) {
    if (!ex) continue;
    const d = DOORS[dir];
    const g = group(root, [d.pos.x, 0, d.pos.z]);
    g.rotation.y = d.rotY;
    if (dir !== 'south') {
      for (const sx of [-1, 1]) part(g, G.box, trimMat, [sx * (gap / 2 + 0.15), 1.1, 0], [0.32, 2.2, 0.5]);
      part(g, G.box, trimMat, [0, 2.3, 0], [gap + 0.65, 0.32, 0.55]);
      const hole = new THREE.Mesh(G.plane, new THREE.MeshBasicMaterial({ color: 0x07040a }));
      hole.scale.set(gap, 2.15, 1); hole.position.set(0, 1.07, -0.12 * (dir === 'north' ? 1 : 1));
      if (dir === 'east') hole.rotation.y = Math.PI;
      g.add(hole);
    } else {
      // la puerta de abajo: dos postes bajos y un caminito de pétalos
      for (const sx of [-1, 1]) part(g, G.cyl, trimMat, [sx * 1.1, 0.35, -0.2], [0.18, 0.7, 0.18]);
    }
    // rejas (bajan cuando empieza una pelea)
    const bars = group(g, [0, 3.2, 0]);
    for (let i = 0; i < 5; i++) part(bars, G.cyl, toon(0x2a2233), [(i - 2) * 0.36, 0, 0.05], [0.05, 2.2, 0.05], { ol: 0.02 });
    part(bars, G.box, toon(0x2a2233), [0, -0.9, 0.05], [1.7, 0.08, 0.08], { ol: 0.02 });
    bars.visible = false;
    bars.userData.skip = dir === 'south'; // la puerta de abajo queda frente a la cámara: sin rejas para no tapar la escena
    // letrero con el emoji si la sala de al lado es especial
    if (ROOM_ICON[ex.type]) {
      const s = textSprite(ROOM_ICON[ex.type], { emoji: true, px: 96, scale: 0.75 });
      s.position.set(d.pos.x * 0.96, dir === 'south' ? 1.4 : 3.05, d.pos.z * 0.96);
      root.add(s);
      animated.push((t) => { s.position.y = (dir === 'south' ? 1.4 : 3.05) + Math.sin(t * 2.5 + d.pos.x) * 0.08; });
    }
    doors[dir] = { ...d, bars, group: g };
  }
  const setLocked = (locked, animate = true) => {
    for (const d of Object.values(doors)) {
      if (d.bars.userData.skip) continue;
      if (locked) {
        d.bars.visible = true;
        if (animate) tween(0.35, (p) => { d.bars.position.y = 3.2 - p * 2.1; }, ease.bounce); else d.bars.position.y = 1.1;
      } else if (d.bars.visible) {
        if (animate) tween(0.5, (p) => { d.bars.position.y = 1.1 + p * 2.1; }).then(() => { d.bars.visible = false; }); else d.bars.visible = false;
      }
    }
  };

  // ───── decoración del piso ─────
  decorate(root, info, theme, r, animated);
  // ───── contenido según el tipo de sala ─────
  const contents = group(root);
  fillContents(contents, info, theme, animated);

  return {
    root, decals, doors, setLocked, contents, theme,
    update: (t) => { for (const f of animated) f(t); },
    rebuildContents(newInfo) {
      while (contents.children.length) contents.remove(contents.children[0]);
      const a = [];
      fillContents(contents, newInfo, theme, a);
      animated.push(...a);
    },
  };
}

// ───────────────────────── decoración ─────────────────────────
function papelPicado(root, z, y, r) {
  const colors = [0xe0338a, 0xffa31a, 0x1fc9a0, 0x9b5de5, 0x2f7fff, 0xffe14a];
  const n = 14;
  const g = group(root, [0, y, z]);
  part(g, G.cyl, toon(0x1a0d1f), [0, 0.32, 0], [0.012, W - 0.6, 0.012], { rot: [0, 0, Math.PI / 2], outline: false });
  for (let i = 0; i < n; i++) {
    const x = -HX + 0.6 + i * ((W - 1.2) / (n - 1));
    const sag = -Math.sin((i / (n - 1)) * Math.PI) * 0.18;
    const f = new THREE.Mesh(G.plane, new THREE.MeshToonMaterial({ color: colors[Math.floor(r() * colors.length)], side: THREE.DoubleSide }));
    f.scale.set(0.42, 0.5, 1);
    f.position.set(x, sag, 0.02);
    g.add(f);
  }
  return g;
}
function candle(parent, p, h = 0.35, color = 0xf4e9d0, flame = 0xffb020, animated) {
  const g = group(parent, p);
  part(g, G.cyl, toon(color), [0, h / 2, 0], [0.07, h, 0.07], { ol: 0.02 });
  const f = part(g, G.cone, glow(flame), [0, h + 0.08, 0], [0.045, 0.12, 0.045], { outline: false });
  const halo = textSprite('●', { color: '#ffb84a', px: 64, scale: 0.35, stroke: false });
  halo.material.opacity = 0.35; halo.position.set(0, h + 0.1, 0); g.add(halo);
  const ph = p[0] * 3 + p[2];
  animated?.push((t) => { f.scale.y = 0.12 + Math.sin(t * 15 + ph) * 0.025; f.position.x = Math.sin(t * 9 + ph) * 0.008; });
  return g;
}
function marigold(parent, p, s = 1) {
  const g = group(parent, p);
  for (let i = 0; i < 6; i++) part(g, G.sphLo, toon(i % 2 ? 0xffa31a : 0xff8c00), [Math.cos(i) * 0.06 * s, 0.05 * s + Math.sin(i * 2) * 0.03 * s, Math.sin(i) * 0.06 * s], 0.065 * s, { ol: 0.015 });
  return g;
}
function bone(parent, p, rot) {
  const b = group(parent, p);
  b.rotation.y = rot;
  const m = toon(0xe9dcc4);
  part(b, G.cyl, m, [0, 0.04, 0], [0.035, 0.28, 0.035], { rot: [0, 0, Math.PI / 2], ol: 0.015 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) part(b, G.sphLo, m, [sx * 0.15, 0.04, sz * 0.035], 0.05, { ol: 0.012 });
}
function miniSkull(parent, p, s = 0.14, color = 0xe9dcc4) {
  const h = group(parent, p);
  part(h, G.sph, toon(color), [0, s, 0], [s, s * 0.9, s * 0.9], { ol: 0.02 });
  for (const sx of [-1, 1]) part(h, G.sph, toon(0x1a0d1f), [sx * s * 0.36, s * 1.0, s * 0.75], [s * 0.25, s * 0.3, s * 0.12], { outline: false });
  return h;
}
function decorate(root, info, theme, r, animated) {
  papelPicado(root, -HZ + 0.05, 2.05, r);
  // pétalos de cempasúchil regados
  const petalMat = toon(0xffa31a);
  for (let i = 0; i < 26; i++) {
    const m = new THREE.Mesh(G.disk, petalMat);
    m.rotation.x = -Math.PI / 2; m.rotation.z = r() * 6;
    m.scale.setScalar(0.05 + r() * 0.05);
    m.position.set(r.range(-HX + 0.4, HX - 0.4), 0.008, r.range(-HZ + 0.4, HZ - 0.3));
    root.add(m);
  }
  // velas en las esquinas de atrás
  for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) candle(root, [sx * (HX - 0.5 - i * 0.22), 0, -HZ + 0.4 + (i % 2) * 0.2], 0.22 + i * 0.12, 0xf4e9d0, 0xffb020, animated);
  const spots = () => { // posiciones cerca de las paredes, lejos del centro de pelea
    const side = r() < 0.5 ? -1 : 1;
    return r() < 0.5 ? [r.range(-HX + 0.6, HX - 0.6), 0, -HZ + r.range(0.4, 1.0)] : [side * r.range(HX - 1.1, HX - 0.5), 0, r.range(-HZ + 0.6, HZ - 0.8)];
  };
  if (info.floor === 1) {
    for (let i = 0; i < 4; i++) { // juncos del río
      const g = group(root, spots());
      for (let j = 0; j < 5; j++) part(g, G.cyl, toon(0x2f6b4f), [r.range(-0.15, 0.15), 0.35, r.range(-0.15, 0.15)], [0.025, r.range(0.5, 0.9), 0.025], { rot: [r.range(-0.2, 0.2), 0, r.range(-0.2, 0.2)], ol: 0.012 });
      animated.push((t) => { g.rotation.z = Math.sin(t * 1.5 + i) * 0.05; });
    }
    for (let i = 0; i < 3; i++) { // charcos
      const m = new THREE.Mesh(G.disk, new THREE.MeshToonMaterial({ color: 0x2b6f8f, transparent: true, opacity: 0.75 }));
      m.rotation.x = -Math.PI / 2; m.scale.set(r.range(0.5, 1.0), r.range(0.3, 0.6), 1);
      const p = spots(); m.position.set(p[0], 0.01, p[2]); root.add(m);
    }
    for (let i = 0; i < 5; i++) bone(root, spots(), r() * 6);
  } else if (info.floor === 2) {
    for (let i = 0; i < 6; i++) { // cúmulos de obsidiana
      const g = group(root, spots());
      for (let j = 0; j < 4; j++) part(g, G.cone, toon(0x14121c, { emissive: 0x3a1860, ei: 0.5 }), [r.range(-0.25, 0.25), 0.25, r.range(-0.25, 0.25)], [r.range(0.08, 0.16), r.range(0.35, 0.8), r.range(0.08, 0.16)], { rot: [r.range(-0.4, 0.4), 0, r.range(-0.4, 0.4)], ol: 0.015 });
    }
    for (let i = 0; i < 4; i++) part(root, G.sph, toon(0x4a4256), spots(), [r.range(0.2, 0.4), r.range(0.15, 0.3), r.range(0.2, 0.4)], { ol: 0.02 });
    for (let i = 0; i < 3; i++) bone(root, spots(), r() * 6);
  } else {
    for (let i = 0; i < 3; i++) { // aguas negras
      const m = new THREE.Mesh(G.disk, new THREE.MeshStandardMaterial({ color: 0x050608, roughness: 0.05, metalness: 0.6 }));
      m.rotation.x = -Math.PI / 2; m.scale.set(r.range(0.6, 1.2), r.range(0.4, 0.8), 1);
      const p = spots(); m.position.set(p[0], 0.012, p[2]); root.add(m);
    }
    for (let i = 0; i < 4; i++) { const p = spots(); const g = group(root, p); for (let j = 0; j < 3; j++) miniSkull(g, [r.range(-0.2, 0.2), j * 0.05, r.range(-0.2, 0.2)], 0.12); }
    for (let i = 0; i < 6; i++) candle(root, spots(), r.range(0.2, 0.5), 0x2a2030, 0xff5a2a, animated);
  }
}

// ───────────────────────── contenido de cada sala ─────────────────────────
function floatingItem(parent, emoji, p, animated, label) {
  const s = textSprite(emoji, { emoji: true, px: 128, scale: 0.85 });
  s.position.set(...p);
  parent.add(s);
  const y0 = p[1];
  animated.push((t) => { s.position.y = y0 + Math.sin(t * 2 + p[0]) * 0.1; });
  if (label) { const l = textSprite(label.text, { px: 48, scale: 0.32, color: label.color ?? '#fff', bg: 'rgba(20,10,30,.75)', stroke: false }); l.position.set(p[0], p[1] - 0.75, p[2] + 0.1); parent.add(l); }
  return s;
}
function pedestal(parent, p, color = 0x5f4f80) {
  const g = group(parent, p);
  part(g, G.cyl, toon(color), [0, 0.45, 0], [0.42, 0.9, 0.42]);
  part(g, G.cyl, toon(0xffa31a), [0, 0.92, 0], [0.48, 0.08, 0.48], { ol: 0.02 });
  const ring = new THREE.Mesh(G.torus, glow(0xffd36a, 0.7));
  ring.rotation.x = Math.PI / 2; ring.scale.set(0.4, 0.4, 0.2); ring.position.y = 1.0;
  g.add(ring);
  return g;
}
function fillContents(g, info, theme, animated) {
  const c = info.contents || {};
  const t = info.type;
  if (t === 'start') {
    const o = group(g, [-4.4, 0, -3.1]); // pequeña ofrenda
    part(o, G.box, toon(0x6b3f2a), [0, 0.2, 0], [1.4, 0.4, 0.8]);
    part(o, G.box, toon(0x6b3f2a), [0, 0.55, -0.12], [1.0, 0.3, 0.55]);
    part(o, G.box, toon(0xe0338a), [0, 0.42, 0.25], [1.42, 0.04, 0.32], { ol: 0.01 });
    part(o, G.box, toon(0x2a2030), [0, 0.95, -0.2], [0.4, 0.5, 0.05]);
    part(o, G.box, toon(0xffe2b0), [0, 0.95, -0.17], [0.3, 0.38, 0.02], { outline: false });
    for (const x of [-0.55, -0.2, 0.2, 0.55]) marigold(o, [x, 0.42, 0.2], 1);
    candle(o, [-0.35, 0.7, -0.05], 0.25, 0xf4e9d0, 0xffb020, animated);
    candle(o, [0.35, 0.7, -0.05], 0.3, 0xf4e9d0, 0xffb020, animated);
    for (let i = 0; i < 10; i++) marigold(g, [Math.sin(i) * 0.4, 0, 3.6 - i * 0.35], 0.8);
  }
  if (t === 'treasure' && c.treasure) {
    c.treasure.forEach((tr, i) => {
      const x = i === 0 ? -1.8 : 1.8;
      pedestal(g, [x, 0, -1.6]);
      floatingItem(g, tr.item.emoji, [x, 1.75, -1.6], animated, { text: `${tr.choice}`, color: '#ffd36a' });
    });
  }
  if (c.pedestal) {
    pedestal(g, [-2.2, 0, -2.2], 0x3b2d50);
    floatingItem(g, c.pedestal.emoji, [-2.2, 1.75, -2.2], animated, { text: 'botín del jefe', color: '#ffd36a' });
  }
  if (c.trapdoor) {
    const h = group(g, [2.6, 0, 1.2]);
    const hole = new THREE.Mesh(G.disk, new THREE.MeshBasicMaterial({ color: 0x000000 }));
    hole.rotation.x = -Math.PI / 2; hole.scale.setScalar(0.85); hole.position.y = 0.015; h.add(hole);
    const rim = new THREE.Mesh(G.torus, glow(0x9b5de5, 0.9));
    rim.rotation.x = Math.PI / 2; rim.scale.set(0.88, 0.88, 0.5); rim.position.y = 0.03; h.add(rim);
    const swirl = group(h, [0, 0.05, 0]);
    for (let i = 0; i < 6; i++) part(swirl, G.sphLo, glow(0xd4b8ff, 0.8), [Math.cos(i) * 0.5, 0, Math.sin(i) * 0.5], 0.05, { outline: false });
    animated.push((tt) => { swirl.rotation.y = tt * 2; rim.scale.setScalar(0.85 + Math.sin(tt * 3) * 0.04); });
    h.userData.trapdoor = true;
    g.userData.trapdoorPos = new THREE.Vector3(2.6, 0, 1.2);
  }
  if (t === 'shop' && c.shop) {
    const st = group(g, [0, 0, -2.5]);
    part(st, G.box, toon(0x8a5a2b), [0, 0.45, 0], [4.2, 0.9, 1.1]);
    part(st, G.box, toon(0xe0338a), [0, 0.88, 0.56], [4.25, 0.12, 0.04], { ol: 0.01 });
    for (const sx of [-1, 1]) part(st, G.cyl, toon(0x6b3f2a), [sx * 2.0, 1.4, -0.4], [0.07, 2.8, 0.07]);
    for (let i = 0; i < 7; i++) part(st, G.box, toon(i % 2 ? 0xffe2b0 : 0x1fc9a0), [-1.8 + i * 0.6, 2.75, -0.3], [0.6, 0.1, 1.3], { rot: [0.25, 0, 0], ol: 0.01 });
    const mer = makeMerchant();
    mer.root.position.set(0, 0, -0.95);
    st.add(mer.root);
    animated.push((tt) => mer.idle(tt));
    c.shop.forEach((s, i) => {
      const x = (i - 1) * 1.35;
      const emoji = typeof s.what === 'object' && s.what ? s.what.emoji : i === 0 ? '🕯️' : '🫔';
      if (!s.sold) floatingItem(st, emoji, [x, 1.55, 0.15], animated, { text: `${s.slot} · ${s.price} ◆`, color: '#1fc9a0' });
      else { const l = textSprite('VENDIDO', { px: 48, scale: 0.3, color: '#8f80a6' }); l.position.set(x, 1.2, 0.3); st.add(l); }
    });
  }
  if (t === 'grave' || c.tomb) {
    const tb = group(g, [0, 0, -2.6]);
    part(tb, G.box, toon(0x6e6a7c), [0, 0.75, 0], [1.3, 1.5, 0.3]);
    part(tb, G.cyl, toon(0x6e6a7c), [0, 1.5, 0], [0.65, 0.3, 0.65], { rot: [Math.PI / 2, 0, 0] });
    part(tb, G.box, toon(0x4a4656), [0, 0.06, 0.1], [1.7, 0.12, 0.7]);
    part(tb, G.box, toon(0x3b2d50), [0, 1.0, 0.16], [0.08, 0.6, 0.02], { outline: false });
    part(tb, G.box, toon(0x3b2d50), [0, 1.12, 0.16], [0.4, 0.08, 0.02], { outline: false });
    if (c.tomb) {
      const n = textSprite(c.tomb.fallenAgent, { px: 48, scale: 0.28, color: '#efe6d8', bg: 'rgba(20,10,30,.6)', stroke: false });
      n.position.set(0, 0.55, 0.3); tb.add(n);
      floatingItem(tb, c.tomb.chooseOne.relic.item.emoji, [-1.9, 1.6, 0.4], animated, { text: 'reliquia', color: '#5aa9ff' });
      const fl = group(tb, [1.9, 1.15, 0.4]);
      const flame = part(fl, G.cone, glow(0xff7a1a, 0.95), [0, 0.3, 0], [0.22, 0.6, 0.22], { outline: false });
      const core = part(fl, G.cone, glow(0xffe14a), [0, 0.22, 0.02], [0.12, 0.35, 0.12], { outline: false });
      animated.push((tt) => { flame.scale.y = 0.6 + Math.sin(tt * 9) * 0.08; core.scale.y = 0.35 + Math.sin(tt * 13) * 0.05; fl.position.y = 1.15 + Math.sin(tt * 2) * 0.06; });
      const l = textSprite('tonalli', { px: 48, scale: 0.32, color: '#ffa31a', bg: 'rgba(20,10,30,.75)', stroke: false }); l.position.set(1.9, 0.75, 0.5); tb.add(l);
    }
    for (const x of [-0.75, -0.45, 0.45, 0.75]) marigold(tb, [x, 0.12, 0.35], 1.1);
    candle(tb, [-0.95, 0.12, 0.2], 0.3, 0xf4e9d0, 0xffb020, animated);
    candle(tb, [0.95, 0.12, 0.2], 0.4, 0xf4e9d0, 0xffb020, animated);
  }
  if (t === 'altar' || c.altar) {
    const al = group(g, [0, 0, -2.6]);
    part(al, G.box, toon(0x120c16), [0, 0.5, 0], [2.8, 1.0, 1.1]);
    part(al, G.box, toon(0x9b1020), [0, 1.01, 0.1], [2.85, 0.05, 0.9], { ol: 0.01 });
    part(al, G.box, toon(0x9b1020), [0, 0.6, 0.56], [0.9, 0.8, 0.02], { outline: false });
    for (const sx of [-1, 1]) { candle(al, [sx * 1.25, 1.02, -0.2], 0.6, 0x1a1420, 0xff2a3a, animated); candle(al, [sx * 1.0, 1.02, -0.35], 0.4, 0x1a1420, 0xff2a3a, animated); miniSkull(al, [sx * 1.5, 0, 0.7], 0.16); }
    const light = new THREE.PointLight(0xff2040, 3, 7); light.position.set(0, 2.2, -1.6); g.add(light);
    animated.push((tt) => { light.intensity = 2.6 + Math.sin(tt * 7) * 0.5; });
    if (c.altar) c.altar.pacts.forEach((p, i, arr) => {
      const x = (i - (arr.length - 1) / 2) * 1.3;
      floatingItem(al, p.item.emoji, [x, 1.85, 0.1], animated, { text: `${p.slot} · ${p.costMaxHearts ? `−${p.costMaxHearts} ❤ máx` : 'gratis'}`, color: p.costMaxHearts ? '#ff6b7a' : '#ffa31a' });
    });
  }
  if (t === 'boss') {
    const tz = group(g, [2.6, 0, -3.5]); // tzompantli
    for (const sx of [-1, 1]) part(tz, G.cyl, toon(0x4a2e1e), [sx * 1.4, 1.1, 0], [0.08, 2.2, 0.08]);
    for (let row = 0; row < 3; row++) {
      part(tz, G.cyl, toon(0x4a2e1e), [0, 0.7 + row * 0.6, 0.05], [0.04, 2.9, 0.04], { rot: [0, 0, Math.PI / 2] });
      for (let i = 0; i < 6; i++) miniSkull(tz, [-1.15 + i * 0.46, 0.55 + row * 0.6, 0.1], 0.15);
    }
  }
}
