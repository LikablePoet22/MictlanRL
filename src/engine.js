// Motor de Mictlán. Es DETERMINISTA: dada la misma semilla, el mismo cementerio
// y la misma lista de acciones, siempre sale exactamente la misma partida.
// Eso es lo que permite verificar en Solana que el azar no fue manipulado.
//
// hp está en MEDIOS corazones (2 = 1 corazón).

const crypto = require('crypto');
const { ITEMS, BY_ID, bindHelpers, publicItem } = require('./items');
const { FLOORS, ALL_ENEMIES } = require('./enemies');

const DIRS = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
const DIR_ES = { north: 'north', south: 'south', east: 'east', west: 'west' }; // (antes en español; ahora todo el texto del juego va en inglés)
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
  if (run.descent && run.items.includes(id)) { run.player.jade += 10; log(run, `You already carry ${BY_ID[id].emoji} ${BY_ID[id].name}: you take 10 jade instead.`); return; }
  run.items.push(id);
  fx(run, { t: 'item', id });
  BY_ID[id].apply(run);
  log(run, `You pick up ${BY_ID[id].emoji} ${BY_ID[id].name}: ${BY_ID[id].description}`);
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
        { slot: '1', kind: 'offering', label: 'Offering (heals 1 heart when used)', price: 5, sold: false },
        { slot: '2', kind: 'heal', label: 'Tamal (heals 1 heart now)', price: 4, sold: false },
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
  heavy: { label: '+1 damage', lesson: 'was crushed by a heavy strike', apply: (run) => { run.player.damage += 1; } },
  boss: { label: '+10% crit chance', lesson: 'died facing a boss', apply: (run) => { run.player.critChance += 0.1; } },
  strike: { label: '+1 max heart', lesson: 'fell blow by blow', apply: (run) => { run.player.maxHp += 2; } },
  flee: { label: '+1 max heart', lesson: 'died running away', apply: (run) => { run.player.maxHp += 2; } },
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
  log(run, room.type === 'boss' ? `BOSS FIGHT! ${names} blocks your way. The doors slam shut.` : `Ambush! ${names}. The doors slam shut.`);
  if (room.type === 'boss') { const lore = ALL_ENEMIES[enemies[0].id].lore; if (lore) log(run, lore); }
  if (!room.savedEnemies) {
    for (const e of enemies) rollIntent(run, e);
    if (has(run, 'aliento_ehecatl')) { run.combat.enemiesSkipTurn = true; log(run, '🌬️ Ehécatl\'s breath blows: the enemies lose their first turn.'); }
    if (has(run, 'huehuetl')) {
      log(run, '🥁 The war drum booms: every enemy takes 3 damage.');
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
  log(run, `${e.emoji} ${e.name} is destroyed! (+${jade} jade)`);
  if (has(run, 'hueso_ancestro') && rand(run) < 0.3) {
    if (heal(run, 1)) log(run, '🦴 The ancestor\'s bone drinks its soul: you heal half a heart.');
  }
  if (has(run, 'mascara_xipe') && heal(run, 1)) log(run, '🎭 The Xipe Tótec mask feeds: you heal half a heart.');
  if (has(run, 'tzompantli') && run.stats.kills % 5 === 0) { run.player.damage += 1; log(run, `🗿 Another skull on the tzompantli (${run.stats.kills} kills): +1 permanent damage.`); }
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
    if (has(run, 'mezcal') && rand(run) < 0.15) { parts.push('you miss, too drunk (mezcal)'); fx(run, { t: 'miss', slot: target.slot }); continue; }
    let dmg = playerDamagePerHit(run, target);
    let crit = false;
    if (rand(run) < run.player.critChance) { dmg *= 2; crit = true; }
    const guarded = target.intent === 'guard';
    if (guarded) dmg = Math.max(1, Math.floor(dmg / 2));
    parts.push(`${dmg} to ${target.name}${crit ? ' (CRITICAL!)' : ''}${guarded ? ' (guarded, halved)' : ''}`);
    const t = target;
    fx(run, { t: 'hit', slot: t.slot, dmg, crit, guarded });
    damageEnemy(run, t, dmg);
    if (has(run, 'chile_habanero') && t.hp > 0) t.burn = 2;
    if (has(run, 'flecha_mixcoatl')) {
      const others = alive(run).filter((x) => x !== t);
      if (others.length) {
        const o = pick(run, others);
        const pd = Math.max(1, Math.floor(dmg / 2));
        parts.push(`${pd} piercing to ${o.name}`);
        fx(run, { t: 'hit', slot: o.slot, dmg: pd, pierce: true });
        damageEnemy(run, o, pd);
      }
    }
  }
  run.combat.firstAttackDone = true;
  const deferred = run._defer; delete run._defer;
  log(run, `You attack: ${parts.join(', ') || 'nobody to hit'}.`);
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
      log(run, '💚 The jade heart shatters... and you rise again with 2 hearts!');
    } else {
      die(run, from, kind);
    }
  }
}

