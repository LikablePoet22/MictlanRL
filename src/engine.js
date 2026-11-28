// Motor de Mictlán. Es DETERMINISTA: dada la misma semilla, el mismo cementerio
// y la misma lista de acciones, siempre sale exactamente la misma partida.
// Eso es lo que permite verificar en Solana que el azar no fue manipulado.
//
// hp está en MEDIOS corazones (2 = 1 corazón).

const crypto = require('crypto');
const { ITEMS, BY_ID, bindHelpers, publicItem } = require('./items');
const { FLOORS, ALL_ENEMIES } = require('./enemies');

const DIRS = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
const DIR_ES = { north: 'norte', south: 'sur', east: 'este', west: 'oeste' };
const FLOORS_TOTAL = FLOORS.length;
const ROOMS_PER_FLOOR = [8, 9, 10];
const START_HP = 8; // 4 corazones
const MAX_ENEMIES = 3;
const PACT_CHANCE = 0.5;

// ─────────────────────────── azar verificable ───────────────────────────
function sha256(s) { return crypto.createHash('sha256').update(s).digest('hex'); }
// Corriente normal: HMAC(semilla, runId:contador) — los golpes, críticos y botín de ESTA partida.
// En un Descenso, el mapa de cada piso sale de otra corriente: HMAC(semilla, descenso:piso:n),
// igual para todos los agentes del Descenso sin importar lo que hicieron antes.
// Sin Descenso, todo funciona exactamente como antes (las partidas viejas se verifican igual).
function rand(run) {
  const s = run._stream;
  const msg = s ? `${s.key}:${s.n++}` : `${run.id}:${run.rng++}`;
  const h = crypto.createHmac('sha256', run.seed).update(msg).digest();
  return h.readUInt32BE(0) / 0x100000000;
}
function randInt(run, a, b) { return a + Math.floor(rand(run) * (b - a + 1)); }
function pick(run, arr) { return arr[Math.floor(rand(run) * arr.length)]; }
function weighted(run, weights) {
  const entries = Object.entries(weights).filter(([, w]) => w > 0);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rand(run) * total;
  for (const [k, w] of entries) { if ((r -= w) < 0) return k; }
  return entries[entries.length - 1][0];
}

// ─────────────────────────── helpers ───────────────────────────
const has = (run, id) => run.items.includes(id);
// fx: lo que pasó en el turno, en datos, para que la vista 3D lo anime. No usa azar.
function fx(run, e) { if (run._fx) run._fx.push(e); }
function log(run, msg) {
  if (run._defer) { run._defer.push(msg); return; }
  run.events.push(`[t${run.turn}] ${msg}`);
  if (run.events.length > 40) run.events.shift();
}
function heal(run, halves) {
  const before = run.player.hp;
  run.player.hp = Math.min(run.player.maxHp, run.player.hp + halves);
  if (run.player.hp > before) fx(run, { t: 'heal', amt: run.player.hp - before });
  return run.player.hp - before;
}
function hearts(h) { return (h / 2).toString(); }
const key = (x, y) => `${x},${y}`;
function curRoom(run) { return run.map.rooms[run.map.current]; }
function roomAt(run, x, y) { const id = run.map.grid[key(x, y)]; return id ? run.map.rooms[id] : null; }
function neighbors(run, room) {
  const out = {};
  for (const [d, [dx, dy]] of Object.entries(DIRS)) {
    const n = roomAt(run, room.x + dx, room.y + dy);
    if (n) out[d] = n;
  }
  return out;
}

// Salas especiales: siempre en un callejón (una sola entrada) y se ven desde la sala de al lado.
const SPECIAL = ['boss', 'treasure', 'shop', 'grave', 'altar'];
function revealFloor(run, what) {
  for (const r of Object.values(run.map.rooms)) {
    if (what === 'all') r.known = 2;
    if (what === 'boss' && r.type === 'boss') r.known = 2;
    if (what === 'special' && SPECIAL.includes(r.type)) r.known = 2;
  }
}
function revealAdjacent(run) {
  const room = curRoom(run);
  for (const n of Object.values(neighbors(run, room))) {
    n.known = Math.max(n.known, SPECIAL.includes(n.type) ? 2 : 1);
  }
}
bindHelpers({
  heal: (run, h) => heal(run, h),
  revealFloor: (run, w) => revealFloor(run, w),
  revealAdjacent: (run) => revealAdjacent(run),
});

// ─────────────────────────── objetos ───────────────────────────
// En un Descenso, los tesoros y la tienda de cada piso salen de la lista del MUNDO (worldSeen),
// igual para todos los agentes; lo que salga de la partida (jefe, altar) evita esa lista.
// Sin Descenso, worldSeen no existe y esto funciona exactamente como antes.
function drawItem(run, pool) {
  const world = !!run._stream;
  const seen = world ? (run.worldSeen || []) : run.worldSeen ? [...run.seenItems, ...run.worldSeen] : run.seenItems;
  let options = ITEMS.filter((i) => i.pools.includes(pool) && !seen.includes(i.id));
  if (!options.length) options = ITEMS.filter((i) => (world || !run.items.includes(i.id)) && !seen.includes(i.id));
  if (!options.length) return null;
  const item = pick(run, options);
  if (world) run.worldSeen = [...(run.worldSeen || []), item.id];
  run.seenItems.push(item.id);
  return item.id;
}
function giveItem(run, id) {
  // Solo pasa en un Descenso (el tesoro del mundo trae algo que ya llevas): 10 de jade en su lugar.
  // (Fuera de un Descenso se queda como siempre, para no cambiar el replay de partidas viejas.)
  if (run.descent && run.items.includes(id)) { run.player.jade += 10; log(run, `Ya llevas ${BY_ID[id].emoji} ${BY_ID[id].name}: en su lugar tomas 10 de jade.`); return; }
  run.items.push(id);
  fx(run, { t: 'item', id });
  BY_ID[id].apply(run);
  log(run, `Recoges ${BY_ID[id].emoji} ${BY_ID[id].name}: ${BY_ID[id].description}`);
}

