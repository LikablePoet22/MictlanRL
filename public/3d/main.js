// Mictlán 3D: lee el estado de la partida (polling), reproduce los eventos `recentFx` como
// animaciones y luego deja la escena igual al estado real (sync). Si se salta turnos, se pone al día solo.
import { THREE, tween, wait, tickTweens, flushTweens, clock, ease, lerp, textSprite, disposeSprite, disposeTree, group, part, G, toon, glow } from './kit.js';
import { makePlayer, makeEnemy } from './models.js';
import { buildRoom, DOORS, OPPOSITE, THEMES } from './rooms.js';
import * as gore from './gore.js';
import * as hud from './hud.js';

window.__m3d_ok = true;
const MODE = document.body.dataset.mode;
const runId = location.pathname.split('/').filter(Boolean).pop();
const API = `/api/runs/${runId}`;

// ───────────────────────── escena ─────────────────────────
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 120);
const CAM = { pos: new THREE.Vector3(0, 7.6, 12.2), look: new THREE.Vector3(0, 0.7, 0.3), shake: 0, k: 1 };
const hemi = new THREE.HemisphereLight(0xffffff, 0x222222, 1.5);
const key = new THREE.DirectionalLight(0xffffff, 2.4);
key.position.set(-4, 10, 6); key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
Object.assign(key.shadow.camera, { left: -9, right: 9, top: 7, bottom: -7, near: 1, far: 30 });
key.shadow.bias = -0.0015;
const rim = new THREE.DirectionalLight(0xffffff, 0.9);
rim.position.set(3, 4, -7);
scene.add(hemi, key, rim);
gore.initGore(scene);

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  CAM.k = Math.max(1, 1.55 / camera.aspect); // pantallas angostas: alejar la cámara
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// motas flotantes (pétalos / luciérnagas)
const motes = group(scene);
for (let i = 0; i < 40; i++) {
  const m = part(motes, G.sphLo, glow(i % 3 ? 0xffc23d : 0xffffff, 0.75), [(Math.random() - 0.5) * 13, Math.random() * 3.5, (Math.random() - 0.5) * 8], 0.025 + Math.random() * 0.025, { outline: false, shadow: false });
  m.userData.ph = Math.random() * 10;
}

// ───────────────────────── posiciones ─────────────────────────
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const SPOT_IDLE = V(0, 0, 1.3);
// la pelea va un poco a la izquierda para que el panel de la bitácora no tape a los enemigos
const SPOT_COMBAT = V(-3.6, 0, 1.0);
const SLOT = { 1: V(1.5, 0, -0.6), 2: V(3.0, 0, 1.3), 3: V(0.5, 0, 2.3) };
const BOSS_SLOT = V(1.9, 0, -0.8);
const faceTo = (obj, target, bias = 0) => { obj.rotation.y = Math.atan2(target.x - obj.position.x, target.z - obj.position.z) + bias; };

// ───────────────────────── jugador ─────────────────────────
const P = { holder: group(scene), rig: makePlayer(), walkPh: 0, walkAmt: 0, walking: false, dead: false };
P.holder.add(P.rig.root);
const shield = group(P.rig.root, [0.15, 0.9, 0.55]);
part(shield, G.cyl, toon(0xffa31a, { emissive: 0x3a2000, ei: 0.4 }), [0, 0, 0], [0.42, 0.06, 0.42], { rot: [Math.PI / 2, 0, 0] });
part(shield, G.torus, toon(0x1fc9a0), [0, 0, 0.04], [0.32, 0.32, 0.3], { ol: 0.02 });
part(shield, G.torus, toon(0xe0338a), [0, 0, 0.05], [0.17, 0.17, 0.15], { ol: 0.02 });
const shieldGlow = part(shield, G.sph, glow(0x7fd0ff, 0.25), [0, 0, 0.06], [0.55, 0.55, 0.2], { outline: false, shadow: false });
shield.visible = false;
const chest = (holder, h = 1.0) => holder.position.clone().add(V(0, h, 0));