function enemiesAct(run) {
  const defending = run.combat.defending;
  const skip = run.combat.enemiesSkipTurn;
  run.combat.enemiesSkipTurn = false;
  if (skip) { log(run, '🌬️ Ehécatl\'s wind holds them back: no enemy acts this turn.'); fx(run, { t: 'wind' }); }
  for (const e of skip ? [] : alive(run)) {
    if (run.status !== 'playing') break;
    if (has(run, 'mascara_calavera') && rand(run) < 0.2) { log(run, `💀 ${e.name} freezes in fear and loses its turn.`); fx(run, { t: 'freeze', slot: e.slot }); continue; }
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
        log(run, `${e.name} summons ${m.emoji} ${m.name}!`);
      }
      continue;
    }
    const heavy = e.intent === 'heavy_strike';
    let dmg = heavy && !has(run, 'velo_mictecacihuatl') ? e.heavy : e.strike;
    if (defending) dmg = has(run, 'chimalli') ? 0 : heavy ? Math.floor(dmg / 2) : 0;
    if (dmg > 0 && has(run, 'humo_copal_negro') && rand(run) < 0.3) { log(run, `🌫️ ${e.emoji} ${e.name} attacks, but the black copal smoke hides you: you dodge.`); fx(run, { t: 'enemy_attack', slot: e.slot, heavy, dmg: 0, dodged: true }); continue; }
    log(run, dmg === 0
      ? `${e.emoji} ${e.name} ${heavy ? 'throws a heavy strike' : 'attacks'}, but you block it completely.`
      : `${e.emoji} ${e.name} ${heavy ? 'lands a HEAVY STRIKE' : 'hits you'}${defending ? ' through your guard' : ''}: -${hearts(dmg)} hearts.`);
    fx(run, { t: 'enemy_attack', slot: e.slot, heavy, dmg, blocked: dmg === 0 });
    damagePlayer(run, dmg, `${e.name} (floor ${run.floor})`, e.boss ? 'boss' : heavy ? 'heavy' : 'strike');
    if (defending && has(run, 'espejo_humeante')) {
      log(run, `🪞 The smoking mirror reflects 4 damage to ${e.name}.`);
      fx(run, { t: 'hit', slot: e.slot, dmg: 4, src: 'mirror' });
      damageEnemy(run, e, 4);
    }
  }
  if (run.status !== 'playing') return;
  // quemaduras
  for (const e of alive(run)) {
    if (e.burn > 0) { e.burn--; log(run, `🌶️ ${e.name} burns: 2 damage.`); fx(run, { t: 'hit', slot: e.slot, dmg: 2, src: 'burn' }); damageEnemy(run, e, 2); }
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
    if (heal(run, 2)) log(run, 'The boss\'s death releases a burst of tonalli: you heal 1 heart.');
    const drop = room.bossItem ? `${BY_ID[room.bossItem].emoji} ${BY_ID[room.bossItem].name} on a pedestal` : 'only dust';
    log(run, `The boss falls! It leaves ${drop}, and a trapdoor opens to floor ${run.floor + 1}.`);
    const pactRoll = rand(run);
    if (has(run, 'corazon_ofrendado') || pactRoll < PACT_CHANCE) openAltar(run, room);
    return;
  }
  run.stats.roomsCleared++;
  log(run, 'Room cleared. The doors open.');
  if (has(run, 'atole') && heal(run, 1)) log(run, '☕ A sip of atole: you heal half a heart.');
  const luck = has(run, 'pluma_quetzal');
  if (rand(run) < (luck ? 0.7 : 0.45)) {
    const drop = weighted(run, { jade: 4, offering: 2, heart: 3 });
    if (drop === 'jade') { const j = randInt(run, 2, 5); run.player.jade += j; log(run, `Loot: ${j} jade.`); }
    if (drop === 'offering') { run.player.offerings++; log(run, 'Loot: an offering 🕯️.'); }
    if (drop === 'heart') { heal(run, 2); log(run, 'Loot: a red heart ❤️ (you heal 1 heart).'); }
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
  const list = offers.map((o) => `${o.slot}) ${BY_ID[o.item].emoji} ${BY_ID[o.item].name}${o.costMaxHp ? ` for ${hearts(o.costMaxHp)} max ❤` : ''}`).join(', ');
  const rule = kind === 'blood' ? 'Each pact is paid with max hearts, forever. You may seal several.' : 'This time the offering is free... but you may take only one.';
  log(run, `${where === bossRoom ? 'A black altar rises from the floor.' : '🌑 A new door opens to the BLACK ALTAR.'} Mictlantecuhtli offers pacts: ${list}. ${rule}`);
}