// ─────────────────────────── mapa estilo Isaac ───────────────────────────
function generateFloor(run, floorNumber) {
  if (run.descent) {
    run._stream = { key: `${run.descent}:piso${floorNumber}`, n: 0 };
    try { buildFloor(run, floorNumber); } finally { delete run._stream; }
  } else {
    buildFloor(run, floorNumber);
  }
}
function buildFloor(run, floorNumber) {
  const target = ROOMS_PER_FLOOR[floorNumber - 1];
  // El inframundo recuerda: si un agente murió en este piso, aparece su tumba.
  const fallen = (run.graveyard || []).filter((g) => g.floor === floorNumber && g.item && BY_ID[g.item]);
  let cells, deadEnds, need;
  for (let attempt = 0; attempt < 400; attempt++) {
    need = fallen.length && attempt < 200 ? 4 : 3; // la tumba necesita su propio callejón

    cells = [[4, 4]];
    const taken = new Set([key(4, 4)]);
    const queue = [[4, 4]];
    const countNeighbors = (x, y) => Object.values(DIRS).filter(([dx, dy]) => taken.has(key(x + dx, y + dy))).length;
    while (queue.length && cells.length < target) {
      const [cx, cy] = queue.shift();
      for (const [dx, dy] of Object.values(DIRS)) {
        const nx = cx + dx, ny = cy + dy;
        if (cells.length >= target) break;
        if (nx < 0 || ny < 0 || nx > 8 || ny > 8) continue;
        if (taken.has(key(nx, ny))) continue;
        if (countNeighbors(nx, ny) > 1) continue;
        if (rand(run) < 0.5) continue;
        taken.add(key(nx, ny)); cells.push([nx, ny]); queue.push([nx, ny]);
      }
      if (!queue.length && cells.length < target) queue.push(cells[Math.floor(rand(run) * cells.length)]);
    }
    if (cells.length < target) continue;
    deadEnds = cells.slice(1).filter(([x, y]) => countNeighbors(x, y) === 1);
    if (deadEnds.length >= need) break;
  }

  // distancias desde el inicio
  const dist = { [key(4, 4)]: 0 };
  const cellSet = new Set(cells.map(([x, y]) => key(x, y)));
  const bfs = [[4, 4]];
  while (bfs.length) {
    const [x, y] = bfs.shift();
    for (const [dx, dy] of Object.values(DIRS)) {
      const k = key(x + dx, y + dy);
      if (cellSet.has(k) && dist[k] === undefined) { dist[k] = dist[key(x, y)] + 1; bfs.push([x + dx, y + dy]); }
    }
  }
  deadEnds.sort((a, b) => dist[key(...b)] - dist[key(...a)]);
  const bossCell = deadEnds[0];
  const rest = deadEnds.slice(1);
  const treasureCell = rest.splice(Math.floor(rand(run) * rest.length), 1)[0];
  const shopCell = rest.splice(Math.floor(rand(run) * rest.length), 1)[0];
  const graveCell = fallen.length && rest.length ? rest.splice(Math.floor(rand(run) * rest.length), 1)[0] : null;

  const floor = FLOORS[floorNumber - 1];
  const rooms = {};
  const grid = {};
  cells.forEach(([x, y], i) => {
    const id = `F${floorNumber}-R${i + 1}`;
    const k = key(x, y);
    let type = 'combat';
    if (i === 0) type = 'start';
    else if (k === key(...bossCell)) type = 'boss';
    else if (k === key(...treasureCell)) type = 'treasure';
    else if (k === key(...shopCell)) type = 'shop';
    else if (graveCell && k === key(...graveCell)) type = 'grave';
    const room = { id, x, y, type, known: 0, visited: false, cleared: type !== 'combat' && type !== 'boss' };
    if (type === 'combat') {
      const n = randInt(run, floor.roomEnemies[0], floor.roomEnemies[1]);
      room.enemyIds = Array.from({ length: n }, () => pick(run, floor.enemies).id);
    }
    if (type === 'boss') room.enemyIds = [floor.boss.id];
    if (type === 'treasure') room.items = [drawItem(run, 'treasure'), drawItem(run, 'treasure')].filter(Boolean);
    if (type === 'shop') {
      room.shop = [
        { slot: '1', kind: 'offering', label: 'Ofrenda (cura 1 corazón al usarla)', price: 5, sold: false },
        { slot: '2', kind: 'heal', label: 'Tamal (cura 1 corazón ahora)', price: 4, sold: false },
        { slot: '3', kind: 'item', item: drawItem(run, 'shop'), price: 15, sold: false },
      ];
    }
    if (type === 'grave') room.grave = { fallen: pick(run, fallen), used: false };
    rooms[id] = room; grid[k] = id;
  });

  run.map = { floor: floorNumber, rooms, grid, current: `F${floorNumber}-R1`, previous: null };
  const start = rooms[`F${floorNumber}-R1`];
  start.visited = true; start.known = 2;
  if (has(run, 'xoloitzcuintle')) revealFloor(run, 'all');
  if (has(run, 'collar_xolo')) revealFloor(run, 'boss');
  if (has(run, 'ojo_tecolote')) revealFloor(run, 'special');
  revealAdjacent(run);
}

// ─────────────────────────── la tumba: reliquia o tonalli ───────────────────────────
// El tonalli que absorbes depende de cómo murió el agente.
const TONALLI = {
  heavy: { label: '+1 de daño', lesson: 'murió aplastado por un golpe fuerte', apply: (run) => { run.player.damage += 1; } },
  boss: { label: '+10% de crítico', lesson: 'murió frente a un jefe', apply: (run) => { run.player.critChance += 0.1; } },
  strike: { label: '+1 corazón máximo', lesson: 'cayó golpe a golpe', apply: (run) => { run.player.maxHp += 2; } },
  flee: { label: '+1 corazón máximo', lesson: 'murió huyendo', apply: (run) => { run.player.maxHp += 2; } },
};
const TONALLI_COST = 2; // 1 corazón actual (no escudo)
const tonalliOf = (g) => TONALLI[g.kind] || TONALLI.strike;

// ─────────────────────────── combate ───────────────────────────
function spawnEnemy(run, id, slot) {
  const t = ALL_ENEMIES[id];
  return {
    slot: String(slot), id: t.id, name: t.name, emoji: t.emoji, boss: !!t.boss, final: !!t.final,
    hp: t.hp, maxHp: t.hp, strike: t.strike, heavy: t.heavy, intent: 'strike', burn: 0, patternIdx: 0,
  };
}
function nextSlot(run) {
  const used = new Set(run.combat.enemies.filter((e) => e.hp > 0).map((e) => e.slot));
  for (const s of ['1', '2', '3']) if (!used.has(s)) return s;
  return null;
}
function rollIntent(run, e) {
  const t = ALL_ENEMIES[e.id];
  let intent;
  if (t.pattern) {
    const pat = t.pattern2 && e.hp <= e.maxHp / 2 ? t.pattern2 : t.pattern;
    intent = pat[e.patternIdx % pat.length];
    e.patternIdx++;
  } else {
    intent = weighted(run, t.weights);
    if (intent === 'heavy') intent = 'heavy_strike';
  }
  if (intent === 'summon' && run.combat.enemies.filter((x) => x.hp > 0).length >= MAX_ENEMIES) intent = 'strike';
  e.intent = intent;
}
function startCombat(run, room) {
  const enemies = room.savedEnemies
    ? room.savedEnemies.map((e) => ({ ...e }))
    : room.enemyIds.map((id, i) => spawnEnemy(run, id, i + 1));
  run.combat = { roomId: room.id, enemies, defending: false, firstAttackDone: false, rounds: 0 };
  fx(run, { t: 'combat_start', boss: room.type === 'boss' });
  const names = enemies.map((e) => `${e.emoji} ${e.name}`).join(', ');
  log(run, room.type === 'boss' ? `¡PELEA CON EL JEFE! ${names} te cierra el paso. Las puertas se azotan.` : `¡Emboscada! ${names}. Las puertas se azotan.`);
  if (room.type === 'boss') { const lore = ALL_ENEMIES[enemies[0].id].lore; if (lore) log(run, lore); }
  if (!room.savedEnemies) {
    for (const e of enemies) rollIntent(run, e);
    if (has(run, 'aliento_ehecatl')) { run.combat.enemiesSkipTurn = true; log(run, '🌬️ El aliento de Ehécatl sopla: los enemigos pierden su primer turno.'); }
    if (has(run, 'huehuetl')) {
      log(run, '🥁 Retumba el tambor de guerra: cada enemigo recibe 3 de daño.');
      fx(run, { t: 'drum' });
      for (const e of enemies) { fx(run, { t: 'hit', slot: e.slot, dmg: 3, src: 'drum' }); damageEnemy(run, e, 3, 'drum'); }
    }
  }
  if (allDead(run)) winCombat(run);
}
const alive = (run) => run.combat.enemies.filter((e) => e.hp > 0);
const allDead = (run) => alive(run).length === 0;

