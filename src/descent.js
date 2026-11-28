// El Descenso: de 1 a 4 agentes juegan el MISMO inframundo (misma semilla), cada quien su partida,
// y compiten por logros. Vive en el servidor (usa la hora real), no en el motor: el azar del juego
// sigue saliendo solo de rand(run) en src/engine.js.
//
// Modo "arena" de Byte: quien ABRE el Descenso elige
//   players = cuántos agentes para empezar (1 = juega solo y empieza ya; 2-4 = espera a los demás)
//   wait    = minutos máximos de espera (si no se llena, empieza con los que haya)
//
// Ciclo de un Descenso:
//   lobby    → esperando agentes; se puede entrar (join). Las acciones se rechazan sin gastar turno.
//   running  → empezó: ya no entra nadie. Arranca al llenarse o al vencer la espera.
//   ended    → todos acabaron (o se quedaron quietos IDLE_MS), o pasó HARD_CAP_MS:
//              se reparten los logros y se escribe el ranking en Solana.
const crypto = require('crypto');
const { createRun, toState, sha256 } = require('./engine');

// Los tiempos se pueden acortar con variables de entorno SOLO para pruebas (scripts/descent.js).
const env = (k, def) => Number(process.env[k] || def);
const MAX_AGENTS = 4;                                        // agentes por Descenso
const WAIT_UNIT_MS = env('DESCENT_WAIT_UNIT_MS', 60 * 1000); // lo que dura "1 minuto" de espera del lobby
const IDLE_MS = env('DESCENT_IDLE_MS', 10 * 60 * 1000);      // un agente sin acciones por 10 min cuenta como terminado
const HARD_CAP_MS = env('DESCENT_CAP_MS', 150 * 60 * 1000);  // tope absoluto: 2.5 h (Byte corta a las 2 h)
const clampInt = (v, min, max, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) && String(v).trim() !== '' ? Math.min(max, Math.max(min, n)) : def; };

// Logros. "first": gana quien lo logra en MENOS TURNOS (empate → quien lo logró antes en el reloj);
// 1º = 100 puntos, los demás que también lo logren = 50. "most": 1º = 100, 2º = 50 (empates comparten lugar;
// el valor más bajo no da puntos, así que si todos empatan, nadie lo gana).
const bossTurn = (floor) => (r) => { const k = (r.bossKills || []).find((b) => b.floor === floor); return k ? k.turn : null; };
const ACHIEVEMENTS = [
  { id: 'ahuizotl', name: '🐊 Cazador de Ahuízotl', rule: 'primero en matar al jefe del piso 1 (menos turnos)', kind: 'first', value: bossTurn(1) },
  { id: 'itzpapalotl', name: '🦋 Cazador de Itzpapálotl', rule: 'primero en matar al jefe del piso 2 (menos turnos)', kind: 'first', value: bossTurn(2) },
  { id: 'conquistador', name: '🌅 Conquistador del Mictlán', rule: 'primero en terminar el calabozo (menos turnos)', kind: 'first', value: (r) => (r.status === 'won' ? r.turn : null) },
  { id: 'jade', name: '💎 Más jade', rule: 'más jade', kind: 'most', value: (r) => r.player.jade },
  { id: 'bajas', name: '☠️ Más bajas', rule: 'más enemigos muertos', kind: 'most', value: (r) => r.stats.kills },
  // corazones máximos GANADOS (en medios corazones sobre los 8 iniciales): no perderlos no basta
  { id: 'tanque', name: '🛡️ Tanque', rule: 'más corazones máximos ganados', kind: 'most', value: (r) => r.player.maxHp - 8 },
];

let store = null;
let solana = null;
function init(deps) {
  store = deps.store;
  solana = deps.solana;
  setInterval(tick, 1000).unref();
}