// ───────────────────────── enemigos ─────────────────────────
const enemies = new Map(); // slot -> { holder, rig, name, boss, hp, maxHp, bar, fill, intent, intentKey }
function enemySpot(slot, boss) { return (boss && slot === '1' ? BOSS_SLOT : SLOT[slot] || SLOT[1]).clone(); }
function intentLabel(e, skip) {
  if (skip) return ['💨 no turn', '#8fd6e0', null];
  if (e.nextIntent === 'strike') return [`⚔️ ${e.nextHitHearts}❤`, '#ff9aa2', 'rgba(58,34,48,.85)'];
  if (e.nextIntent === 'heavy_strike') return [`💥 ${e.nextHitHearts}❤`, '#ffffff', 'rgba(229,56,59,.92)'];
  if (e.nextIntent === 'guard') return ['🛡️ guards', '#5aa9ff', 'rgba(31,51,70,.85)'];
  if (e.nextIntent === 'summon') return ['✨ summons', '#ffa31a', 'rgba(59,42,18,.85)'];
  return [e.nextIntent, '#fff', null];
}
function spawnEnemy(e, animate) {
  const rig = makeEnemy(e.name);
  const holder = group(scene);
  // el tamaño va en un grupo aparte: las animaciones aplastan/estiran rig.root y lo regresan a 1
  const size = rig.root.scale.x * (e.boss ? 1 : 1.3);
  rig.root.scale.setScalar(1);
  const sizer = group(holder);
  sizer.scale.setScalar(size);
  sizer.add(rig.root);
  if (!e.boss) rig.height *= 1.3; // la altura de cada modelo ya incluye su propia escala
  holder.position.copy(enemySpot(e.slot, e.boss));
  faceTo(holder, SPOT_COMBAT);
  const bar = group(scene);
  const bg = new THREE.Mesh(G.plane, new THREE.MeshBasicMaterial({ color: 0x1a1024, depthTest: false, transparent: true }));
  bg.scale.set(1.1, 0.13, 1); bg.renderOrder = 10; bar.add(bg);
  const fill = new THREE.Mesh(G.plane, new THREE.MeshBasicMaterial({ color: 0xe5383b, depthTest: false, transparent: true }));
  fill.scale.set(1.04, 0.09, 1); fill.position.z = 0.001; fill.renderOrder = 11; bar.add(fill);
  const en = { holder, rig, name: e.name, boss: e.boss, hp: e.hp, maxHp: e.maxHp, bar, fill, intent: null, intentKey: '', h: rig.height };
  enemies.set(e.slot, en);
  if (animate) {
    holder.scale.setScalar(0.01);
    tween(0.45, (p) => holder.scale.setScalar(Math.max(0.01, p)), ease.back);
    gore.sparks(holder.position.clone().add(V(0, 0.6, 0)), 0xb57cff, 14, 2.4);
  }
  return en;
}
function setIntent(en, e, skip) {
  const [txt, color, bg] = intentLabel(e, skip);
  const k = txt + bg;
  if (en.intentKey === k) return;
  if (en.intent) { scene.remove(en.intent); disposeSprite(en.intent); }
  en.intent = textSprite(txt, { px: 52, scale: 0.36, color, bg, stroke: bg ? false : undefined, depthTest: false, order: 12 });
  en.intent.userData.heavy = e.nextIntent === 'heavy_strike' && !skip;
  scene.add(en.intent);
  en.intentKey = k;
}
function removeEnemy(slot) {
  const en = enemies.get(slot);
  if (!en) return;
  scene.remove(en.holder); scene.remove(en.bar);
  if (en.intent) { scene.remove(en.intent); disposeSprite(en.intent); }
  disposeTree(en.holder); disposeTree(en.bar);
  enemies.delete(slot);
}
function setBar(en) { const p = Math.max(0, en.hp / en.maxHp); en.fill.scale.x = 1.04 * p; en.fill.position.x = -0.52 * (1 - p); }

// destellos de color (daño, curación, congelado)
function flash(rootObj, color, dur = 0.25) {
  const mats = [];
  rootObj.traverse((o) => { if (o.isMesh && o.material && o.material.isMeshToonMaterial) mats.push(o.material); });
  const base = mats.map((m) => { if (!m.userData.e0) m.userData.e0 = m.emissive.clone(); return m.userData.e0; });
  const c = new THREE.Color(color);
  return tween(dur, (p) => { const k = 1 - p; mats.forEach((m, i) => m.emissive.copy(base[i]).lerp(c, k)); }, ease.out);
}

// ───────────────────────── cuarto actual ─────────────────────────
let room = null; // { id, floor, sig, built }
const fadeEl = document.getElementById('fade');
const fade = (to, dur = 0.28) => { const from = parseFloat(fadeEl.style.opacity || 0); return tween(dur, (p) => { fadeEl.style.opacity = lerp(from, to, p); }, ease.inOut); };
const DIRV = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
function roomInfo(s, id) {
  const cur = s.room.id === id;
  const r = s.map.rooms.find((x) => x.id === id) || {};
  let exits = {};
  if (cur) for (const [d, ex] of Object.entries(s.room.exits)) exits[d] = ex ? { type: ex.type } : null;
  else for (const [d, [dx, dy]] of Object.entries(DIRV)) { const n = s.map.rooms.find((x) => x.x === r.x + dx && x.y === r.y + dy); exits[d] = n ? { type: n.type } : null; }
  return { id, floor: s.floor, type: cur ? s.room.type : r.type || 'combat', exits, contents: cur ? s.room.contents : {} };
}
function exitsSig(info) { return Object.entries(info.exits).map(([d, e]) => `${d}:${e ? e.type : '-'}`).join('|'); }
function setRoom(info) {
  if (room) { scene.remove(room.built.root); disposeTree(room.built.root); }
  gore.clearParticles();
  const built = buildRoom(info);
  scene.add(built.root);
  gore.setRoomFloor(info.id, built.decals);
  const th = THEMES[info.floor] || THEMES[1];
  scene.background = new THREE.Color(th.fog);
  scene.fog = new THREE.Fog(th.fog, 15, 32);
  hemi.color.set(th.sky); hemi.groundColor.set(th.ground);
  key.color.set(th.key); rim.color.set(th.accent);
  motes.children.forEach((m, i) => m.material.color.set(i % 3 ? (info.floor === 3 ? 0xff6a3d : 0xffc23d) : th.accent));
  room = { id: info.id, floor: info.floor, sig: exitsSig(info), csig: JSON.stringify(info.contents || {}), built, locked: false };
  for (const slot of [...enemies.keys()]) removeEnemy(slot);
}