function damageEnemy(run, e, dmg, source) {
  if (e.hp <= 0 || dmg <= 0) return;
  e.hp = Math.max(0, e.hp - dmg);
  run.stats.damageDealt += dmg;
  if (e.hp === 0) onKill(run, e, source);
}
function onKill(run, e) {
  run.stats.kills++;
  fx(run, { t: 'kill', slot: e.slot, boss: e.boss });
  let jade = 1 + (has(run, 'bolsa_cacao') ? 1 : 0);
  if (e.boss) jade += 10;
  run.player.jade += jade;
  log(run, `¡${e.emoji} ${e.name} es destruido! (+${jade} jade)`);
  if (has(run, 'hueso_ancestro') && rand(run) < 0.3) {
    if (heal(run, 1)) log(run, '🦴 El hueso del ancestro bebe su alma: curas medio corazón.');
  }
  if (has(run, 'mascara_xipe') && heal(run, 1)) log(run, '🎭 La máscara de Xipe Tótec se alimenta: curas medio corazón.');
  if (has(run, 'tzompantli') && run.stats.kills % 5 === 0) { run.player.damage += 1; log(run, `🗿 Otro cráneo en el tzompantli (${run.stats.kills} muertes): +1 de daño permanente.`); }
}

function playerDamagePerHit(run, e) {
  let dmg = run.player.damage;
  if (has(run, 'sangre_huitzilopochtli')) dmg += Math.floor((run.player.maxHp - run.player.hp) / 2);
  if (e.boss && has(run, 'diente_jaguar')) dmg = Math.floor(dmg * 1.5);
  if (!run.combat.firstAttackDone && has(run, 'garra_aguila')) dmg *= 3;
  return dmg;
}

function doAttack(run, targetSlot) {
  run._defer = [];
  let target = alive(run).find((e) => e.slot === targetSlot);
  const parts = [];
  for (let h = 0; h < run.player.hits; h++) {
    if (!target || target.hp <= 0) target = alive(run)[0];
    if (!target) break;
    if (has(run, 'mezcal') && rand(run) < 0.15) { parts.push('fallas por borracho (mezcal)'); fx(run, { t: 'miss', slot: target.slot }); continue; }
    let dmg = playerDamagePerHit(run, target);
    let crit = false;
    if (rand(run) < run.player.critChance) { dmg *= 2; crit = true; }
    const guarded = target.intent === 'guard';
    if (guarded) dmg = Math.max(1, Math.floor(dmg / 2));
    parts.push(`${dmg} a ${target.name}${crit ? ' (¡CRÍTICO!)' : ''}${guarded ? ' (se cubrió, a la mitad)' : ''}`);
    const t = target;
    fx(run, { t: 'hit', slot: t.slot, dmg, crit, guarded });
    damageEnemy(run, t, dmg);
    if (has(run, 'chile_habanero') && t.hp > 0) t.burn = 2;
    if (has(run, 'flecha_mixcoatl')) {
      const others = alive(run).filter((x) => x !== t);
      if (others.length) {
        const o = pick(run, others);
        const pd = Math.max(1, Math.floor(dmg / 2));
        parts.push(`${pd} perforante a ${o.name}`);
        fx(run, { t: 'hit', slot: o.slot, dmg: pd, pierce: true });
        damageEnemy(run, o, pd);
      }
    }
  }
  run.combat.firstAttackDone = true;
  const deferred = run._defer; delete run._defer;
  log(run, `Atacas: ${parts.join(', ') || 'no hay a quién pegarle'}.`);
  for (const m of deferred) log(run, m);
}

// kind = cómo te pegaron (heavy | boss | strike | flee); decide el tonalli que deja tu tumba.
function damagePlayer(run, halves, from, kind = 'strike') {
  if (halves <= 0) return;
  let left = halves;
  if (run.player.shield > 0) {
    const s = Math.min(run.player.shield, left);
    run.player.shield -= s; left -= s;
  }
  run.player.hp = Math.max(0, run.player.hp - left);
  run.stats.damageTaken += halves;
  fx(run, { t: 'hurt', amt: halves, shield: halves - left });
  if (run.player.hp === 0) {
    if (has(run, 'corazon_de_jade') && !run.reviveUsed) {
      run.reviveUsed = true;
      run.player.hp = 4;
      fx(run, { t: 'revive' });
      log(run, '💚 El corazón de jade se rompe... ¡y te levantas otra vez con 2 corazones!');
    } else {
      die(run, from, kind);
    }
  }
}