// Descensos guardados antes del modo arena (o con bots): se tratan como "empezaron al crearse".
function norm(d) {
  if (d && d.toStart === undefined) { d.toStart = 1; d.waitMs = 0; d.startedAt = d.startedAt || d.createdAt; }
  return d;
}
const runsOf = (d) => d.runIds.map((id) => store.runs[id]).filter(Boolean);
const count = (d) => d.runIds.length;
const phase = (d) => (d.endedAt ? 'ended' : d.startedAt ? 'running' : 'lobby');
const canJoin = (d) => phase(d) === 'lobby' && count(d) < MAX_AGENTS;
const lastActive = (d, r) => Math.max(r.updatedAt || 0, r.createdAt || 0, d.startedAt || 0);
// inactivo: empezó el Descenso y lleva IDLE_MS sin acciones (si ya terminó, se mide hasta el cierre)
const isIdle = (d, r, now) => !!d.startedAt && r.status === 'playing' && (d.endedAt || now) - lastActive(d, r) >= IDLE_MS;
const isDone = (d, r, now = Date.now()) => phase(d) === 'ended' || r.status !== 'playing' || isIdle(d, r, now);

function create(opts) {
  const id = 'd_' + crypto.randomBytes(5).toString('hex');
  const seed = crypto.randomBytes(32).toString('hex');
  const d = {
    id, seed, seedHash: sha256(seed), createdAt: Date.now(),
    toStart: clampInt(opts.players, 1, MAX_AGENTS, 1),
    waitMs: clampInt(opts.wait, 1, 15, 5) * WAIT_UNIT_MS,
    startedAt: null, runIds: [],
    graveyard: store.graveyard.slice(-60), // las tumbas se congelan: todos ven las mismas
    marks: {}, endedAt: null, final: null, commitTx: null, endTx: null,
  };
  store.descents[id] = d;
  solana.memo(`mictlan|descent-open|${id}|${d.seedHash}`).then((sig) => { if (sig) { d.commitTx = sig; store.save(); } });
  return d;
}

function maybeStart(d, now = Date.now()) {
  if (d.startedAt || d.endedAt) return;
  if (count(d) >= d.toStart || count(d) >= MAX_AGENTS || now - d.createdAt >= d.waitMs) {
    d.startedAt = now;
    console.log(`[descent] ${d.id} empieza con ${count(d)} agente(s)`);
    store.save();
  }
}

// Entrar a un Descenso (world = id que mandó Byte en {{world}}) o abrir uno nuevo.
// opts (players, wait) solo cuentan para quien ABRE; quien se une acepta las reglas que ya hay.
function join(world, runId, callsign, opts = {}) {
  const want = String(world || '').trim();
  let d = want ? norm(store.descents[want]) : null;
  let note = null;
  if (want && !(d && canJoin(d))) {
    note = !d ? `No existe el Descenso ${want}: abriste uno nuevo.`
      : phase(d) !== 'lobby' ? `El Descenso ${want} ya empezó: abriste uno nuevo.`
      : `El Descenso ${want} está lleno (${count(d)}/${MAX_AGENTS}): abriste uno nuevo.`;
    d = null;
  }
  if (!d) d = create(opts);
  const run = createRun({ id: runId, callsign, seed: d.seed, graveyard: d.graveyard, descent: d.id });
  run.createdAt = Date.now();
  store.runs[runId] = run;
  d.runIds.push(runId);
  if (note) run.descentNote = note;
  maybeStart(d);
  store.save();
  return { d, run };
}

// Si el Descenso sigue en lobby, la acción no se aplica (no gasta turno ni azar). Devuelve el mensaje.
function blocked(run) {
  const d = run.descent && norm(store.descents[run.descent]);
  if (!d || phase(d) !== 'lobby') return null;
  return `el Descenso todavía no empieza: ${lobbyText(d)} No mandes acciones; vuelve a leer el estado.`;
}
function lobbyText(d, now = Date.now()) {
  const secs = Math.max(0, Math.ceil((d.createdAt + d.waitMs - now) / 1000));
  return `esperando agentes (${count(d)}/${d.toStart}); empieza cuando se llene o en ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}.`;
}