// ───────────────────────── caminar ─────────────────────────
async function walkTo(holder, target, speed = 3.4, who = P) {
  const start = holder.position.clone();
  const dist = start.distanceTo(target);
  if (dist < 0.02) return;
  faceTo(holder, target);
  who.walking = true;
  await tween(dist / speed, (p) => { holder.position.lerpVectors(start, target, p); }, ease.lin);
  who.walking = false;
}
async function walkPath(points, speed) { for (const p of points) await walkTo(P.holder, p, speed); }
function faceCombat() { P.holder.rotation.y = Math.PI / 2 - 0.5; }
function faceCamera() { P.holder.rotation.y = 0.25; }

async function moveRooms(dir, toInfo, enteringCombat, run = false) {
  const d = DOORS[dir];
  shield.visible = false;
  await walkPath([d.inside, d.outside], run ? 7.5 : 5);
  await fade(1, 0.22);
  setRoom(toInfo);
  const ent = DOORS[OPPOSITE[dir]];
  P.holder.position.copy(ent.outside);
  fade(0, 0.3);
  await walkPath([ent.inside, enteringCombat ? SPOT_COMBAT : SPOT_IDLE], run ? 7.5 : 5);
  if (enteringCombat) faceCombat(); else faceCamera();
}

// ───────────────────────── combate: animaciones ─────────────────────────
async function lunge(en) {
  const dir = en.holder.position.clone().sub(P.holder.position).setY(0).normalize();
  const target = en.holder.position.clone().addScaledVector(dir, -1.25);
  await walkTo(P.holder, target, 8.5);
}
async function swing() {
  const arm = P.rig.armR;
  await tween(0.1, (p) => { arm.rotation.x = lerp(0, -2.4, p); P.rig.body.rotation.x = lerp(0, -0.15, p); }, ease.out);
  await tween(0.09, (p) => { arm.rotation.x = lerp(-2.4, 0.9, p); P.rig.body.rotation.x = lerp(-0.15, 0.2, p); }, ease.in);
}
function unswing() { return tween(0.15, (p) => { P.rig.armR.rotation.x = lerp(0.9, 0, p); P.rig.body.rotation.x = lerp(0.2, 0, p); }); }
function impact(en, e) {
  const pos = chest(en.holder, Math.min(1.4, en.h * 0.45));
  const dir = en.holder.position.clone().sub(P.holder.position).setY(0).normalize();
  const n = Math.round((6 + e.dmg * 1.6) * (e.crit ? 1.6 : 1) * (e.guarded ? 0.5 : 1));
  gore.bloodBurst(pos, Math.min(40, n), dir, 3 + (e.crit ? 1.5 : 0));
  gore.floatText(pos.clone().add(V(0, 0.8, 0)), e.crit ? `CRIT! ${e.dmg}` : e.guarded ? `🛡️ ${e.dmg}` : `${e.dmg}`, { color: e.crit ? '#ffe14a' : e.guarded ? '#8fd6ff' : '#ffffff', scale: e.crit ? 0.8 : 0.55 });
  en.hp = Math.max(0, en.hp - e.dmg); setBar(en);
  flash(en.rig.root, 0xff2a2a, 0.3);
  const base = en.holder.position.clone();
  tween(0.22, (p) => { const k = Math.sin(p * Math.PI); en.holder.position.copy(base).addScaledVector(dir, k * 0.35); en.rig.root.scale.set(1 + k * 0.15, 1 - k * 0.18, 1 + k * 0.15); }, ease.out)
    .then(() => en.rig.root.scale.set(1, 1, 1));
  CAM.shake = Math.max(CAM.shake, e.crit ? 0.25 : 0.08);
}
async function killEnemy(en, slot) {
  if (!en) return;
  enemies.delete(slot);
  scene.remove(en.bar); if (en.intent) { scene.remove(en.intent); disposeSprite(en.intent); en.intent = null; }
  const pos = chest(en.holder, Math.min(1.2, en.h * 0.4));
  if (en.boss) {
    for (let i = 0; i < 5; i++) { flash(en.rig.root, i % 2 ? 0xffffff : 0xff0000, 0.12); gore.bloodBurst(pos.clone().add(V((Math.random() - 0.5), Math.random(), 0)), 8); CAM.shake = 0.3; await wait(0.13); }
  }
  await tween(0.12, (p) => { en.rig.root.scale.set(1 + p * 0.35, 1 - p * 0.3, 1 + p * 0.35); });
  gore.gib(pos, en.boss ? 2.4 : 1);
  CAM.shake = Math.max(CAM.shake, en.boss ? 0.6 : 0.18);
  scene.remove(en.holder); disposeTree(en.holder); disposeTree(en.bar);
}
async function enemyAttack(e, next) {
  const en = enemies.get(e.slot);
  if (!en) return false;
  const home = en.holder.position.clone();
  const toP = P.holder.position.clone().sub(home).setY(0).normalize();
  if (e.heavy) {
    flash(en.rig.root, 0xff0000, 0.45);
    await tween(0.4, (p) => { en.rig.root.scale.setScalar(1 + Math.sin(p * Math.PI * 0.5) * 0.22); en.holder.position.copy(home).addScaledVector(toP, -0.3 * p); }, ease.out);
  } else await tween(0.14, (p) => { en.holder.position.copy(home).addScaledVector(toP, -0.15 * p); });
  const strikeAt = P.holder.position.clone().addScaledVector(toP, -1.05);
  const from = en.holder.position.clone();
  await tween(0.14, (p) => { en.holder.position.lerpVectors(from, strikeAt, p); en.holder.position.y = Math.sin(p * Math.PI) * 0.3; }, ease.in);
  en.rig.root.scale.setScalar(1);
  let consumedHurt = false;
  const hitPos = chest(P.holder, 1.0);
  if (e.dodged) {
    gore.floatText(hitPos.clone().add(V(0, 1, 0)), 'DODGE!', { color: '#d4b8ff' });
    const b = P.holder.position.clone();
    tween(0.3, (p) => { P.holder.position.z = b.z + Math.sin(p * Math.PI) * 0.8; });
  } else if (e.blocked) {
    gore.sparks(P.holder.position.clone().add(V(0.5, 0.9, 0.3)), 0xbfe4ff, 16, 3.5);
    gore.floatText(hitPos.clone().add(V(0, 1, 0)), 'BLOCK!', { color: '#8fd6ff' });
    tween(0.2, (p) => { shield.rotation.z = Math.sin(p * Math.PI * 3) * 0.3; });
    CAM.shake = Math.max(CAM.shake, e.heavy ? 0.2 : 0.06);
  } else if (next && next.t === 'hurt') {
    hurtPlayer(next, toP, e.heavy);
    consumedHurt = true;
  }
  await wait(0.08);
  await tween(0.25, (p) => { en.holder.position.lerpVectors(strikeAt, home, p); en.holder.position.y = 0; }, ease.out);
  en.holder.position.copy(home);
  return consumedHurt;
}
function hurtPlayer(e, dir = V(-1, 0, 0), heavy = false) {
  const pos = chest(P.holder, 1.2);
  gore.bloodBurst(pos, 10 + e.amt * 6, dir, 3);
  gore.floatText(pos.clone().add(V(0, 1, 0)), `-${e.amt / 2} ❤`, { color: '#ff4d5e', scale: 0.6 });
  flash(P.rig.root, 0xff0000, 0.35);
  const b = P.holder.position.clone();
  tween(0.25, (p) => { P.holder.position.copy(b).addScaledVector(dir, Math.sin(p * Math.PI) * 0.35); });
  CAM.shake = Math.max(CAM.shake, heavy ? 0.4 : 0.15);
  const sh = Math.min(disp.shield, e.shield || 0);
  disp.shield -= sh; disp.hp = Math.max(0, disp.hp - (e.amt - sh));
  hud.setHearts(disp.hp, disp.maxHp, disp.shield, true);
}
async function playerDeath() {
  P.dead = true;
  shield.visible = false;
  const pos = chest(P.holder, 1.0);
  const head = P.rig.head;
  const h0 = head.position.clone();
  flash(P.rig.root, 0xff0000, 0.6);
  await tween(0.7, (p) => { head.position.set(h0.x + p * 0.8, h0.y + Math.sin(p * Math.PI) * 1.4, h0.z); head.rotation.z = p * 5; }, ease.lin);
  gore.gib(pos, 1.3);
  CAM.shake = 0.5;
  await tween(0.4, (p) => { P.rig.body.scale.y = 1 - p * 0.85; });
}
async function itemFly(e, s) {
  const it = (s.items || []).find((x) => x.id === e.id);
  const emoji = it ? it.emoji : '✨';
  const sp = textSprite(emoji, { emoji: true, px: 128, scale: 0.8, depthTest: false, order: 15 });
  const from = V(0, 2.2, -2.2), to = chest(P.holder, 2.4);
  sp.position.copy(from); scene.add(sp);
  await tween(0.55, (p) => { sp.position.lerpVectors(from, to, p); sp.position.y += Math.sin(p * Math.PI) * 1.2; }, ease.inOut);
  scene.remove(sp); disposeSprite(sp);
  gore.sparks(to, 0xffd36a, 20, 3);
  gore.floatText(to.clone().add(V(0, 0.5, 0)), it ? `${it.name}!` : 'Item!', { color: '#ffd36a', scale: 0.5, dur: 1.6 });
  const b = P.holder.position.y;
  await tween(0.35, (p) => { P.holder.position.y = b + Math.sin(p * Math.PI) * 0.5; });
}