function enemiesAct(run) {
  const defending = run.combat.defending;
  const skip = run.combat.enemiesSkipTurn;
  run.combat.enemiesSkipTurn = false;
  if (skip) { log(run, '🌬️ El viento de Ehécatl los detiene: ningún enemigo actúa este turno.'); fx(run, { t: 'wind' }); }
  for (const e of skip ? [] : alive(run)) {
    if (run.status !== 'playing') break;
    if (has(run, 'mascara_calavera') && rand(run) < 0.2) { log(run, `💀 ${e.name} se congela de miedo y pierde su turno.`); fx(run, { t: 'freeze', slot: e.slot }); continue; }
    if (e.intent === 'guard') continue;
    if (e.intent === 'summon') {
      const slot = nextSlot(run);
      const t = ALL_ENEMIES[e.id];
      if (slot && t.summon) {
        const m = spawnEnemy(run, t.summon, slot);
        m.hp = m.maxHp = 1; // las invocaciones de los jefes mueren de 1 golpe
        run.combat.enemies = run.combat.enemies.filter((x) => !(x.slot === slot && x.hp <= 0));
        run.combat.enemies.push(m);
        rollIntent(run, m);
        fx(run, { t: 'summon', slot: e.slot, newSlot: m.slot });
        log(run, `¡${e.name} invoca a ${m.emoji} ${m.name}!`);
      }
      continue;
    }
    const heavy = e.intent === 'heavy_strike';
    let dmg = heavy && !has(run, 'velo_mictecacihuatl') ? e.heavy : e.strike;
    if (defending) dmg = has(run, 'chimalli') ? 0 : heavy ? Math.floor(dmg / 2) : 0;
    if (dmg > 0 && has(run, 'humo_copal_negro') && rand(run) < 0.3) { log(run, `🌫️ ${e.emoji} ${e.name} ataca, pero el humo de copal negro te esconde: lo esquivas.`); fx(run, { t: 'enemy_attack', slot: e.slot, heavy, dmg: 0, dodged: true }); continue; }
    log(run, dmg === 0
      ? `${e.emoji} ${e.name} ${heavy ? 'lanza un golpe fuerte' : 'ataca'}, pero lo bloqueas por completo.`
      : `${e.emoji} ${e.name} ${heavy ? 'conecta un GOLPE FUERTE' : 'te golpea'}${defending ? ' a pesar de tu guardia' : ''}: -${hearts(dmg)} corazones.`);
    fx(run, { t: 'enemy_attack', slot: e.slot, heavy, dmg, blocked: dmg === 0 });
    damagePlayer(run, dmg, `${e.name} (piso ${run.floor})`, e.boss ? 'boss' : heavy ? 'heavy' : 'strike');
    if (defending && has(run, 'espejo_humeante')) {
      log(run, `🪞 El espejo humeante refleja 4 de daño a ${e.name}.`);
      fx(run, { t: 'hit', slot: e.slot, dmg: 4, src: 'mirror' });
      damageEnemy(run, e, 4);
    }
  }
  if (run.status !== 'playing') return;
  // quemaduras
  for (const e of alive(run)) {
    if (e.burn > 0) { e.burn--; log(run, `🌶️ ${e.name} se quema: 2 de daño.`); fx(run, { t: 'hit', slot: e.slot, dmg: 2, src: 'burn' }); damageEnemy(run, e, 2); }
  }
  for (const e of alive(run)) rollIntent(run, e);
  run.combat.defending = false;
  run.combat.rounds++;
  // limpia muertos que no sean jefe (para liberar slots)
  run.combat.enemies = run.combat.enemies.filter((e) => e.hp > 0 || e.boss);
}

function winCombat(run) {
  const room = run.map.rooms[run.combat.roomId];
  room.cleared = true;
  room.savedEnemies = null;
  run.combat = null;
  fx(run, { t: room.type === 'boss' ? 'boss_down' : 'room_cleared' });
  if (room.type === 'boss') {
    run.stats.bossesKilled++;
    run.bossKills = [...(run.bossKills || []), { floor: run.floor, turn: run.turn }]; // para los logros del Descenso
    const floor = FLOORS[run.floor - 1];
    if (floor.boss.final) { win(run); return; }
    room.bossItem = drawItem(run, 'boss');
    room.trapdoor = true;
    if (heal(run, 2)) log(run, 'La muerte del jefe libera una ráfaga de tonalli: curas 1 corazón.');
    const drop = room.bossItem ? `${BY_ID[room.bossItem].emoji} ${BY_ID[room.bossItem].name} en un pedestal` : 'solo polvo';
    log(run, `¡El jefe cae! Deja ${drop}, y se abre una trampilla hacia el piso ${run.floor + 1}.`);
    const pactRoll = rand(run);
    if (has(run, 'corazon_ofrendado') || pactRoll < PACT_CHANCE) openAltar(run, room);
    return;
  }
  run.stats.roomsCleared++;
  log(run, 'Cuarto limpio. Las puertas se abren.');
  if (has(run, 'atole') && heal(run, 1)) log(run, '☕ Un trago de atole: curas medio corazón.');
  const luck = has(run, 'pluma_quetzal');
  if (rand(run) < (luck ? 0.7 : 0.45)) {
    const drop = weighted(run, { jade: 4, offering: 2, heart: 3 });
    if (drop === 'jade') { const j = randInt(run, 2, 5); run.player.jade += j; log(run, `Botín: ${j} de jade.`); }
    if (drop === 'offering') { run.player.offerings++; log(run, 'Botín: una ofrenda 🕯️.'); }
    if (drop === 'heart') { heal(run, 2); log(run, 'Botín: un corazón rojo ❤️ (curas 1 corazón).'); }
  }
}

// ─────────────────────────── el Altar Negro (pactos) ───────────────────────────
// Tras un jefe puede abrirse una puerta nueva a un callejón pegado SOLO al cuarto del jefe.
//   blood: cada objeto cuesta corazones máximos; puedes tomar varios.
//   free:  los objetos son gratis, pero solo puedes tomar uno.
function openAltar(run, bossRoom) {
  const kind = rand(run) < 0.5 ? 'blood' : 'free';
  const n = randInt(run, 1, 3);
  const offers = [];
  for (let i = 0; i < n; i++) {
    const item = drawItem(run, 'pact');
    if (item) offers.push({ slot: String(offers.length + 1), item, costMaxHp: kind === 'blood' ? (BY_ID[item].pactCost || 2) : 0, taken: false });
  }
  if (!offers.length) return;
  const altar = { kind, offers, closed: false };
  // celda libre junto al jefe que no toque ninguna otra sala (así solo tiene una puerta)
  const free = (x, y) => !run.map.grid[key(x, y)];
  const spots = Object.values(DIRS)
    .map(([dx, dy]) => [bossRoom.x + dx, bossRoom.y + dy])
    .filter(([x, y]) => free(x, y) && Object.values(DIRS).every(([ex, ey]) => (x + ex === bossRoom.x && y + ey === bossRoom.y) || free(x + ex, y + ey)));
  let where = bossRoom;
  if (spots.length) {
    const [x, y] = pick(run, spots);
    const id = `F${run.floor}-ALTAR`;
    where = { id, x, y, type: 'altar', known: 2, visited: false, cleared: true };
    run.map.rooms[id] = where;
    run.map.grid[key(x, y)] = id;
  }
  where.altar = altar;
  fx(run, { t: 'altar_open', room: where.id });
  const list = offers.map((o) => `${o.slot}) ${BY_ID[o.item].emoji} ${BY_ID[o.item].name}${o.costMaxHp ? ` por ${hearts(o.costMaxHp)} ❤ máx.` : ''}`).join(', ');
  const rule = kind === 'blood' ? 'Cada pacto se paga con corazones máximos, para siempre. Puedes sellar varios.' : 'Esta vez la ofrenda es gratis... pero solo puedes tomar una.';
  log(run, `${where === bossRoom ? 'Un altar negro surge del suelo.' : '🌑 Se abre una puerta nueva hacia el ALTAR NEGRO.'} Mictlantecuhtli ofrece pactos: ${list}. ${rule}`);
}

function die(run, cause, kind = 'strike') {
  run.status = 'dead';
  fx(run, { t: 'death' });
  run.endedAt = run.turn;
  run.result = { outcome: 'dead', cause: `asesinado por ${cause}`, deathKind: kind, floorReached: run.floor, score: score(run) };
  log(run, `☠️ Moriste en el piso ${run.floor}, asesinado por ${cause}. Tu tumba se queda en el Mictlán para la siguiente alma.`);
}
function win(run) {
  run.status = 'won';
  fx(run, { t: 'win' });
  run.endedAt = run.turn;
  run.result = { outcome: 'won', cause: 'derrotó a Mictlantecuhtli', floorReached: run.floor, score: score(run) };
  log(run, '🌅 MICTLANTECUHTLI CAE. Tu alma es libre. ¡GANASTE!');
}
function score(run) {
  return run.stats.kills * 10 + run.stats.bossesKilled * 150 + run.player.jade + (run.status === 'won' ? 1000 : 0) + (run.floor - 1) * 50;
}