function die(run, cause, kind = 'strike') {
  run.status = 'dead';
  fx(run, { t: 'death' });
  run.endedAt = run.turn;
  run.result = { outcome: 'dead', cause: `killed by ${cause}`, deathKind: kind, floorReached: run.floor, score: score(run) };
  log(run, `☠️ You died on floor ${run.floor}, killed by ${cause}. Your tomb stays in Mictlán for the next soul.`);
}
function win(run) {
  run.status = 'won';
  fx(run, { t: 'win' });
  run.endedAt = run.turn;
  run.result = { outcome: 'won', cause: 'defeated Mictlantecuhtli', floorReached: run.floor, score: score(run) };
  log(run, '🌅 MICTLANTECUHTLI FALLS. Your soul is free. YOU WIN!');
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
  log(run, `${run.callsign} descends into Mictlán. Floor 1: ${FLOORS[0].name}, ${FLOORS[0].subtitle}. Find the boss and go deeper.`);
  return run;
}

// ─────────────────────────── acciones ───────────────────────────
const ACTIONS = ['move', 'travel', 'attack', 'defend', 'use_offering', 'flee', 'take_item', 'claim_remains', 'buy', 'accept_pact', 'descend'];

// travel: caminar varios cuartos en UN turno hacia un destino conocido. No usa azar al caminar;
// se detiene si entra a una pelea o a un cuarto nuevo. Cada agente elige su plan (explorar, tienda, jefe…).
const TRAVEL_TO = ['unexplored', 'boss', 'shop', 'treasure', 'tomb', 'altar', 'start'];
const shopUseful = (run, r) => r.shop && r.shop.some((x) => !x.sold && (x.kind !== 'item' || x.item));
const TRAVEL_GOAL = {
  unexplored: () => (r) => !r.visited,
  boss: () => (r) => r.type === 'boss' && r.known >= 2,
  shop: (run) => (r) => r.type === 'shop' && r.known >= 2 && (!r.visited || shopUseful(run, r)),
  treasure: () => (r) => r.type === 'treasure' && r.known >= 2 && (!r.visited || (r.items && r.items.length > 0)),
  tomb: () => (r) => r.type === 'grave' && r.known >= 2 && !(r.grave && r.grave.used),
  altar: () => (r) => r.type === 'altar' && r.altar && !r.altar.closed && r.altar.offers.some((o) => !o.taken),
  start: () => (r) => r.type === 'start',
};
function travelRoutes(run) {
  const out = {};
  for (const to of TRAVEL_TO) { const path = route(run, TRAVEL_GOAL[to](run)); if (path && path.length) out[to] = path; }
  return out;
}