// ───────────────────────── reproducir un turno ─────────────────────────
const disp = { hp: 0, maxHp: 0, shield: 0 };
const isPlayerHit = (e) => e && (e.t === 'hit' && !e.src) || (e && (e.t === 'miss' || e.t === 'kill'));
async function playTurn(fx, s, isLast) {
  let lunged = false, swung = false;
  for (let i = 0; i < fx.length; i++) {
    const e = fx[i], next = fx[i + 1];
    switch (e.t) {
      case 'move': {
        const enteringCombat = fx.some((x) => x.t === 'combat_start');
        await moveRooms(e.dir, roomInfo(s, e.to), enteringCombat && isLast);
        break;
      }
      case 'flee': {
        await moveRooms(e.dir, roomInfo(s, e.to), false, true);
        break;
      }
      case 'combat_start': {
        room.built.setLocked(true); room.locked = true;
        CAM.shake = 0.12;
        if (isLast && s.combat) for (const en of s.combat.enemies) if (!enemies.has(en.slot)) { const x = spawnEnemy(en, true); setIntent(x, en, s.combat.enemiesLoseNextTurn); setBar(x); }
        faceCombat();
        await wait(e.boss ? 0.9 : 0.45);
        if (e.boss) gore.floatText(V(0, 2.2, 1.5), 'BOSS!', { color: '#ff4d5e', scale: 1.2, dur: 1.4 });
        break;
      }
      case 'drum': {
        const ring = new THREE.Mesh(G.torus, glow(0xffa31a, 0.8)); ring.rotation.x = Math.PI / 2; ring.position.copy(P.holder.position).setY(0.1); scene.add(ring);
        CAM.shake = 0.3;
        await tween(0.5, (p) => { ring.scale.setScalar(0.5 + p * 7); ring.material.opacity = 0.8 * (1 - p); });
        scene.remove(ring);
        break;
      }
      case 'hit': {
        const en = enemies.get(e.slot);
        if (e.src === 'burn') { if (en) { gore.flames(chest(en.holder, 0.8)); impact(en, e); } await wait(0.25); break; }
        if (e.src === 'mirror') { shield.visible = true; if (en) { gore.sparks(chest(en.holder, 1), 0xbfe4ff, 12); impact(en, e); } await wait(0.2); break; }
        if (e.src === 'drum') { if (en) impact(en, e); await wait(0.12); break; }
        if (!en) break;
        if (e.pierce) {
          const from = chest(P.holder, 1.1), to = chest(en.holder, 0.9);
          const beam = part(scene, G.cyl, glow(0xffe14a, 0.9), [0, 0, 0], [0.03, 1, 0.03], { outline: false, shadow: false });
          beam.position.lerpVectors(from, to, 0.5); beam.scale.y = from.distanceTo(to); beam.lookAt(to); beam.rotateX(Math.PI / 2);
          impact(en, e);
          await tween(0.18, (p) => { beam.material.opacity = 0.9 * (1 - p); });
          scene.remove(beam);
          break;
        }
        if (!lunged) { await lunge(en); lunged = true; }
        faceTo(P.holder, en.holder.position);
        await swing(); swung = true;
        impact(en, e);
        await unswing();
        break;
      }
      case 'miss': {
        const en = enemies.get(e.slot);
        if (en && !lunged) { await lunge(en); lunged = true; }
        await swing();
        gore.floatText(chest(P.holder, 2.2), 'MISS! 🍶', { color: '#c9bde0' });
        await unswing();
        break;
      }
      case 'kill': await killEnemy(enemies.get(e.slot), e.slot); break;
      case 'defend': {
        shield.visible = true;
        shield.scale.setScalar(0.01);
        await tween(0.22, (p) => shield.scale.setScalar(Math.max(0.01, p)), ease.back);
        break;
      }
      case 'enemy_attack': {
        if (lunged) { await walkTo(P.holder, SPOT_COMBAT, 7); faceCombat(); lunged = false; }
        if (await enemyAttack(e, next)) i++;
        break;
      }
      case 'hurt': hurtPlayer(e); await wait(0.3); break;
      case 'heal': {
        gore.hearts(chest(P.holder, 1.6), Math.min(6, 2 + e.amt));
        flash(P.rig.root, 0x30ff80, 0.4);
        disp.hp = Math.min(disp.maxHp, disp.hp + e.amt); hud.setHearts(disp.hp, disp.maxHp, disp.shield);
        await wait(0.3);
        break;
      }
      case 'offering': {
        const c = textSprite('🕯️', { emoji: true, px: 96, scale: 0.6, depthTest: false, order: 15 });
        const p0 = chest(P.holder, 2.4); c.position.copy(p0); scene.add(c);
        await tween(0.6, (p) => { c.position.y = p0.y + p * 0.6; c.material.opacity = 1 - p * 0.5; });
        gore.flames(c.position, 6);
        scene.remove(c); disposeSprite(c);
        break;
      }
      case 'item': await itemFly(e, s); break;
      case 'buy': gore.sparks(V(0, 1.6, -2.2), 0x1fc9a0, 18, 2.5); await wait(0.2); break;
      case 'pact': {
        if (e.blood) { gore.bloodBurst(chest(P.holder, 1.4), 18, V(0, 1, 0), 2.5); flash(P.rig.root, 0x9b1020, 0.6); gore.floatText(chest(P.holder, 2.4), '🩸 pact sealed', { color: '#ff4d5e' }); }
        else gore.sparks(chest(P.holder, 1.4), 0xffa31a, 20, 3);
        await wait(0.35);
        break;
      }
      case 'claim': {
        if (e.choice === 'tonalli') {
          const from = V(1.9, 1.5, -2.2), to = chest(P.holder, 1.2);
          for (let k = 0; k < 6; k++) { gore.flames(from.clone().lerp(to, k / 5), 4); await wait(0.07); }
          flash(P.rig.root, 0xff7a1a, 0.6);
        }
        break;
      }
      case 'summon': {
        const caster = enemies.get(e.slot);
        if (caster) { const b = caster.holder.position.y; tween(0.4, (p) => { caster.holder.position.y = b + Math.sin(p * Math.PI) * 0.5; caster.rig.root.rotation.y = p * Math.PI * 2; }); }
        const at = enemySpot(e.newSlot, false);
        const circle = new THREE.Mesh(G.torus, glow(0xb57cff, 0.9)); circle.rotation.x = Math.PI / 2; circle.position.copy(at).setY(0.05); scene.add(circle);
        await tween(0.4, (p) => { circle.scale.setScalar(0.2 + p * 0.8); });
        if (isLast && s.combat) { const ne = s.combat.enemies.find((x) => x.slot === e.newSlot); if (ne && !enemies.has(ne.slot)) { const x = spawnEnemy(ne, true); setIntent(x, ne, false); setBar(x); } }
        await wait(0.2);
        scene.remove(circle);
        break;
      }
      case 'freeze': {
        const en = enemies.get(e.slot);
        if (en) { flash(en.rig.root, 0x60d0ff, 0.6); gore.floatText(chest(en.holder, en.h * 0.8), '😱', { scale: 0.6 }); }
        await wait(0.3);
        break;
      }
      case 'wind': for (const en of enemies.values()) gore.sparks(chest(en.holder, 1), 0xcff6ff, 10, 4); await wait(0.3); break;
      case 'room_cleared': {
        if (lunged) { await walkTo(P.holder, SPOT_COMBAT, 6); lunged = false; }
        room.built.setLocked(false); room.locked = false;
        gore.floatText(V(0, 2.0, 1.5), 'Room cleared!', { color: '#1fc9a0', scale: 0.7, dur: 1.3 });
        for (const c of [0xe0338a, 0xffa31a, 0x1fc9a0, 0x9b5de5]) gore.sparks(V(0, 2.5, 0), c, 8, 4);
        shield.visible = false;
        await wait(0.3);
        break;
      }
      case 'boss_down': {
        room.built.setLocked(false); room.locked = false;
        gore.floatText(V(0, 2.1, 1.5), 'BOSS DEFEATED!', { color: '#ffd36a', scale: 1.0, dur: 2 });
        CAM.shake = 0.4;
        shield.visible = false;
        await wait(0.6);
        break;
      }
      case 'altar_open': CAM.shake = 0.35; gore.floatText(V(0, 1.1, 1.8), '🌑 Black Altar', { color: '#ff6b7a', scale: 0.7, dur: 1.6 }); await wait(0.4); break;
      case 'descend': {
        const tp = room.built.contents.userData.trapdoorPos || V(2.6, 0, 1.2);
        await walkTo(P.holder, tp, 3.6);
        const b = P.holder.position.clone();
        await tween(0.5, (p) => { P.holder.position.y = b.y + Math.sin(p * Math.PI) * 0.6 - (p > 0.5 ? (p - 0.5) * 4 : 0); P.rig.root.scale.setScalar(1 - p * 0.5); }, ease.in);
        await fade(1, 0.25);
        setRoom(roomInfo(s, s.room.id));
        P.rig.root.scale.setScalar(1);
        P.holder.position.set(SPOT_IDLE.x, 7, SPOT_IDLE.z);
        faceCamera();
        fade(0, 0.35);
        await tween(0.7, (p) => { P.holder.position.y = 7 * (1 - p); }, ease.bounce);
        CAM.shake = 0.25;
        gore.sparks(V(SPOT_IDLE.x, 0.1, SPOT_IDLE.z), 0xd4b8ff, 20, 3);
        gore.floatText(V(0, 2.0, 1.5), `Floor ${e.floor}`, { color: '#ffa31a', scale: 1, dur: 1.6 });
        break;
      }
      case 'revive': gore.hearts(chest(P.holder, 1.4), 8, '💚'); flash(P.rig.root, 0x30ff80, 0.8); await wait(0.4); break;
      case 'death': await playerDeath(); break;
      case 'win': {
        gore.floatText(V(0, 2.2, 1.5), '🌅 FREE!', { color: '#ffd36a', scale: 1.3, dur: 2.5 });
        for (let k = 0; k < 4; k++) { gore.sparks(chest(P.holder, 1.2), 0xffa31a, 20, 3); await wait(0.2); }
        const b = P.holder.position.y;
        await tween(1.4, (p) => { P.holder.position.y = b + p * 1.5; }, ease.inOut);
        break;
      }
      default: break;
    }
    if (lunged && !isPlayerHit(next) && e.t !== 'enemy_attack') { await walkTo(P.holder, room && enemies.size ? SPOT_COMBAT : SPOT_IDLE, 7); if (enemies.size) faceCombat(); lunged = false; }
  }
  if (lunged) { await walkTo(P.holder, enemies.size ? SPOT_COMBAT : SPOT_IDLE, 7); if (enemies.size) faceCombat(); }
  if (!s.combat) shield.visible = false;
  void swung;
}