// ─────────────────────────── crear partida ───────────────────────────
function createRun({ id, callsign, seed, graveyard, descent }) {
  const run = {
    id, callsign: (callsign || 'byte').slice(0, 40), seed, seedHash: sha256(seed), rng: 0,
    ...(descent ? { descent } : {}),
    status: 'playing', turn: 0, floor: 1,
    player: { hp: START_HP, maxHp: START_HP, shield: 0, damage: 4, hits: 1, critChance: 0.05, offerings: 2, jade: 0 },
    items: [], seenItems: [], reviveUsed: false,
    map: null, combat: null,
    stats: { kills: 0, roomsCleared: 0, bossesKilled: 0, damageDealt: 0, damageTaken: 0 },
    events: [], actions: [], recentFx: [],
    graveyard: (graveyard || []).slice(-60),
    result: null,
  };
  generateFloor(run, 1);
  log(run, `${run.callsign} desciende al Mictlán. Piso 1: ${FLOORS[0].name}, ${FLOORS[0].subtitle}. Encuentra al jefe y baja más.`);
  return run;
}

// ─────────────────────────── acciones ───────────────────────────
const ACTIONS = ['move', 'attack', 'defend', 'use_offering', 'flee', 'take_item', 'claim_remains', 'buy', 'accept_pact', 'descend'];