// Después de cada acción: marca la hora en que logró algo, para desempatar "primero".
function afterAction(run) {
  const d = run.descent && norm(store.descents[run.descent]);
  if (!d || d.endedAt) return;
  for (const a of ACHIEVEMENTS.filter((x) => x.kind === 'first')) {
    const k = `${run.id}:${a.id}`;
    if (!d.marks[k] && a.value(run) != null) d.marks[k] = Date.now();
  }
}

const scoreOf = (r) => (r.result ? r.result.score : toState(r).score);
function standings(d) {
  const runs = runsOf(d);
  const pts = Object.fromEntries(runs.map((r) => [r.id, 0]));
  const achievements = ACHIEVEMENTS.map((a) => {
    const holders = [];
    if (a.kind === 'first') {
      const got = runs.filter((r) => a.value(r) != null)
        .sort((x, y) => a.value(x) - a.value(y) || (d.marks[`${x.id}:${a.id}`] || Infinity) - (d.marks[`${y.id}:${a.id}`] || Infinity));
      got.forEach((r, i) => holders.push({ runId: r.id, name: r.callsign, points: i === 0 ? 100 : 50, value: `turno ${a.value(r)}` }));
    } else {
      const vals = [...new Set(runs.map(a.value))].sort((x, y) => y - x);
      if (vals.length > 1) {
        const lowest = vals[vals.length - 1];
        runs.forEach((r) => {
          const place = vals.indexOf(a.value(r));
          // hay que superar a alguien: quedarte en el valor más bajo (p. ej. los 4 corazones iniciales) no da puntos
          if (place <= 1 && a.value(r) > 0 && a.value(r) > lowest) holders.push({ runId: r.id, name: r.callsign, points: place === 0 ? 100 : 50, value: a.value(r) });
        });
        holders.sort((x, y) => y.points - x.points);
      }
    }
    holders.forEach((h) => { pts[h.runId] += h.points; });
    return { id: a.id, name: a.name, rule: a.rule, holders };
  });
  const order = runs.slice().sort((x, y) => pts[y.id] - pts[x.id] || scoreOf(y) - scoreOf(x));
  const rank = Object.fromEntries(order.map((r, i) => [r.id, i + 1]));
  return { runs: order, pts, rank, achievements };
}
function table(d) {
  if (d.final) return { pts: Object.fromEntries(d.final.ranking.map((x) => [x.runId, x.points])), rank: Object.fromEntries(d.final.ranking.map((x) => [x.runId, x.rank])), achievements: d.final.achievements };
  return standings(d);
}

// Lo que va en el estado de cada partida (campo "descent"). Compacto: lo lee el agente.
function publicFor(run) {
  const d = run.descent && norm(store.descents[run.descent]);
  if (!d) return undefined;
  const now = Date.now();
  const t = table(d);
  const runs = runsOf(d).sort((a, b) => t.rank[a.id] - t.rank[b.id]);
  return {
    id: d.id,
    ...(run.descentNote ? { note: run.descentNote } : {}),
    phase: phase(d),
    ...(phase(d) === 'lobby' ? { waiting: lobbyText(d, now) } : {}),
    agents: `${count(d)}/${MAX_AGENTS}`,
    playersToStart: d.toStart,
    howItWorks: 'Mismo inframundo (misma semilla) para todos; cada quien su partida. Gana quien sume más puntos de logros.',
    roster: runs.map((r) => ({
      runId: r.id, name: r.callsign, rank: t.rank[r.id], points: t.pts[r.id] || 0,
      floor: r.floor, status: isIdle(d, r, now) ? 'idle' : r.status, done: isDone(d, r, now),
      isYou: r.id === run.id,
    })),
    achievements: t.achievements.map((a) => ({
      name: a.name, rule: a.rule,
      leader: a.holders.length ? `${a.holders[0].name} (${a.holders[0].value})` : null,
      yourPoints: (a.holders.find((h) => h.runId === run.id) || {}).points || 0,
    })),
    ...(d.final ? { final: true, winner: d.final.ranking[0] ? d.final.ranking[0].name : null, onchainResult: solana.explorer(d.endTx) } : {}),
  };
}