// ───────────────────────── dejar la escena igual al estado ─────────────────────────
function syncScene(s, animate) {
  const info = roomInfo(s, s.room.id);
  if (!room || room.id !== info.id || room.floor !== info.floor || room.sig !== exitsSig(info)) {
    const keepPos = room && room.id === info.id;
    setRoom(info);
    if (!keepPos) { P.holder.position.copy(s.combat ? SPOT_COMBAT : SPOT_IDLE); }
  } else {
    const cs = JSON.stringify(info.contents || {});
    if (cs !== room.csig) { room.built.rebuildContents(info); room.csig = cs; }
  }
  const locked = !!s.combat;
  if (locked !== room.locked) { room.built.setLocked(locked, animate); room.locked = locked; }
  const want = new Map((s.combat ? s.combat.enemies : []).map((e) => [e.slot, e]));
  for (const [slot, en] of [...enemies]) { const w = want.get(slot); if (!w || w.name !== en.name) removeEnemy(slot); }
  for (const e of want.values()) {
    const en = enemies.get(e.slot) || spawnEnemy(e, animate);
    en.hp = e.hp; en.maxHp = e.maxHp; setBar(en);
    setIntent(en, e, s.combat.enemiesLoseNextTurn);
    if (en.rig.aura) en.rig.aura.visible = en.boss && e.hp <= e.maxHp / 2;
    if (!animate) { en.holder.position.copy(enemySpot(e.slot, e.boss)); faceTo(en.holder, SPOT_COMBAT); }
  }
  if (!s.combat) shield.visible = false;
  if (s.status === 'dead' && !P.dead) { P.dead = true; P.rig.body.scale.y = 0.15; P.rig.head.position.set(0.8, 0.3, 0); }
  disp.hp = s.player.hp; disp.maxHp = s.player.maxHp; disp.shield = Math.round(parseFloat(s.player.shieldHearts) * 2);
}
async function settle(s) {
  if (P.dead || s.status === 'won') return;
  const target = s.combat ? SPOT_COMBAT : SPOT_IDLE;
  if (P.holder.position.distanceTo(target) > 0.05) await walkTo(P.holder, target, 4);
  P.holder.position.y = 0;
  if (s.combat) faceCombat(); else faceCamera();
}