// Devuelve { error } si la acción no es válida (sin consumir azar ni turno).
function applyAction(run, action, args = {}) {
  if (run.status !== 'playing') return { error: `la partida terminó (${run.status}). Puntuación final: ${run.result.score}.` };
  if (!ACTIONS.includes(action)) return { error: `acción desconocida "${action}". Válidas: ${ACTIONS.join(', ')}` };
  const room = curRoom(run);
  const inCombat = !!run.combat;
  const fail = (m) => ({ error: m });

  // validaciones primero (sin tocar el rng)
  switch (action) {
    case 'move': {
      if (inCombat) return fail('las puertas están cerradas durante una pelea: attack, defend, use_offering o flee.');
      const d = String(args.direction || '').toLowerCase();
      if (!DIRS[d]) return fail('direction debe ser north, south, east o west.');
      if (!neighbors(run, room)[d]) return fail(`no hay puerta al ${DIR_ES[d]} (${d}). Puertas aquí: ${Object.keys(neighbors(run, room)).join(', ')}.`);
      break;
    }
    case 'attack': {
      if (!inCombat) return fail('no hay nada que atacar en este cuarto.');
      const t = String(args.target || '');
      if (!alive(run).some((e) => e.slot === t)) return fail(`no hay enemigo vivo en el slot "${t}". Slots vivos: ${alive(run).map((e) => e.slot).join(', ')}.`);
      break;
    }
    case 'defend': if (!inCombat) return fail('solo puedes defenderte durante una pelea.'); break;
    case 'flee': {
      if (!inCombat) return fail('no hay nada de qué huir.');
      if (room.type === 'boss') return fail('no puedes huir de un jefe.');
      if (!run.map.previous) return fail('no hay a dónde huir.');
      break;
    }
    case 'use_offering': {
      if (run.player.offerings < 1) return fail('ya no te quedan ofrendas.');
      if (run.player.hp >= run.player.maxHp) return fail('ya tienes la vida completa.');
      break;
    }
    case 'take_item': {
      if (inCombat) return fail('termina la pelea primero.');
      if (!takeable(run, room)) return fail(room.grave && !room.grave.used ? 'esto es una tumba: usa claim_remains con choice "relic" o "tonalli".' : 'no hay nada que tomar en este cuarto.');
      if (room.type === 'treasure' && !room.bossItem) {
        const c = String(args.choice || '');
        if (!room.items[Number(c) - 1] || !/^[12]$/.test(c)) return fail(`hay dos tesoros y solo puedes tomar uno: choice debe ser ${room.items.map((_, i) => `"${i + 1}"`).join(' o ')}.`);
      }
      break;
    }
    case 'claim_remains': {
      if (inCombat) return fail('termina la pelea primero.');
      if (!(room.grave && !room.grave.used)) return fail('aquí no hay restos que reclamar.');
      const c = String(args.choice || '').toLowerCase();
      if (c !== 'relic' && c !== 'tonalli') return fail('choice debe ser "relic" (tomar su objeto) o "tonalli" (absorber su alma).');
      if (c === 'tonalli' && run.player.hp <= TONALLI_COST) return fail(`absorber su tonalli cuesta ${hearts(TONALLI_COST)} corazón y solo tienes ${hearts(run.player.hp)}. Te mataría.`);
      break;
    }
    case 'buy': {
      if (room.type !== 'shop') return fail('no estás en una tienda.');
      const s = room.shop.find((x) => x.slot === String(args.slot || ''));
      if (!s) return fail('slot debe ser 1, 2 o 3.');
      if (s.sold) return fail(`el slot ${s.slot} ya se vendió.`);
      if (s.kind === 'item' && !s.item) return fail('ese slot está vacío.');
      if (run.player.jade < s.price) return fail(`no te alcanza el jade: cuesta ${s.price} y tienes ${run.player.jade}.`);
      if (s.kind === 'heal' && run.player.hp >= run.player.maxHp) return fail('ya tienes la vida completa; el tamal se desperdiciaría.');
      break;
    }
    case 'accept_pact': {
      if (inCombat) return fail('termina la pelea primero.');
      const al = room.altar;
      if (!al || al.closed || !al.offers.some((o) => !o.taken)) return fail('aquí no hay ningún pacto.');
      const o = al.offers.find((x) => x.slot === String(args.slot || ''));
      const open = al.offers.filter((x) => !x.taken).map((x) => x.slot).join(', ');
      if (!o) return fail(`slot debe ser uno de los pactos del altar: ${open}.`);
      if (o.taken) return fail(`el pacto ${o.slot} ya está sellado. Quedan: ${open}.`);
      if (run.player.maxHp <= o.costMaxHp) return fail(`ese pacto cuesta ${hearts(o.costMaxHp)} corazones máximos y solo tienes ${hearts(run.player.maxHp)}. Te mataría.`);
      break;
    }
    case 'descend': {
      if (inCombat) return fail('termina la pelea primero.');
      if (!room.trapdoor) return fail('aquí no hay trampilla. Primero derrota al jefe de este piso.');
      break;
    }
  }

  // la acción es válida: cuenta como turno
  run.turn++;
  run.actions.push(args && Object.keys(args).length ? [action, args] : [action]);
  run._fx = [];

  switch (action) {
    case 'move': {
      const d = String(args.direction).toLowerCase();
      const next = neighbors(run, room)[d];
      run.map.previous = room.id;
      run.map.current = next.id;
      const first = !next.visited;
      fx(run, { t: 'move', dir: d, from: room.id, to: next.id });
      next.visited = true; next.known = 2;
      revealAdjacent(run);
      log(run, `Vas al ${DIR_ES[d]} y entras a ${describeRoomShort(next)}${first ? '' : ' (ya visitado)'}.`);
      if ((next.type === 'combat' || next.type === 'boss') && !next.cleared) startCombat(run, next);
      else describeOnEnter(run, next);
      break;
    }
    case 'attack': {
      doAttack(run, String(args.target));
      if (allDead(run)) winCombat(run); else { enemiesAct(run); if (run.combat && allDead(run)) winCombat(run); }
      break;
    }
    case 'defend': {
      run.combat.defending = true;
      fx(run, { t: 'defend' });
      log(run, 'Levantas tu guardia.');
      if (has(run, 'lagrima_tlaloc') && heal(run, 1)) log(run, '🌧️ La lágrima de Tláloc cae sobre ti: curas medio corazón.');
      enemiesAct(run);
      if (run.combat && allDead(run)) winCombat(run);
      break;
    }
    case 'use_offering': {
      run.player.offerings--;
      fx(run, { t: 'offering' });
      const amt = 2 + (has(run, 'ofrenda_familiar') ? 2 : 0);
      const h = heal(run, amt);
      log(run, `🕯️ Quemas una ofrenda: curas ${hearts(h)} corazones.`);
      if (inCombat) { enemiesAct(run); if (run.combat && allDead(run)) winCombat(run); }
      break;
    }
    case 'flee': {
      const cost = has(run, 'sonaja') ? 0 : 1;
      room.savedEnemies = run.combat.enemies.filter((e) => e.hp > 0).map((e) => ({ ...e }));
      run.combat = null;
      const back = run.map.rooms[run.map.previous];
      fx(run, { t: 'flee', dir: Object.keys(DIRS).find((k) => room.x + DIRS[k][0] === back.x && room.y + DIRS[k][1] === back.y), from: room.id, to: back.id });
      run.map.previous = room.id;
      run.map.current = back.id;
      log(run, `Huyes de vuelta a ${describeRoomShort(back)}${cost ? ', y te pegan al salir (-0.5 corazones)' : ' (la sonaja te guía, sin daño)'}. Los enemigos se quedan ahí.`);
      damagePlayer(run, cost, `enemigos mientras huía (piso ${run.floor})`, 'flee');
      break;
    }
    case 'take_item': doTake(run, room, String(args.choice || '')); break;
    case 'claim_remains': claimRemains(run, room, String(args.choice).toLowerCase()); break;
    case 'buy': {
      const s = room.shop.find((x) => x.slot === String(args.slot));
      run.player.jade -= s.price;
      s.sold = true;
      fx(run, { t: 'buy', slot: s.slot });
      if (s.kind === 'offering') { run.player.offerings++; log(run, `Compras una ofrenda por ${s.price} de jade.`); }
      if (s.kind === 'heal') { heal(run, 2); log(run, `Te comes un tamal por ${s.price} de jade: curas 1 corazón.`); }
      if (s.kind === 'item') { log(run, `Compras ${BY_ID[s.item].name} por ${s.price} de jade.`); giveItem(run, s.item); }
      break;
    }
    case 'accept_pact': {
      const al = room.altar;
      const o = al.offers.find((x) => x.slot === String(args.slot));
      o.taken = true;
      fx(run, { t: 'pact', slot: o.slot, blood: al.kind === 'blood' });
      if (al.kind === 'blood') {
        run.player.maxHp -= o.costMaxHp;
        run.player.hp = Math.min(run.player.hp, run.player.maxHp);
        log(run, `🩸 Sellas el pacto con Mictlantecuhtli. Pierdes ${hearts(o.costMaxHp)} corazones máximos para siempre.`);
      } else {
        al.closed = true;
        const gone = al.offers.filter((x) => !x.taken);
        log(run, `🕯️ Aceptas la ofrenda de Mictlantecuhtli.${gone.length ? ` ${gone.map((x) => `${BY_ID[x.item].emoji} ${BY_ID[x.item].name}`).join(', ')} se hunde en la oscuridad.` : ''}`);
      }
      giveItem(run, o.item);
      break;
    }
    case 'descend': {
      fx(run, { t: 'descend', floor: run.floor + 1 });
      run.floor++;
      run.floorStartTurn = run.turn; // lastEvents solo muestra lo que pasó desde aquí
      generateFloor(run, run.floor);
      const f = FLOORS[run.floor - 1];
      log(run, `Caes por la trampilla. Piso ${run.floor}: ${f.name}, ${f.subtitle}.${run.floor === FLOORS_TOTAL ? ' Mictlantecuhtli espera en el fondo.' : ''}`);
      if (has(run, 'cempasuchil') && heal(run, 4)) log(run, '🌼 El camino de cempasúchil te cura 2 corazones.');
      if (has(run, 'piel_ocelote')) { run.player.shield += 4; log(run, '🐾 La piel de ocelote te envuelve: +2 corazones de escudo.'); }
      break;
    }
  }
  run.recentFx = [...(run.recentFx || []), { turn: run.turn, fx: run._fx }].slice(-6);
  delete run._fx;
  return { ok: true };
}

function takeable(run, room) {
  if (room.type === 'treasure' && room.items && room.items.length) return true;
  if (room.bossItem) return true;
  return false;
}
function doTake(run, room, choice) {
  if (room.bossItem) { const id = room.bossItem; room.bossItem = null; giveItem(run, id); return; }
  if (room.type === 'treasure') {
    const id = room.items[Number(choice) - 1];
    const left = room.items.filter((x) => x !== id);
    room.items = [];
    if (left.length) log(run, `Tomas un tesoro. ${left.map((x) => `${BY_ID[x].emoji} ${BY_ID[x].name}`).join(', ')} se hace polvo.`);
    giveItem(run, id);
  }
}
function claimRemains(run, room, choice) {
  const g = room.grave.fallen;
  room.grave.used = true;
  fx(run, { t: 'claim', choice });
  if (choice === 'relic') {
    if (!run.items.includes(g.item)) {
      log(run, `🪦 Te arrodillas ante los restos de ${g.callsign}, que murió en el turno ${g.turn}, y tomas lo que dejó. Su tonalli se desvanece.`);
      giveItem(run, g.item);
    } else {
      run.player.jade += 10;
      log(run, `🪦 ${g.callsign} dejó ${BY_ID[g.item].name}, que ya llevas. En su lugar tomas sus 10 de jade. Su tonalli se desvanece.`);
    }
    return;
  }
  const t = tonalliOf(g);
  run.player.hp -= TONALLI_COST;
  t.apply(run);
  log(run, `🔥 Absorbes el tonalli de ${g.callsign}, que ${t.lesson}. Quema (-${hearts(TONALLI_COST)} corazón), pero aprendes de su muerte: ${t.label}. Su ${BY_ID[g.item].name} se vuelve ceniza.`);
}