// Entrar al cuarto vecino en dirección d. Devuelve true si hay que detenerse (pelea o cuarto nuevo).
// passing = va de paso en un travel: no describe cuartos ya conocidos.
function stepInto(run, d, passing) {
  const room = curRoom(run);
  const next = neighbors(run, room)[d];
  run.map.previous = room.id;
  run.map.current = next.id;
  const first = !next.visited;
  fx(run, { t: 'move', dir: d, from: room.id, to: next.id });
  next.visited = true; next.known = 2;
  revealAdjacent(run);
  const fight = (next.type === 'combat' || next.type === 'boss') && !next.cleared;
  if (!passing || first || fight) log(run, `You go ${d} into ${describeRoomShort(next)}${first ? '' : ' (visited)'}.`);
  if (fight) { startCombat(run, next); return true; }
  if (!passing || first) describeOnEnter(run, next);
  return first;
}

// Devuelve { error } si la acción no es válida (sin consumir azar ni turno).
function applyAction(run, action, args = {}) {
  if (run.status !== 'playing') return { error: `the run is over (${run.status}). Final score: ${run.result.score}.` };
  if (!ACTIONS.includes(action)) return { error: `unknown action "${action}". Valid: ${ACTIONS.join(', ')}` };
  const room = curRoom(run);
  const inCombat = !!run.combat;
  const fail = (m) => ({ error: m });

  // validaciones primero (sin tocar el rng)
  switch (action) {
    case 'move': {
      if (inCombat) return fail('the doors are shut during a fight: attack, defend, use_offering or flee.');
      const d = String(args.direction || '').toLowerCase();
      if (!DIRS[d]) return fail('direction must be north, south, east or west.');
      if (!neighbors(run, room)[d]) return fail(`there is no door to the ${d}. Doors here: ${Object.keys(neighbors(run, room)).join(', ')}.`);
      break;
    }
    case 'travel': {
      if (inCombat) return fail('the doors are shut during a fight: attack, defend, use_offering or flee.');
      const to = String(args.to || '').toLowerCase();
      if (!TRAVEL_TO.includes(to)) return fail(`to must be one of: ${TRAVEL_TO.join(', ')}.`);
      if (!travelRoutes(run)[to]) return fail(`there is no known ${to} to travel to right now. You can travel to: ${Object.keys(travelRoutes(run)).join(', ') || 'nowhere (use move)'}.`);
      break;
    }
    case 'attack': {
      if (!inCombat) return fail('there is nothing to attack in this room.');
      const t = String(args.target || '');
      if (!alive(run).some((e) => e.slot === t)) return fail(`no living enemy in slot "${t}". Living slots: ${alive(run).map((e) => e.slot).join(', ')}.`);
      break;
    }
    case 'defend': if (!inCombat) return fail('you can only defend during a fight.'); break;
    case 'flee': {
      if (!inCombat) return fail('there is nothing to flee from.');
      if (room.type === 'boss') return fail('you cannot flee from a boss.');
      if (!run.map.previous) return fail('there is nowhere to flee.');
      break;
    }
    case 'use_offering': {
      if (run.player.offerings < 1) return fail('you have no offerings left.');
      if (run.player.hp >= run.player.maxHp) return fail('you are already at full health.');
      break;
    }
    case 'take_item': {
      if (inCombat) return fail('finish the fight first.');
      if (!takeable(run, room)) return fail(room.grave && !room.grave.used ? 'this is a tomb: use claim_remains with choice "relic" or "tonalli".' : 'there is nothing to take in this room.');
      if (room.type === 'treasure' && !room.bossItem) {
        const c = String(args.choice || '');
        if (!room.items[Number(c) - 1] || !/^[12]$/.test(c)) return fail(`there are two treasures and you may take only one: choice must be ${room.items.map((_, i) => `"${i + 1}"`).join(' or ')}.`);
      }
      break;
    }
    case 'claim_remains': {
      if (inCombat) return fail('finish the fight first.');
      if (!(room.grave && !room.grave.used)) return fail('there are no remains to claim here.');
      const c = String(args.choice || '').toLowerCase();
      if (c !== 'relic' && c !== 'tonalli') return fail('choice must be "relic" (take their item) or "tonalli" (absorb their soul).');
      if (c === 'tonalli' && run.player.hp <= TONALLI_COST) return fail(`absorbing their tonalli costs ${hearts(TONALLI_COST)} heart and you only have ${hearts(run.player.hp)}. It would kill you.`);
      break;
    }
    case 'buy': {
      if (room.type !== 'shop') return fail('you are not in a shop.');
      const s = room.shop.find((x) => x.slot === String(args.slot || ''));
      if (!s) return fail('slot must be 1, 2 or 3.');
      if (s.sold) return fail(`slot ${s.slot} is already sold.`);
      if (s.kind === 'item' && !s.item) return fail('that slot is empty.');
      if (run.player.jade < s.price) return fail(`not enough jade: it costs ${s.price} and you have ${run.player.jade}.`);
      if (s.kind === 'heal' && run.player.hp >= run.player.maxHp) return fail('you are already at full health; the tamal would be wasted.');
      break;
    }
    case 'accept_pact': {
      if (inCombat) return fail('finish the fight first.');
      const al = room.altar;
      if (!al || al.closed || !al.offers.some((o) => !o.taken)) return fail('there is no pact here.');
      const o = al.offers.find((x) => x.slot === String(args.slot || ''));
      const open = al.offers.filter((x) => !x.taken).map((x) => x.slot).join(', ');
      if (!o) return fail(`slot must be one of the altar pacts: ${open}.`);
      if (o.taken) return fail(`pact ${o.slot} is already sealed. Remaining: ${open}.`);
      if (run.player.maxHp <= o.costMaxHp) return fail(`that pact costs ${hearts(o.costMaxHp)} max hearts and you only have ${hearts(run.player.maxHp)}. It would kill you.`);
      break;
    }
    case 'descend': {
      if (inCombat) return fail('finish the fight first.');
      if (!room.trapdoor) return fail('there is no trapdoor here. Defeat this floor\'s boss first.');
      break;
    }
  }

  // la acción es válida: cuenta como turno
  run.turn++;
  run.actions.push(args && Object.keys(args).length ? [action, args] : [action]);
  run._fx = [];

  switch (action) {
    case 'move': stepInto(run, String(args.direction).toLowerCase(), false); break;
    case 'travel': {
      const to = String(args.to).toLowerCase();
      const path = travelRoutes(run)[to];
      log(run, `You travel toward the ${to} (${path.length} room${path.length > 1 ? 's' : ''} away).`);
      for (let i = 0; i < path.length; i++) {
        const stop = stepInto(run, path[i], i < path.length - 1);
        if (stop) break; // una pelea o un cuarto nuevo interrumpen el viaje
      }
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
      log(run, 'You raise your guard.');
      if (has(run, 'lagrima_tlaloc') && heal(run, 1)) log(run, '🌧️ Tláloc\'s tear falls on you: you heal half a heart.');
      enemiesAct(run);
      if (run.combat && allDead(run)) winCombat(run);
      break;
    }
    case 'use_offering': {
      run.player.offerings--;
      fx(run, { t: 'offering' });
      const amt = 2 + (has(run, 'ofrenda_familiar') ? 2 : 0);
      const h = heal(run, amt);
      log(run, `🕯️ You burn an offering: you heal ${hearts(h)} hearts.`);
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
      log(run, `You flee back to ${describeRoomShort(back)}${cost ? ', and get hit on the way out (-0.5 hearts)' : ' (the rattle guides you, no damage)'}. The enemies stay there.`);
      damagePlayer(run, cost, `enemies while fleeing (floor ${run.floor})`, 'flee');
      break;
    }
    case 'take_item': doTake(run, room, String(args.choice || '')); break;
    case 'claim_remains': claimRemains(run, room, String(args.choice).toLowerCase()); break;
    case 'buy': {
      const s = room.shop.find((x) => x.slot === String(args.slot));
      run.player.jade -= s.price;
      s.sold = true;
      fx(run, { t: 'buy', slot: s.slot });
      if (s.kind === 'offering') { run.player.offerings++; log(run, `You buy an offering for ${s.price} jade.`); }
      if (s.kind === 'heal') { heal(run, 2); log(run, `You eat a tamal for ${s.price} jade: you heal 1 heart.`); }
      if (s.kind === 'item') { log(run, `You buy ${BY_ID[s.item].name} for ${s.price} jade.`); giveItem(run, s.item); }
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
        log(run, `🩸 You seal the pact with Mictlantecuhtli. You lose ${hearts(o.costMaxHp)} max hearts forever.`);
      } else {
        al.closed = true;
        const gone = al.offers.filter((x) => !x.taken);
        log(run, `🕯️ You accept Mictlantecuhtli's offering.${gone.length ? ` ${gone.map((x) => `${BY_ID[x.item].emoji} ${BY_ID[x.item].name}`).join(', ')} sinks into the dark.` : ''}`);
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
      log(run, `You drop through the trapdoor. Floor ${run.floor}: ${f.name}, ${f.subtitle}.${run.floor === FLOORS_TOTAL ? ' Mictlantecuhtli waits at the bottom.' : ''}`);
      if (has(run, 'cempasuchil') && heal(run, 4)) log(run, '🌼 The cempasúchil path heals you 2 hearts.');
      if (has(run, 'piel_ocelote')) { run.player.shield += 4; log(run, '🐾 The ocelot pelt wraps around you: +2 shield hearts.'); }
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
    if (left.length) log(run, `You take a treasure. ${left.map((x) => `${BY_ID[x].emoji} ${BY_ID[x].name}`).join(', ')} turns to dust.`);
    giveItem(run, id);
  }
}
function claimRemains(run, room, choice) {
  const g = room.grave.fallen;
  room.grave.used = true;
  fx(run, { t: 'claim', choice });
  if (choice === 'relic') {
    if (!run.items.includes(g.item)) {
      log(run, `🪦 You kneel before the remains of ${g.callsign}, who died on turn ${g.turn}, and take what they left. Their tonalli fades.`);
      giveItem(run, g.item);
    } else {
      run.player.jade += 10;
      log(run, `🪦 ${g.callsign} left ${BY_ID[g.item].name}, which you already carry. You take their 10 jade instead. Their tonalli fades.`);
    }
    return;
  }
  const t = tonalliOf(g);
  run.player.hp -= TONALLI_COST;
  t.apply(run);
  log(run, `🔥 You absorb the tonalli of ${g.callsign}, who ${t.lesson}. It burns (-${hearts(TONALLI_COST)} heart), but you learn from their death: ${t.label}. Their ${BY_ID[g.item].name} turns to ash.`);
}

// ─────────────────────────── descripciones ───────────────────────────
const TYPE_LABEL = { start: 'the starting room', combat: 'a combat room', treasure: 'the TREASURE room', shop: 'the SHOP', grave: 'a TOMB', altar: 'the BLACK ALTAR', boss: 'the BOSS room' };
function describeRoomShort(r) { return TYPE_LABEL[r.type] || 'a room'; }
function describeOnEnter(run, room) {
  if (room.type === 'treasure' && room.items.length) log(run, `Two pedestals: ${room.items.map((x, i) => `${i + 1}) ${BY_ID[x].emoji} ${BY_ID[x].name}`).join(' or ')}. You may take only one. (take_item choice)`);
  if (room.type === 'shop') log(run, 'A skeleton merchant grins. "Jade only, friend." (buy)');
  if (room.grave && !room.grave.used) {
    const g = room.grave.fallen;
    log(run, `🪦 The remains of ${g.callsign}, an agent who died on this floor. Their ${BY_ID[g.item].emoji} ${BY_ID[g.item].name} still glows... and so does their tonalli (${tonalliOf(g).label}). You may take only one. (claim_remains)`);
  }
  if (room.type === 'altar' && !room.altar.closed && room.altar.offers.some((o) => !o.taken)) {
    const al = room.altar;
    const list = al.offers.filter((o) => !o.taken).map((o) => `${o.slot}) ${BY_ID[o.item].emoji} ${BY_ID[o.item].name}${o.costMaxHp ? ` for ${hearts(o.costMaxHp)} max ❤` : ''}`).join(', ');
    log(run, `🌑 Black candles and copal smoke. ${al.kind === 'blood' ? 'Blood pacts' : 'A free offering (only one)'}: ${list}. (accept_pact slot)`);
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

// Destinos de travel con pasos y qué hay ahí (solo lo que el agente ya conoce). No usa azar.
function travelInfo(run) {
  if (run.combat || run.status !== 'playing') return [];
  const rooms = Object.values(run.map.rooms);
  const find = (to) => { const path = travelRoutes(run)[to]; if (!path) return null; let r = curRoom(run); for (const d of path) r = neighbors(run, r)[d]; return { path, r }; };
  const out = [];
  for (const to of TRAVEL_TO) {
    const f = find(to);
    if (!f) continue;
    const { r } = f;
    let what = '';
    if (to === 'unexplored') what = `${rooms.filter((x) => !x.visited).length} rooms left unexplored on this floor`;
    if (to === 'boss') what = r.cleared ? `boss defeated${r.trapdoor ? `: trapdoor to floor ${run.floor + 1}` : ''}${r.bossItem ? `, pedestal with ${BY_ID[r.bossItem].name}` : ''}` : `${FLOORS[run.floor - 1].boss.name} (boss)`;
    if (to === 'shop') what = !r.visited ? 'shop, not visited yet' : `shop: ${r.shop.filter((x) => !x.sold && (x.kind !== 'item' || x.item)).map((x) => `${x.kind === 'item' ? BY_ID[x.item].name : x.kind === 'heal' ? 'tamal' : 'offering'} ${x.price} jade`).join(', ')} (you have ${run.player.jade})`;
    if (to === 'treasure') what = !r.visited ? 'treasure room, not visited yet' : `treasure: ${r.items.map((x) => BY_ID[x].name).join(' or ')}`;
    if (to === 'tomb') what = `tomb of ${r.grave.fallen.callsign}`;
    if (to === 'altar') what = `Black Altar: ${r.altar.offers.filter((o) => !o.taken).map((o) => BY_ID[o.item].name).join(', ')}`;
    if (to === 'start') what = 'the entrance of this floor';
    out.push({ to, steps: f.path.length, what });
  }
  return out;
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
    if (room.type !== 'boss' && run.map.previous) a.push({ action: 'flee', note: has(run, 'sonaja') ? 'free' : 'costs 0.5 hearts' });
    return a;
  }
  a.push({ action: 'move', direction: Object.keys(neighbors(run, room)) });
  const trips = Object.keys(travelRoutes(run));
  if (trips.length) a.push({ action: 'travel', to: trips });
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
const EXIT_LABEL = { start: 'the entrance', combat: 'combat', treasure: 'TREASURE', shop: 'SHOP', grave: 'TOMB', altar: 'BLACK ALTAR', boss: 'BOSS' };
function situation(run, room, exits, f) {
  if (run.status !== 'playing') return `The run is over (${run.status}) on floor ${run.floor} of ${FLOORS_TOTAL}.`;
  const where = room.type === 'start' ? `the ENTRANCE of floor ${run.floor}` : TYPE_LABEL[room.type] || room.type;
  const parts = [`Floor ${run.floor} of ${FLOORS_TOTAL} (${f.name}). You are INSIDE ${where} (${room.id}).`];
  if (run.floor > 1 && run.turn === run.floorStartTurn) parts.push(`You just came down: everything before happened on floor ${run.floor - 1} and is behind you.`);
  if (run.combat) {
    parts.push(`You are fighting ${alive(run).map((e) => `${e.name} (slot ${e.slot})`).join(', ')}. The doors stay shut until you win${room.type === 'boss' ? '' : ' or flee'}.`);
  } else {
    const here = [];
    if (room.type === 'treasure') here.push(room.items.length ? `treasure pedestals: ${room.items.map((x, i) => `${i + 1} = ${BY_ID[x].name}`).join(', ')} (take_item)` : 'the treasure is already empty');
    if (room.bossItem) here.push(`the boss pedestal with ${BY_ID[room.bossItem].name} (take_item 1)`);
    if (room.trapdoor) here.push(`the trapdoor to floor ${run.floor + 1} (descend)`);
    if (room.type === 'shop') here.push('the shop (buy)');
    if (room.grave && !room.grave.used) here.push(`the tomb of ${room.grave.fallen.callsign} (claim_remains)`);
    if (room.altar && !room.altar.closed && room.altar.offers.some((o) => !o.taken)) here.push('the Black Altar pacts (accept_pact)');
    parts.push(here.length ? `Here: ${here.join('; ')}.` : 'Nothing to take here.');
  }
  const doors = Object.entries(exits).filter(([, x]) => x).map(([d, x]) => {
    if (x.type === 'unexplored') return `${d} → unexplored`;
    return `${d} → ${EXIT_LABEL[x.type] || x.type}${x.visited ? (x.cleared ? ', visited' : ', enemies inside') : ', not visited'}`;
  });
  parts.push(`Doors to NEIGHBOR rooms (you are not in them): ${doors.join('; ')}.`);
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
  const owned = (x) => (run.descent && run.items.includes(x) ? { alreadyOwned: 'you already have it: you get 10 jade' } : {});
  if (room.type === 'treasure') contents.treasure = room.items.length ? room.items.map((x, i) => ({ choice: String(i + 1), item: publicItem(x), ...owned(x) })) : null;
  if (room.bossItem) contents.pedestal = publicItem(room.bossItem);
  if (room.altar && !room.altar.closed && room.altar.offers.some((o) => !o.taken)) {
    const al = room.altar;
    contents.altar = {
      kind: al.kind,
      rule: al.kind === 'blood' ? 'blood pact: each item costs max hearts forever; you may seal several' : 'free offering: costs nothing, but you may take only ONE',
      pacts: al.offers.filter((o) => !o.taken).map((o) => ({ slot: o.slot, item: publicItem(o.item), costMaxHearts: o.costMaxHp / 2, canAfford: run.player.maxHp > o.costMaxHp })),
    };
  }
  if (room.trapdoor) contents.trapdoor = `goes down to floor ${run.floor + 1}`;
  if (room.type === 'shop') contents.shop = room.shop.map((s) => ({ slot: s.slot, sold: s.sold, price: s.price, what: s.kind === 'item' ? publicItem(s.item) : s.label, canAfford: run.player.jade >= s.price, ...(s.kind === 'item' && !s.sold ? owned(s.item) : {}) }));
  if (room.grave && !room.grave.used) {
    const g = room.grave.fallen;
    const t = tonalliOf(g);
    contents.tomb = {
      fallenAgent: g.callsign, diedOnTurn: g.turn, howTheyDied: t.lesson, onchainRecord: g.tx || null,
      chooseOne: {
        relic: { item: publicItem(g.item), alreadyOwned: run.items.includes(g.item) ? 'you already have it: you get 10 jade' : undefined },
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
      travel: travelInfo(run),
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
    if (r.error) return { ok: false, error: `the replay rejected action ${a}: ${r.error}` };
  }
  return { ok: true, status: run.status, score: run.status === 'playing' ? score(run) : run.result.score, turn: run.turn };
}

module.exports = { createRun, applyAction, toState, replay, sha256, ACTIONS, curRoom, FLOORS_TOTAL };