// ───────────────────────── cola de estados ─────────────────────────
let shown = null, latest = null, errMsg = '';
const queue = [];
let busy = false;
function enqueue(s) { latest = s; queue.push(s); if (!busy) pump(); }
async function pump() {
  busy = true;
  while (queue.length) {
    if (queue.length > 3) queue.splice(0, queue.length - 1); // muy atrasados: saltar al último
    const s = queue.shift();
    try { await apply(s); } catch (err) { console.error(err); flushTweens(); syncScene(s, false); hud.render(s); shown = s; }
  }
  busy = false;
}
async function apply(s) {
  hud.controls(s, act, errMsg);
  if (!shown) { syncScene(s, false); await settle(s); hud.render(s); hud.overlay(s, MODE); shown = s; return; }
  if (s.turn === shown.turn && s.status === shown.status) { hud.render(s); shown = s; return; }
  const turns = (s.recentFx || []).filter((x) => x.turn > shown.turn);
  const gapOk = s.turn > shown.turn && turns.length === s.turn - shown.turn && turns.length <= 4;
  if (!gapOk) { flushTweens(); syncScene(s, false); P.holder.position.copy(s.combat ? SPOT_COMBAT : SPOT_IDLE); hud.render(s); hud.overlay(s, MODE); shown = s; return; }
  clock.speed = queue.length > 0 || turns.length > 1 ? 1.7 : 1;
  hud.render(s, { hp: shown.player.hp, shield: Math.round(parseFloat(shown.player.shieldHearts) * 2) });
  disp.hp = shown.player.hp; disp.maxHp = s.player.maxHp; disp.shield = Math.round(parseFloat(shown.player.shieldHearts) * 2);
  for (let i = 0; i < turns.length; i++) await playTurn(turns[i].fx, s, i === turns.length - 1);
  syncScene(s, true);
  await settle(s);
  hud.render(s);
  if (s.status !== 'playing') await wait(0.8);
  hud.overlay(s, MODE);
  clock.speed = 1;
  shown = s;
}