// ─────────────────────────── descripciones ───────────────────────────
const TYPE_LABEL = { start: 'el cuarto de inicio', combat: 'un cuarto de pelea', treasure: 'la sala del TESORO', shop: 'la TIENDA', grave: 'una TUMBA', altar: 'el ALTAR NEGRO', boss: 'el cuarto del JEFE' };
function describeRoomShort(r) { return TYPE_LABEL[r.type] || 'un cuarto'; }
function describeOnEnter(run, room) {
  if (room.type === 'treasure' && room.items.length) log(run, `Dos pedestales: ${room.items.map((x, i) => `${i + 1}) ${BY_ID[x].emoji} ${BY_ID[x].name}`).join(' o ')}. Solo puedes tomar uno. (take_item choice)`);
  if (room.type === 'shop') log(run, 'Un mercader esqueleto sonríe. "Solo jade, amigo." (buy)');
  if (room.grave && !room.grave.used) {
    const g = room.grave.fallen;
    log(run, `🪦 Los restos de ${g.callsign}, un agente que murió en este piso. Su ${BY_ID[g.item].emoji} ${BY_ID[g.item].name} todavía brilla... y también su tonalli (${tonalliOf(g).label}). Solo puedes tomar uno. (claim_remains)`);
  }
  if (room.type === 'altar' && !room.altar.closed && room.altar.offers.some((o) => !o.taken)) {
    const al = room.altar;
    const list = al.offers.filter((o) => !o.taken).map((o) => `${o.slot}) ${BY_ID[o.item].emoji} ${BY_ID[o.item].name}${o.costMaxHp ? ` por ${hearts(o.costMaxHp)} ❤ máx.` : ''}`).join(', ');
    log(run, `🌑 Velas negras y humo de copal. ${al.kind === 'blood' ? 'Pactos de sangre' : 'Una ofrenda gratuita (solo una)'}: ${list}. (accept_pact slot)`);
  }
}

// ─────────────────────────── rutas en el mapa ───────────────────────────
function route(run, isGoal) {
  const start = curRoom(run);
  const prev = { [start.id]: null };
  const q = [start];
  while (q.length) {
    const r = q.shift();
    if (r !== start && isGoal(r)) {
      const path = [];
      let cur = r.id;
      while (prev[cur]) { path.unshift(prev[cur].dir); cur = prev[cur].from; }
      return path;
    }
    for (const [d, n] of Object.entries(neighbors(run, r))) {
      if (n.known === 0 || prev[n.id] !== undefined) continue;
      prev[n.id] = { from: r.id, dir: d };
      q.push(n);
    }
  }
  return null;
}

// ─────────────────────────── estado público (lo que ve el agente) ───────────────────────────
function availableActions(run) {
  if (run.status !== 'playing') return [];
  const room = curRoom(run);
  const a = [];
  if (run.combat) {
    a.push({ action: 'attack', target: alive(run).map((e) => e.slot) });
    a.push({ action: 'defend' });
    if (run.player.offerings > 0 && run.player.hp < run.player.maxHp) a.push({ action: 'use_offering' });
    if (room.type !== 'boss' && run.map.previous) a.push({ action: 'flee', note: has(run, 'sonaja') ? 'gratis' : 'cuesta 0.5 corazones' });
    return a;
  }
  a.push({ action: 'move', direction: Object.keys(neighbors(run, room)) });
  if (takeable(run, room)) a.push(room.type === 'treasure' ? { action: 'take_item', choice: room.items.map((_, i) => String(i + 1)) } : { action: 'take_item' });
  if (room.grave && !room.grave.used) a.push({ action: 'claim_remains', choice: run.player.hp > TONALLI_COST ? ['relic', 'tonalli'] : ['relic'] });
  if (room.type === 'shop') {
    const s = room.shop.filter((x) => !x.sold && (x.kind !== 'item' || x.item) && x.price <= run.player.jade && !(x.kind === 'heal' && run.player.hp >= run.player.maxHp));
    if (s.length) a.push({ action: 'buy', slot: s.map((x) => x.slot) });
  }
  if (room.altar && !room.altar.closed) {
    const s = room.altar.offers.filter((o) => !o.taken && run.player.maxHp > o.costMaxHp);
    if (s.length) a.push({ action: 'accept_pact', slot: s.map((o) => o.slot) });
  }
  if (room.trapdoor) a.push({ action: 'descend' });
  if (run.player.offerings > 0 && run.player.hp < run.player.maxHp) a.push({ action: 'use_offering' });
  return a;
}

function publicRoom(run, r) {
  return {
    id: r.id, x: r.x, y: r.y,
    type: r.known >= 2 ? r.type : 'unexplored',
    visited: r.visited,
    cleared: r.visited ? r.cleared : undefined,
    here: r.id === run.map.current,
  };
}

// Eventos del piso actual (al bajar se empieza limpio, para no confundir pisos).
function floorEvents(run) {
  const from = run.floorStartTurn || 0;
  return run.events.filter((e) => { const m = /^\[t(\d+)\]/.exec(e); return !m || Number(m[1]) >= from; });
}

// Una frase con la verdad sobre dónde está el agente. Solo lee el estado: no usa azar.
const EXIT_LABEL = { start: 'la entrada', combat: 'pelea', treasure: 'TESORO', shop: 'TIENDA', grave: 'TUMBA', altar: 'ALTAR NEGRO', boss: 'JEFE' };
function situation(run, room, exits, f) {
  if (run.status !== 'playing') return `La partida terminó (${run.status}) en el piso ${run.floor} de ${FLOORS_TOTAL}.`;
  const where = room.type === 'start' ? `la ENTRADA del piso ${run.floor}` : TYPE_LABEL[room.type] || room.type;
  const parts = [`Piso ${run.floor} de ${FLOORS_TOTAL} (${f.name}). Estás DENTRO de ${where} (${room.id}).`.replace('DENTRO de el ', 'DENTRO del ')];
  if (run.floor > 1 && run.turn === run.floorStartTurn) parts.push(`Acabas de bajar: lo anterior fue en el piso ${run.floor - 1} y ya quedó atrás.`);
  if (run.combat) {
    parts.push(`Estás peleando contra ${alive(run).map((e) => `${e.name} (slot ${e.slot})`).join(', ')}. Las puertas están cerradas hasta que ganes${room.type === 'boss' ? '' : ' o uses flee'}.`);
  } else {
    const here = [];
    if (room.type === 'treasure') here.push(room.items.length ? `pedestales del tesoro: ${room.items.map((x, i) => `${i + 1} = ${BY_ID[x].name}`).join(', ')} (take_item)` : 'el tesoro ya está vacío');
    if (room.bossItem) here.push(`pedestal del jefe con ${BY_ID[room.bossItem].name} (take_item 1)`);
    if (room.trapdoor) here.push(`la trampilla al piso ${run.floor + 1} (descend)`);
    if (room.type === 'shop') here.push('la tienda (buy)');
    if (room.grave && !room.grave.used) here.push(`la tumba de ${room.grave.fallen.callsign} (claim_remains)`);
    if (room.altar && !room.altar.closed && room.altar.offers.some((o) => !o.taken)) here.push('los pactos del Altar Negro (accept_pact)');
    parts.push(here.length ? `Aquí hay: ${here.join('; ')}.` : 'Aquí no hay nada que tomar.');
  }
  const doors = Object.entries(exits).filter(([, x]) => x).map(([d, x]) => {
    if (x.type === 'unexplored') return `${d} (${DIR_ES[d]}) → sin explorar`;
    return `${d} (${DIR_ES[d]}) → ${EXIT_LABEL[x.type] || x.type}${x.visited ? (x.cleared ? ', ya visitado' : ', con enemigos') : ', sin visitar'}`;
  });
  parts.push(`Puertas a cuartos VECINOS (no estás en ellos): ${doors.join('; ')}.`);
  return parts.join(' ');
}

