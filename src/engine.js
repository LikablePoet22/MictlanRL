// Motor de Mictlán. Es DETERMINISTA: dada la misma semilla, el mismo cementerio
// y la misma lista de acciones, siempre sale exactamente la misma partida.
// Eso es lo que permite verificar en Solana que el azar no fue manipulado.
//
// hp está en MEDIOS corazones (2 = 1 corazón).

const crypto = require('crypto');
const { ITEMS, BY_ID, bindHelpers, publicItem } = require('./items');
const { FLOORS, ALL_ENEMIES } = require('./enemies');

const DIRS = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
const FLOORS_TOTAL = FLOORS.length;
const ROOMS_PER_FLOOR = [8, 9, 10];
const START_HP = 8; // 4 corazones
const MAX_ENEMIES = 3;
const PACT_CHANCE = 0.5;

// ─────────────────────────── azar verificable ───────────────────────────
function sha256(s) { return crypto.createHash('sha256').update(s).digest('hex'); }
function rand(run) {
  const h = crypto.createHmac('sha256', run.seed).update(`${run.id}:${run.rng++}`).digest();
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
function log(run, msg) {
  if (run._defer) { run._defer.push(msg); return; }
  run.events.push(`[t${run.turn}] ${msg}`);
  if (run.events.length > 40) run.events.shift();
}
function heal(run, halves) {
  const before = run.player.hp;
  run.player.hp = Math.min(run.player.maxHp, run.player.hp + halves);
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

function revealFloor(run, what) {
  for (const r of Object.values(run.map.rooms)) {
    if (what === 'all') r.known = 2;
    if (what === 'boss' && r.type === 'boss') r.known = 2;
  }
}
function revealAdjacent(run) {
  const room = curRoom(run);
  for (const n of Object.values(neighbors(run, room))) {
    const typeVisible = has(run, 'ojo_tecolote') || n.type === 'boss';
    n.known = Math.max(n.known, typeVisible ? 2 : 1);
  }
}
bindHelpers({
  heal: (run, h) => heal(run, h),
  revealFloor: (run, w) => revealFloor(run, w),
  revealAdjacent: (run) => revealAdjacent(run),
});

// ─────────────────────────── objetos ───────────────────────────
function drawItem(run, pool) {
  let options = ITEMS.filter((i) => i.pools.includes(pool) && !run.seenItems.includes(i.id));
  if (!options.length) options = ITEMS.filter((i) => !run.items.includes(i.id) && !run.seenItems.includes(i.id));
  if (!options.length) return null;
  const item = pick(run, options);
  run.seenItems.push(item.id);
  return item.id;
}
function giveItem(run, id) {
  run.items.push(id);
  BY_ID[id].apply(run);
  log(run, `Picked up ${BY_ID[id].emoji} ${BY_ID[id].name}: ${BY_ID[id].description}`);
}

// ─────────────────────────── mapa estilo Isaac ───────────────────────────
function generateFloor(run, floorNumber) {
  const target = ROOMS_PER_FLOOR[floorNumber - 1];
  let cells, deadEnds;
  for (let attempt = 0; attempt < 200; attempt++) {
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
    if (deadEnds.length >= 3) break;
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
  const used = new Set([key(4, 4), key(...bossCell), key(...treasureCell), key(...shopCell)]);
  const free = cells.filter((c) => !used.has(key(...c)));
  const eventCell = free.splice(Math.floor(rand(run) * free.length), 1)[0];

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
    else if (eventCell && k === key(...eventCell)) type = 'event';
    const room = { id, x, y, type, known: 0, visited: false, cleared: type !== 'combat' && type !== 'boss' };
    if (type === 'combat') {
      const n = randInt(run, floor.roomEnemies[0], floor.roomEnemies[1]);
      room.enemyIds = Array.from({ length: n }, () => pick(run, floor.enemies).id);
    }
    if (type === 'boss') room.enemyIds = [floor.boss.id];
    if (type === 'treasure') room.item = drawItem(run, 'treasure');
    if (type === 'shop') {
      room.shop = [
        { slot: '1', kind: 'offering', label: 'Offering (heals 1 heart when used)', price: 5, sold: false },
        { slot: '2', kind: 'heal', label: 'Tamal (heals 1 heart now)', price: 4, sold: false },
        { slot: '3', kind: 'item', item: drawItem(run, 'shop'), price: 15, sold: false },
      ];
    }
    if (type === 'event') room.event = makeEvent(run, floorNumber);
    rooms[id] = room; grid[k] = id;
  });

  run.map = { floor: floorNumber, rooms, grid, current: `F${floorNumber}-R1`, previous: null };
  const start = rooms[`F${floorNumber}-R1`];
  start.visited = true; start.known = 2;
  if (has(run, 'xoloitzcuintle')) revealFloor(run, 'all');
  if (has(run, 'collar_xolo')) revealFloor(run, 'boss');
  revealAdjacent(run);
}

function makeEvent(run, floorNumber) {
  // El inframundo recuerda: si un agente murió en este piso, su ofrenda puede aparecer aquí.
  const fallen = (run.graveyard || []).filter((g) => g.floor === floorNumber && g.item && BY_ID[g.item]);
  if (fallen.length && rand(run) < 0.7) {
    const g = pick(run, fallen);
    return { kind: 'fallen', fallen: g, used: false };
  }
  return rand(run) < 0.5 ? { kind: 'ofrenda', used: false } : { kind: 'chest', used: false };
}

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
  const names = enemies.map((e) => `${e.emoji} ${e.name}`).join(', ');
  log(run, room.type === 'boss' ? `BOSS FIGHT! ${names} blocks the way. The doors slam shut.` : `Ambush! ${names}. The doors slam shut.`);
  if (room.type === 'boss') { const lore = ALL_ENEMIES[enemies[0].id].lore; if (lore) log(run, lore); }
  if (!room.savedEnemies) {
    for (const e of enemies) rollIntent(run, e);
    if (has(run, 'huehuetl')) {
      log(run, '🥁 The war drum thunders: every enemy takes 3 damage.');
      for (const e of enemies) damageEnemy(run, e, 3, 'drum');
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
  let jade = 1 + (has(run, 'bolsa_cacao') ? 1 : 0);
  if (e.boss) jade += 10;
  run.player.jade += jade;
  log(run, `${e.emoji} ${e.name} is destroyed! (+${jade} jade)`);
  if (has(run, 'hueso_ancestro') && rand(run) < 0.3) {
    if (heal(run, 1)) log(run, '🦴 The ancestor bone drinks its soul: healed half a heart.');
  }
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
    if (has(run, 'mezcal') && rand(run) < 0.15) { parts.push('a drunken miss (mezcal)'); continue; }
    let dmg = playerDamagePerHit(run, target);
    let crit = false;
    if (rand(run) < run.player.critChance) { dmg *= 2; crit = true; }
    const guarded = target.intent === 'guard';
    if (guarded) dmg = Math.max(1, Math.floor(dmg / 2));
    parts.push(`${dmg} to ${target.name}${crit ? ' (CRITICAL!)' : ''}${guarded ? ' (guarded, halved)' : ''}`);
    const t = target;
    damageEnemy(run, t, dmg);
    if (has(run, 'chile_habanero') && t.hp > 0) t.burn = 2;
    if (has(run, 'flecha_mixcoatl')) {
      const others = alive(run).filter((x) => x !== t);
      if (others.length) {
        const o = pick(run, others);
        const pd = Math.max(1, Math.floor(dmg / 2));
        parts.push(`${pd} pierce to ${o.name}`);
        damageEnemy(run, o, pd);
      }
    }
  }
  run.combat.firstAttackDone = true;
  const deferred = run._defer; delete run._defer;
  log(run, `You attack: ${parts.join(', ') || 'nothing to hit'}.`);
  for (const m of deferred) log(run, m);
}

function damagePlayer(run, halves, from) {
  if (halves <= 0) return;
  let left = halves;
  if (run.player.shield > 0) {
    const s = Math.min(run.player.shield, left);
    run.player.shield -= s; left -= s;
  }
  run.player.hp = Math.max(0, run.player.hp - left);
  run.stats.damageTaken += halves;
  if (run.player.hp === 0) {
    if (has(run, 'corazon_de_jade') && !run.reviveUsed) {
      run.reviveUsed = true;
      run.player.hp = 4;
      log(run, '💚 The jade heart shatters... and you rise again with 2 hearts!');
    } else {
      die(run, from);
    }
  }
}

function enemiesAct(run) {
  const defending = run.combat.defending;
  for (const e of alive(run)) {
    if (run.status !== 'playing') break;
    if (has(run, 'mascara_calavera') && rand(run) < 0.2) { log(run, `💀 ${e.name} freezes in fear and loses its turn.`); continue; }
    if (e.intent === 'guard') continue;
    if (e.intent === 'summon') {
      const slot = nextSlot(run);
      const t = ALL_ENEMIES[e.id];
      if (slot && t.summon) {
        const m = spawnEnemy(run, t.summon, slot);
        run.combat.enemies = run.combat.enemies.filter((x) => !(x.slot === slot && x.hp <= 0));
        run.combat.enemies.push(m);
        rollIntent(run, m);
        log(run, `${e.name} summons ${m.emoji} ${m.name}!`);
      }
      continue;
    }
    const heavy = e.intent === 'heavy_strike';
    let dmg = heavy ? e.heavy : e.strike;
    if (defending) dmg = has(run, 'chimalli') ? 0 : heavy ? Math.floor(dmg / 2) : 0;
    log(run, dmg === 0
      ? `${e.emoji} ${e.name} ${heavy ? 'swings a heavy strike' : 'strikes'} but you block it completely.`
      : `${e.emoji} ${e.name} ${heavy ? 'lands a HEAVY STRIKE' : 'strikes'}${defending ? ' through your guard' : ''}: -${hearts(dmg)} hearts.`);
    damagePlayer(run, dmg, `${e.name} (floor ${run.floor})`);
    if (defending && has(run, 'espejo_humeante')) {
      log(run, `🪞 The smoking mirror reflects 4 damage to ${e.name}.`);
      damageEnemy(run, e, 4);
    }
  }
  if (run.status !== 'playing') return;
  // quemaduras
  for (const e of alive(run)) {
    if (e.burn > 0) { e.burn--; log(run, `🌶️ ${e.name} burns for 2.`); damageEnemy(run, e, 2); }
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
  if (room.type === 'boss') {
    run.stats.bossesKilled++;
    const floor = FLOORS[run.floor - 1];
    if (floor.boss.final) { win(run); return; }
    room.bossItem = drawItem(run, 'boss');
    room.trapdoor = true;
    if (heal(run, 2)) log(run, 'The boss\'s death releases a burst of tonalli: healed 1 heart.');
    const drop = room.bossItem ? `${BY_ID[room.bossItem].emoji} ${BY_ID[room.bossItem].name} on a pedestal` : 'nothing but dust';
    log(run, `The boss falls! It leaves ${drop}, and a trapdoor opens down to floor ${run.floor + 1}.`);
    if (rand(run) < PACT_CHANCE) {
      const pactItem = drawItem(run, 'pact');
      if (pactItem) {
        const cost = pactItem === 'corona_mictlantecuhtli' ? 4 : 2;
        room.pact = { item: pactItem, costMaxHp: cost, taken: false };
        log(run, `A black altar rises from the floor... Mictlantecuhtli offers a PACT: ${BY_ID[pactItem].emoji} ${BY_ID[pactItem].name} for ${hearts(cost)} of your max hearts.`);
      }
    }
    return;
  }
  run.stats.roomsCleared++;
  log(run, 'Room cleared. The doors open.');
  if (has(run, 'atole') && heal(run, 1)) log(run, '☕ A sip of atole: healed half a heart.');
  const luck = has(run, 'pluma_quetzal');
  if (rand(run) < (luck ? 0.7 : 0.45)) {
    const drop = weighted(run, { jade: 4, offering: 2, heart: 3 });
    if (drop === 'jade') { const j = randInt(run, 2, 5); run.player.jade += j; log(run, `Loot: ${j} jade.`); }
    if (drop === 'offering') { run.player.offerings++; log(run, 'Loot: an offering 🕯️.'); }
    if (drop === 'heart') { heal(run, 2); log(run, 'Loot: a red heart ❤️ (healed 1 heart).'); }
  }
}

function die(run, cause) {
  run.status = 'dead';
  run.endedAt = run.turn;
  run.result = { outcome: 'dead', cause: `killed by ${cause}`, floorReached: run.floor, score: score(run) };
  log(run, `☠️ You died on floor ${run.floor}, killed by ${cause}. Your offering stays in Mictlán for the next soul.`);
}
function win(run) {
  run.status = 'won';
  run.endedAt = run.turn;
  run.result = { outcome: 'won', cause: 'defeated Mictlantecuhtli', floorReached: run.floor, score: score(run) };
  log(run, '🌅 MICTLANTECUHTLI FALLS. Your soul is free. You WIN!');
}
function score(run) {
  return run.stats.kills * 10 + run.stats.bossesKilled * 150 + run.player.jade + (run.status === 'won' ? 1000 : 0) + (run.floor - 1) * 50;
}

// ─────────────────────────── crear partida ───────────────────────────
function createRun({ id, callsign, seed, graveyard }) {
  const run = {
    id, callsign: (callsign || 'byte').slice(0, 40), seed, seedHash: sha256(seed), rng: 0,
    status: 'playing', turn: 0, floor: 1,
    player: { hp: START_HP, maxHp: START_HP, shield: 0, damage: 4, hits: 1, critChance: 0.05, offerings: 2, jade: 0 },
    items: [], seenItems: [], reviveUsed: false,
    map: null, combat: null,
    stats: { kills: 0, roomsCleared: 0, bossesKilled: 0, damageDealt: 0, damageTaken: 0 },
    events: [], actions: [],
    graveyard: (graveyard || []).slice(-60),
    result: null,
  };
  generateFloor(run, 1);
  log(run, `${run.callsign} descends into Mictlán. Floor 1: ${FLOORS[0].name}, ${FLOORS[0].subtitle}. Find the boss and go deeper.`);
  return run;
}

// ─────────────────────────── acciones ───────────────────────────
const ACTIONS = ['move', 'attack', 'defend', 'use_offering', 'flee', 'take_item', 'open_chest', 'buy', 'accept_pact', 'descend'];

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
      if (inCombat) return fail('the doors are closed during a fight: attack, defend, use_offering or flee.');
      const d = String(args.direction || '').toLowerCase();
      if (!DIRS[d]) return fail('direction must be north, south, east or west.');
      if (!neighbors(run, room)[d]) return fail(`there is no door to the ${d}. Doors here: ${Object.keys(neighbors(run, room)).join(', ')}.`);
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
      if (!run.map.previous) return fail('there is nowhere to flee to.');
      break;
    }
    case 'use_offering': {
      if (run.player.offerings < 1) return fail('you have no offerings left.');
      if (run.player.hp >= run.player.maxHp) return fail('you are already at full health.');
      break;
    }
    case 'take_item': {
      if (inCombat) return fail('finish the fight first.');
      if (!takeable(run, room)) return fail('there is nothing to take in this room.');
      break;
    }
    case 'open_chest': {
      if (inCombat) return fail('finish the fight first.');
      if (!(room.event && room.event.kind === 'chest' && !room.event.used)) return fail('there is no closed chest here.');
      break;
    }
    case 'buy': {
      if (room.type !== 'shop') return fail('you are not in a shop.');
      const s = room.shop.find((x) => x.slot === String(args.slot || ''));
      if (!s) return fail('slot must be 1, 2 or 3.');
      if (s.sold) return fail(`slot ${s.slot} is already sold.`);
      if (s.kind === 'item' && !s.item) return fail('that slot is empty.');
      if (run.player.jade < s.price) return fail(`not enough jade: it costs ${s.price}, you have ${run.player.jade}.`);
      if (s.kind === 'heal' && run.player.hp >= run.player.maxHp) return fail('you are already at full health; the tamal would be wasted.');
      break;
    }
    case 'accept_pact': {
      if (!(room.pact && !room.pact.taken)) return fail('there is no pact offered here.');
      if (run.player.maxHp <= room.pact.costMaxHp) return fail(`the pact costs ${hearts(room.pact.costMaxHp)} max hearts and you only have ${hearts(run.player.maxHp)}. It would kill you.`);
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

  switch (action) {
    case 'move': {
      const d = String(args.direction).toLowerCase();
      const next = neighbors(run, room)[d];
      run.map.previous = room.id;
      run.map.current = next.id;
      const first = !next.visited;
      next.visited = true; next.known = 2;
      revealAdjacent(run);
      log(run, `You go ${d} into ${describeRoomShort(next)}${first ? '' : ' (visited before)'}.`);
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
      log(run, 'You raise your guard.');
      enemiesAct(run);
      if (run.combat && allDead(run)) winCombat(run);
      break;
    }
    case 'use_offering': {
      run.player.offerings--;
      const amt = 2 + (has(run, 'ofrenda_familiar') ? 2 : 0);
      const h = heal(run, amt);
      log(run, `🕯️ You burn an offering: healed ${hearts(h)} hearts.`);
      if (inCombat) { enemiesAct(run); if (run.combat && allDead(run)) winCombat(run); }
      break;
    }
    case 'flee': {
      const cost = has(run, 'sonaja') ? 0 : 1;
      room.savedEnemies = run.combat.enemies.filter((e) => e.hp > 0).map((e) => ({ ...e }));
      run.combat = null;
      const back = run.map.rooms[run.map.previous];
      run.map.previous = room.id;
      run.map.current = back.id;
      log(run, `You flee back to ${describeRoomShort(back)}${cost ? ', taking a hit on the way out (-0.5 hearts)' : ' (the rattle guides you, no damage)'}. The enemies stay there.`);
      damagePlayer(run, cost, `enemies while fleeing (floor ${run.floor})`);
      break;
    }
    case 'take_item': doTake(run, room); break;
    case 'open_chest': openChest(run, room); break;
    case 'buy': {
      const s = room.shop.find((x) => x.slot === String(args.slot));
      run.player.jade -= s.price;
      s.sold = true;
      if (s.kind === 'offering') { run.player.offerings++; log(run, `Bought an offering for ${s.price} jade.`); }
      if (s.kind === 'heal') { heal(run, 2); log(run, `Ate a tamal for ${s.price} jade: healed 1 heart.`); }
      if (s.kind === 'item') { log(run, `Bought ${BY_ID[s.item].name} for ${s.price} jade.`); giveItem(run, s.item); }
      break;
    }
    case 'accept_pact': {
      const p = room.pact;
      p.taken = true;
      run.player.maxHp -= p.costMaxHp;
      run.player.hp = Math.min(run.player.hp, run.player.maxHp);
      log(run, `🩸 You seal the pact with Mictlantecuhtli. You lose ${hearts(p.costMaxHp)} max hearts forever.`);
      giveItem(run, p.item);
      break;
    }
    case 'descend': {
      run.floor++;
      generateFloor(run, run.floor);
      const f = FLOORS[run.floor - 1];
      log(run, `You drop through the trapdoor. Floor ${run.floor}: ${f.name}, ${f.subtitle}.${run.floor === FLOORS_TOTAL ? ' Mictlantecuhtli waits at the bottom.' : ''}`);
      if (has(run, 'cempasuchil') && heal(run, 4)) log(run, '🌼 The marigold path heals you 2 hearts.');
      break;
    }
  }
  return { ok: true };
}

function takeable(run, room) {
  if (room.type === 'treasure' && room.item) return true;
  if (room.bossItem) return true;
  if (room.event && !room.event.used && (room.event.kind === 'fallen' || room.event.kind === 'ofrenda')) return true;
  return false;
}
function doTake(run, room) {
  if (room.type === 'treasure' && room.item) { const id = room.item; room.item = null; giveItem(run, id); return; }
  if (room.bossItem) { const id = room.bossItem; room.bossItem = null; giveItem(run, id); return; }
  const ev = room.event;
  ev.used = true;
  if (ev.kind === 'ofrenda') {
    run.player.offerings++;
    const h = heal(run, 2);
    log(run, `🕯️ You accept the ofrenda left by the living: +1 offering and healed ${hearts(h)} hearts.`);
  } else if (ev.kind === 'fallen') {
    const g = ev.fallen;
    if (!run.items.includes(g.item)) {
      log(run, `⚰️ You kneel at the remains of ${g.callsign}, who died here on turn ${g.turn}. You take what they left behind.`);
      giveItem(run, g.item);
    } else {
      run.player.jade += 10;
      log(run, `⚰️ ${g.callsign} left ${BY_ID[g.item].name}, which you already carry. You take their 10 jade instead.`);
    }
  }
}
function openChest(run, room) {
  room.event.used = true;
  const luck = has(run, 'pluma_quetzal');
  const r = weighted(run, luck ? { item: 35, jade: 25, offering: 20, trap: 10, ambush: 10 } : { item: 25, jade: 25, offering: 15, trap: 20, ambush: 15 });
  if (r === 'item') { const id = drawItem(run, 'treasure'); log(run, 'The cursed chest opens... treasure!'); if (id) giveItem(run, id); else run.player.jade += 10; }
  if (r === 'jade') { const j = randInt(run, 8, 15); run.player.jade += j; log(run, `The chest is full of jade: +${j}.`); }
  if (r === 'offering') { run.player.offerings++; log(run, 'Inside the chest: an offering 🕯️.'); }
  if (r === 'trap') { log(run, 'TRAP! Obsidian shards fly out of the chest: -1 heart.'); damagePlayer(run, 2, `a cursed chest (floor ${run.floor})`); }
  if (r === 'ambush') {
    const floor = FLOORS[run.floor - 1];
    room.enemyIds = [pick(run, floor.enemies).id, pick(run, floor.enemies).id];
    room.cleared = false;
    room.type = 'combat';
    log(run, 'The chest was bait! Enemies crawl out of it.');
    startCombat(run, room);
  }
}

// ─────────────────────────── descripciones ───────────────────────────
const TYPE_LABEL = { start: 'the starting room', combat: 'a combat room', treasure: 'the TREASURE room', shop: 'the SHOP', event: 'a strange room', boss: 'the BOSS room' };
function describeRoomShort(r) { return TYPE_LABEL[r.type] || 'a room'; }
function describeOnEnter(run, room) {
  if (room.type === 'treasure' && room.item) log(run, `A pedestal holds ${BY_ID[room.item].emoji} ${BY_ID[room.item].name}. (take_item)`);
  if (room.type === 'shop') log(run, 'A skeleton merchant smiles. "Jade only, amigo." (buy)');
  if (room.event && !room.event.used) {
    if (room.event.kind === 'ofrenda') log(run, 'An ofrenda altar with candles and marigolds, left by the living. (take_item)');
    if (room.event.kind === 'chest') log(run, 'A chest wrapped in black thorns. It could be treasure... or a trap. (open_chest)');
    if (room.event.kind === 'fallen') log(run, `⚰️ The remains of ${room.event.fallen.callsign}, an agent who died here. Their ${BY_ID[room.event.fallen.item].emoji} ${BY_ID[room.event.fallen.item].name} still glows. (take_item)`);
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
    if (room.type !== 'boss' && run.map.previous) a.push({ action: 'flee', note: has(run, 'sonaja') ? 'free' : 'costs 0.5 hearts' });
    return a;
  }
  a.push({ action: 'move', direction: Object.keys(neighbors(run, room)) });
  if (takeable(run, room)) a.push({ action: 'take_item' });
  if (room.event && room.event.kind === 'chest' && !room.event.used) a.push({ action: 'open_chest' });
  if (room.type === 'shop') {
    const s = room.shop.filter((x) => !x.sold && (x.kind !== 'item' || x.item) && x.price <= run.player.jade && !(x.kind === 'heal' && run.player.hp >= run.player.maxHp));
    if (s.length) a.push({ action: 'buy', slot: s.map((x) => x.slot) });
  }
  if (room.pact && !room.pact.taken && run.player.maxHp > room.pact.costMaxHp) a.push({ action: 'accept_pact' });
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

function toState(run, extra = {}) {
  const room = curRoom(run);
  const f = FLOORS[run.floor - 1];
  const exits = {};
  for (const d of Object.keys(DIRS)) {
    const n = neighbors(run, room)[d];
    exits[d] = n ? { room: n.id, type: n.known >= 2 ? n.type : 'unexplored', visited: n.visited, cleared: n.visited ? n.cleared : null } : null;
  }
  const contents = {};
  if (room.type === 'treasure') contents.pedestal = room.item ? publicItem(room.item) : null;
  if (room.bossItem) contents.pedestal = publicItem(room.bossItem);
  if (room.pact && !room.pact.taken) contents.pact = { item: publicItem(room.pact.item), costMaxHearts: room.pact.costMaxHp / 2 };
  if (room.trapdoor) contents.trapdoor = `leads down to floor ${run.floor + 1}`;
  if (room.type === 'shop') contents.shop = room.shop.map((s) => ({ slot: s.slot, sold: s.sold, price: s.price, what: s.kind === 'item' ? publicItem(s.item) : s.label, canAfford: run.player.jade >= s.price }));
  if (room.event && !room.event.used) {
    if (room.event.kind === 'chest') contents.cursedChest = 'closed. open_chest: treasure, jade, an offering... or a trap/ambush';
    if (room.event.kind === 'ofrenda') contents.ofrenda = 'take_item: +1 offering and heal 1 heart';
    if (room.event.kind === 'fallen') {
      const g = room.event.fallen;
      contents.fallenAgent = { callsign: g.callsign, diedOnTurn: g.turn, left: publicItem(g.item), onchainRecord: g.tx || null };
    }
  }
  const bossRoom = Object.values(run.map.rooms).find((r) => r.type === 'boss');
  const intentDmg = (e) => (e.intent === 'strike' ? e.strike / 2 : e.intent === 'heavy_strike' ? e.heavy / 2 : 0);

  const state = {
    game: 'Mictlán',
    runId: run.id,
    callsign: run.callsign,
    status: run.status,
    turn: run.turn,
    floor: run.floor,
    floorsTotal: FLOORS_TOTAL,
    floorName: `${f.name} — ${f.subtitle}`,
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
    lastEvents: run.events.slice(-8),
    stats: { kills: run.stats.kills, roomsCleared: run.stats.roomsCleared, bossesKilled: run.stats.bossesKilled },
    score: run.status === 'playing' ? score(run) : run.result.score,
    result: run.result,
    ...extra,
  };
  return state;
}

// Re-juega una partida desde cero con la semilla revelada y compara el resultado.
function replay(record) {
  const run = createRun({ id: record.id, callsign: record.callsign, seed: record.seed, graveyard: record.graveyard });
  for (const [a, args] of record.actions) {
    const r = applyAction(run, a, args || {});
    if (r.error) return { ok: false, error: `replay rejected action ${a}: ${r.error}` };
  }
  return { ok: true, status: run.status, score: run.status === 'playing' ? score(run) : run.result.score, turn: run.turn };
}

module.exports = { createRun, applyAction, toState, replay, sha256, ACTIONS, curRoom, FLOORS_TOTAL };