async function load() {
  try {
    const r = await fetch(`${API}?fx=1`, { cache: 'no-store' }); // ?fx=1: el servidor solo manda las animaciones si se piden
    if (!r.ok) return;
    const s = await r.json();
    if (!latest || s.turn !== latest.turn || s.status !== latest.status || JSON.stringify(s.fairness) !== JSON.stringify(latest.fairness)) enqueue(s);
  } catch (err) { console.error(err); }
}
async function act(action, args = {}) {
  const r = await fetch(`${API}/action?fx=1`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, turn: latest ? latest.turn : undefined, ...args }) });
  const s = await r.json();
  errMsg = s.error || '';
  if (s.error) { hud.controls(latest || s, act, errMsg); return; }
  enqueue(s);
}

// ───────────────────────── loop ─────────────────────────
const timer = new THREE.Clock();
let T = 0;
const tmp = new THREE.Vector3();
function frame() {
  const dt = Math.min(0.05, timer.getDelta());
  T += dt;
  tickTweens(dt);
  gore.tickGore(dt * clock.speed);
  room?.built.update(T);
  // jugador
  if (!P.dead) {
    P.rig.idle(T);
    P.walkAmt = lerp(P.walkAmt, P.walking ? 1 : 0, Math.min(1, dt * 12));
    if (P.walking) P.walkPh += dt * 13 * clock.speed;
    P.rig.walk(P.walkPh, P.walkAmt);
  }
  shieldGlow.material.opacity = 0.2 + Math.sin(T * 6) * 0.08;
  // enemigos, barras e intenciones (siempre mirando a la cámara)
  for (const en of enemies.values()) {
    en.rig.idle(T + en.h);
    const top = en.holder.position.y + en.h * en.holder.scale.y + 0.25;
    en.bar.position.set(en.holder.position.x, top, en.holder.position.z);
    en.bar.quaternion.copy(camera.quaternion);
    if (en.intent) {
      en.intent.position.set(en.holder.position.x, top + 0.42, en.holder.position.z);
      const k = en.intent.userData.heavy ? 1 + Math.sin(T * 8) * 0.08 : 1;
      if (!en.intent.userData.s0) en.intent.userData.s0 = en.intent.scale.clone();
      en.intent.scale.set(en.intent.userData.s0.x * k, en.intent.userData.s0.y * k, 1);
    }
  }
  motes.children.forEach((m) => { const ph = m.userData.ph; m.position.y = ((T * 0.25 + ph) % 3.6); m.position.x += Math.sin(T + ph) * 0.002; });
  // cámara (con sacudida)
  CAM.shake *= Math.pow(0.02, dt);
  tmp.copy(CAM.pos).multiplyScalar(CAM.k);
  tmp.y = CAM.pos.y * (0.85 + 0.15 * CAM.k);
  camera.position.set(tmp.x + (Math.random() - 0.5) * CAM.shake, tmp.y + (Math.random() - 0.5) * CAM.shake, tmp.z);
  camera.lookAt(CAM.look);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

resize();
P.holder.position.copy(SPOT_IDLE);
faceCamera();
frame();
load();
setInterval(load, 1000); // sin pausar aunque la pestaña no esté enfocada (requisito de Byte)
window.__mictlan = { scene, enemies, P, get shown() { return shown; }, get busy() { return busy; } };