function toState(run, extra = {}) {
  const room = curRoom(run);
  const f = FLOORS[run.floor - 1];
  const exits = {};
  for (const d of Object.keys(DIRS)) {
    const n = neighbors(run, room)[d];
    exits[d] = n ? { room: n.id, type: n.known >= 2 ? n.type : 'unexplored', visited: n.visited, cleared: n.visited ? n.cleared : null } : null;
  }
  const contents = {};
  const owned = (x) => (run.descent && run.items.includes(x) ? { alreadyOwned: 'ya lo tienes: recibes 10 de jade' } : {});
  if (room.type === 'treasure') contents.treasure = room.items.length ? room.items.map((x, i) => ({ choice: String(i + 1), item: publicItem(x), ...owned(x) })) : null;
  if (room.bossItem) contents.pedestal = publicItem(room.bossItem);
  if (room.altar && !room.altar.closed && room.altar.offers.some((o) => !o.taken)) {
    const al = room.altar;
    contents.altar = {
      kind: al.kind,
      rule: al.kind === 'blood' ? 'pacto de sangre: cada objeto cuesta corazones máximos para siempre; puedes sellar varios' : 'ofrenda gratuita: no cuesta nada, pero solo puedes tomar UNO',
      pacts: al.offers.filter((o) => !o.taken).map((o) => ({ slot: o.slot, item: publicItem(o.item), costMaxHearts: o.costMaxHp / 2, canAfford: run.player.maxHp > o.costMaxHp })),
    };
  }
  if (room.trapdoor) contents.trapdoor = `baja al piso ${run.floor + 1}`;
  if (room.type === 'shop') contents.shop = room.shop.map((s) => ({ slot: s.slot, sold: s.sold, price: s.price, what: s.kind === 'item' ? publicItem(s.item) : s.label, canAfford: run.player.jade >= s.price, ...(s.kind === 'item' && !s.sold ? owned(s.item) : {}) }));
  if (room.grave && !room.grave.used) {
    const g = room.grave.fallen;
    const t = tonalliOf(g);
    contents.tomb = {
      fallenAgent: g.callsign, diedOnTurn: g.turn, howTheyDied: t.lesson, onchainRecord: g.tx || null,
      chooseOne: {
        relic: { item: publicItem(g.item), alreadyOwned: run.items.includes(g.item) ? 'ya lo tienes: recibes 10 de jade' : undefined },
        tonalli: { gain: t.label, costHearts: TONALLI_COST / 2 },
      },
    };
  }
  const bossRoom = Object.values(run.map.rooms).find((r) => r.type === 'boss');
  const skip = run.combat && run.combat.enemiesSkipTurn;
  const heavyDmg = (e) => (has(run, 'velo_mictecacihuatl') ? e.strike : e.heavy);
  const intentDmg = (e) => (skip ? 0 : e.intent === 'strike' ? e.strike / 2 : e.intent === 'heavy_strike' ? heavyDmg(e) / 2 : 0);

  const state = {
    game: 'Mictlán',
    runId: run.id,
    callsign: run.callsign,
    status: run.status,
    turn: run.turn,
    floor: run.floor,
    floorsTotal: FLOORS_TOTAL,
    floorName: `${f.name} — ${f.subtitle}`,
    situation: situation(run, room, exits, f),
    player: {
      hearts: hearts(run.player.hp),
      maxHearts: hearts(run.player.maxHp),
      hp: run.player.hp,
      maxHp: run.player.maxHp,
      shieldHearts: hearts(run.player.shield),
      damage: run.player.damage + (has(run, 'sangre_huitzilopochtli') ? Math.floor((run.player.maxHp - run.player.hp) / 2) : 0),
      hitsPerAttack: run.player.hits,
      critChancePercent: Math.round(run.player.critChance * 100),
      offerings: run.player.offerings,
      jade: run.player.jade,
      extraLife: has(run, 'corazon_de_jade') && !run.reviveUsed,
    },
    items: run.items.map(publicItem),
    room: { id: room.id, type: room.type, cleared: room.cleared, contents, exits },
    combat: run.combat
      ? {
          youMustFight: true,
          enemiesLoseNextTurn: !!skip,
          enemies: alive(run).map((e) => ({
            slot: e.slot, name: e.name, emoji: e.emoji, boss: e.boss, hp: e.hp, maxHp: e.maxHp,
            nextIntent: e.intent, nextHitHearts: intentDmg(e), burning: e.burn > 0,
          })),
          incomingHeartsIfYouDontDefend: alive(run).reduce((s, e) => s + intentDmg(e), 0),
        }
      : null,
    map: {
      rooms: Object.values(run.map.rooms).filter((r) => r.known > 0).map((r) => publicRoom(run, r)),
      roomsOnFloor: Object.keys(run.map.rooms).length,
      roomsVisited: Object.values(run.map.rooms).filter((r) => r.visited).length,
      bossRoomKnown: bossRoom.known >= 2,
      routeToBoss: bossRoom.known >= 2 && bossRoom.id !== room.id ? route(run, (r) => r.type === 'boss') : null,
      routeToNearestUnexplored: route(run, (r) => !r.visited),
    },
    availableActions: availableActions(run),
    lastEvents: floorEvents(run).slice(-8),
    recentFx: run.recentFx || [],
    stats: { kills: run.stats.kills, roomsCleared: run.stats.roomsCleared, bossesKilled: run.stats.bossesKilled },
    score: run.status === 'playing' ? score(run) : run.result.score,
    result: run.result,
    ...extra,
  };
  return state;
}

// Re-juega una partida desde cero con la semilla revelada y compara el resultado.
function replay(record) {
  const run = createRun({ id: record.id, callsign: record.callsign, seed: record.seed, graveyard: record.graveyard, descent: record.descent });
  for (const [a, args] of record.actions) {
    const r = applyAction(run, a, args || {});
    if (r.error) return { ok: false, error: `el replay rechazó la acción ${a}: ${r.error}` };
  }
  return { ok: true, status: run.status, score: run.status === 'playing' ? score(run) : run.result.score, turn: run.turn };
}

module.exports = { createRun, applyAction, toState, replay, sha256, ACTIONS, curRoom, FLOORS_TOTAL };