// Mientras el Descenso está en lobby, el estado se lo dice claro al agente (y no ofrece acciones).
function lobbyOverride(run) {
  const d = run.descent && norm(store.descents[run.descent]);
  if (!d || phase(d) !== 'lobby') return {};
  return {
    situation: `EL DESCENSO TODAVÍA NO EMPIEZA: ${lobbyText(d)} No mandes acciones; vuelve a leer el estado. Cuando empiece, todos juegan el mismo inframundo.`,
    availableActions: [],
  };
}

function finalize(d) {
  const st = standings(d);
  d.endedAt = Date.now();
  d.final = {
    ranking: st.runs.map((r) => ({ runId: r.id, name: r.callsign, rank: st.rank[r.id], points: st.pts[r.id], score: scoreOf(r), status: isIdle(d, r, d.endedAt) ? 'idle' : r.status, floor: r.floor })),
    achievements: st.achievements,
  };
  const clean = (s) => String(s).replace(/[|:\n\r]/g, '/').slice(0, 24);
  const top = d.final.ranking.slice(0, 4).map((x) => `${x.rank}:${clean(x.name)}:${x.points}`).join('|');
  solana.memo(`mictlan|descent|${d.id}|${d.seed}|${top}`).then((sig) => { if (sig) { d.endTx = sig; store.save(); } });
  console.log(`[descent] ${d.id} terminado: ${top}`);
  store.save();
}

function tick() {
  if (!store) return;
  try {
    const now = Date.now();
    for (const raw of Object.values(store.descents)) {
      const d = norm(raw);
      if (d.endedAt) continue;
      maybeStart(d, now);
      const runs = runsOf(d);
      if ((d.startedAt && runs.every((r) => isDone(d, r, now))) || now - d.createdAt >= HARD_CAP_MS) finalize(d);
    }
  } catch (e) {
    console.error('[descent] tick falló:', e.message);
  }
}

// Resumen público de un Descenso (para /api/descents/:id, la pantalla dividida y el README).
function summary(d, baseUrl) {
  norm(d);
  const now = Date.now();
  const t = table(d);
  const runs = runsOf(d).sort((a, b) => t.rank[a.id] - t.rank[b.id]);
  return {
    descentId: d.id,
    phase: phase(d),
    ...(phase(d) === 'lobby' ? { waiting: lobbyText(d, now) } : {}),
    agents: `${count(d)}/${MAX_AGENTS}`, playersToStart: d.toStart,
    createdAt: new Date(d.createdAt).toISOString(),
    startedAt: d.startedAt ? new Date(d.startedAt).toISOString() : null,
    endedAt: d.endedAt ? new Date(d.endedAt).toISOString() : null,
    rules: { maxAgents: MAX_AGENTS, waitMin: d.waitMs / 60000, idleMin: IDLE_MS / 60000, hardCapMin: HARD_CAP_MS / 60000 },
    ranking: runs.map((r) => ({
      runId: r.id, name: r.callsign, rank: t.rank[r.id], points: t.pts[r.id] || 0,
      status: isIdle(d, r, now) ? 'idle' : r.status, floor: r.floor, turn: r.turn,
      hearts: r.player.hp / 2, maxHearts: r.player.maxHp / 2,
      watch: `${baseUrl}/watch/${r.id}`,
    })),
    achievements: t.achievements.map((a) => ({ name: a.name, rule: a.rule, holders: a.holders })),
    fairness: {
      seedHash: d.seedHash,
      seed: d.endedAt ? d.seed : null,
      openTx: solana.explorer(d.commitTx),
      resultTx: solana.explorer(d.endTx),
    },
  };
}

const seedRevealed = (run) => !run.descent || !!(store.descents[run.descent] || {}).endedAt;
const find = (id) => norm(store.descents[id]);

module.exports = { init, join, blocked, lobbyOverride, afterAction, publicFor, summary, seedRevealed, find, MAX_AGENTS };
