// El Descenso: varios agentes juegan el MISMO inframundo (misma semilla), cada quien su partida,
// y compiten por logros. Vive en el servidor (usa la hora real), no en el motor: el azar del juego
// sigue saliendo solo de rand(run) en src/engine.js.
//
// Ciclo de un Descenso:
//   abierto  → se puede entrar mientras haya menos de MAX_AGENTS agentes y no pase JOIN_WINDOW_MS
//   cerrado  → ya no entra nadie; se espera a que todos terminen
//   terminado→ los agentes reales acabaron (o se quedaron quietos IDLE_MS), o pasó HARD_CAP_MS:
//              se reparten los logros y se escribe el ranking en Solana.
const crypto = require('crypto');
const { createRun, applyAction, toState, sha256 } = require('./engine');

// Los tiempos se pueden acortar con variables de entorno SOLO para pruebas (scripts/descent.js).
const env = (k, def) => Number(process.env[k] || def);
const MAX_AGENTS = 4;                                       // agentes reales (Byte) por Descenso; los bots no cuentan
const JOIN_WINDOW_MS = env('DESCENT_JOIN_MS', 30 * 60 * 1000); // 30 min para unirse
const IDLE_MS = env('DESCENT_IDLE_MS', 10 * 60 * 1000);      // un agente sin acciones por 10 min cuenta como terminado
const HARD_CAP_MS = env('DESCENT_CAP_MS', 150 * 60 * 1000);  // tope absoluto: 2.5 h (Byte corta a las 2 h)
// ── Bots de relleno ──────────────────────────────────────────────────────────────────────────
// Son solo para probar y para el video mientras hay un solo agente. Todo lo demás (cupo de 4,
// misma semilla, logros, inactividad, ranking en Solana) es la estructura para agentes reales.
// PARA QUITARLOS: pon DESCENT_BOTS=0 en Render (sin tocar código), o cambia el 3 por 0 aquí abajo.
// Probado sin bots: `DESCENT_BOTS=0 npm start` y luego `npm run descent`.
const BOTS = Math.max(0, Math.min(3, Number(process.env.DESCENT_BOTS ?? 3)));
const BOT_MS = Math.max(20, Number(process.env.DESCENT_BOT_MS || 15000));   // un turno de bot cada 15 s
const BOT_NAMES = ['Tezca (bot)', 'Coyol (bot)', 'Mixtli (bot)'];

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
let smartMove = null;
function init(deps) {
  store = deps.store;
  solana = deps.solana;
  smartMove = require('../scripts/sim').smartMove;
  setInterval(tick, Math.min(1000, BOT_MS)).unref();
}

const runsOf = (d) => [...d.runIds, ...d.botIds].map((id) => store.runs[id]).filter(Boolean);
const realCount = (d) => d.runIds.length;
const canJoin = (d, now = Date.now()) => !d.endedAt && realCount(d) < MAX_AGENTS && now - d.createdAt < JOIN_WINDOW_MS;
const isIdle = (r, now) => r.status === 'playing' && !r.bot && now - (r.updatedAt || r.createdAt) >= IDLE_MS;
const isDone = (d, r, now = Date.now()) => !!d.endedAt || r.status !== 'playing' || isIdle(r, now);
// (los bots no cuentan para cerrar el Descenso: ver tick())

function create() {
  const id = 'd_' + crypto.randomBytes(5).toString('hex');
  const seed = crypto.randomBytes(32).toString('hex');
  const d = {
    id, seed, seedHash: sha256(seed), createdAt: Date.now(),
    runIds: [], botIds: [],
    graveyard: store.graveyard.slice(-60), // las tumbas se congelan: todos ven las mismas
    marks: {}, endedAt: null, final: null, commitTx: null, endTx: null,
  };
  store.descents[id] = d;
  solana.memo(`mictlan|descent-open|${id}|${d.seedHash}`).then((sig) => { if (sig) { d.commitTx = sig; store.save(); } });
  for (let i = 0; i < BOTS; i++) addBot(d, i);
  return d;
}

function newRun(d, id, callsign) {
  const run = createRun({ id, callsign, seed: d.seed, graveyard: d.graveyard, descent: d.id });
  run.createdAt = Date.now();
  store.runs[id] = run;
  return run;
}

function addBot(d, i) {
  const id = 'r_' + crypto.randomBytes(6).toString('hex');
  const run = newRun(d, id, BOT_NAMES[i]);
  run.bot = true;
  run.botNextAt = Date.now() + BOT_MS + i * 3000; // escalonados para que no se muevan todos juntos
  d.botIds.push(id);
}

// Entrar a un Descenso (world = id que mandó Byte en {{world}}) o abrir uno nuevo.
function join(world, runId, callsign) {
  const want = String(world || '').trim();
  let d = want ? store.descents[want] : null;
  let note = null;
  if (want && !(d && canJoin(d))) {
    note = d ? `El Descenso ${want} ya está cerrado o lleno (${realCount(d)}/${MAX_AGENTS}): abriste uno nuevo.` : `No existe el Descenso ${want}: abriste uno nuevo.`;
    d = null;
  }
  if (!d) d = create();
  const run = newRun(d, runId, callsign);
  d.runIds.push(runId);
  if (note) run.descentNote = note;
  store.save();
  return { d, run };
}

// Después de cada acción (de un agente o de un bot): marca la hora en que logró algo, para desempates.
function afterAction(run) {
  const d = run.descent && store.descents[run.descent];
  if (!d || d.endedAt) return;
  for (const a of ACHIEVEMENTS.filter((x) => x.kind === 'first')) {
    const k = `${run.id}:${a.id}`;
    if (!d.marks[k] && a.value(run) != null) d.marks[k] = Date.now();
  }
}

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
const scoreOf = (r) => (r.result ? r.result.score : toState(r).score);

// Lo que va en el estado de cada partida (campo "descent"). Compacto: lo lee el agente.
function publicFor(run) {
  const d = run.descent && store.descents[run.descent];
  if (!d) return undefined;
  const now = Date.now();
  const st = d.final || standings(d);
  const pts = d.final ? Object.fromEntries(d.final.ranking.map((x) => [x.runId, x.points])) : st.pts;
  const rank = d.final ? Object.fromEntries(d.final.ranking.map((x) => [x.runId, x.rank])) : st.rank;
  const runs = runsOf(d).sort((a, b) => rank[a.id] - rank[b.id]);
  return {
    id: d.id,
    ...(run.descentNote ? { note: run.descentNote } : {}),
    phase: d.endedAt ? 'ended' : canJoin(d, now) ? 'open' : 'closed',
    agents: `${realCount(d)}/${MAX_AGENTS}`,
    howItWorks: 'Mismo inframundo (misma semilla) para todos; cada quien su partida. Gana quien sume más puntos de logros.',
    roster: runs.map((r) => ({
      runId: r.id, name: r.callsign, rank: rank[r.id], points: pts[r.id] || 0,
      floor: r.floor, status: isIdle(r, now) ? 'idle' : r.status, done: isDone(d, r, now),
      isYou: r.id === run.id, ...(r.bot ? { bot: true } : {}),
    })),
    achievements: (d.final ? d.final.achievements : st.achievements).map((a) => ({
      name: a.name, rule: a.rule,
      leader: a.holders.length ? `${a.holders[0].name} (${a.holders[0].value})` : null,
      yourPoints: (a.holders.find((h) => h.runId === run.id) || {}).points || 0,
    })),
    ...(d.final ? { final: true, winner: d.final.ranking[0] ? d.final.ranking[0].name : null, onchainResult: solana.explorer(d.endTx) } : {}),
  };
}

function finalize(d) {
  const st = standings(d);
  d.endedAt = Date.now();
  d.final = {
    ranking: st.runs.map((r) => ({ runId: r.id, name: r.callsign, rank: st.rank[r.id], points: st.pts[r.id], score: scoreOf(r), status: r.status, floor: r.floor, ...(r.bot ? { bot: true } : {}) })),
    achievements: st.achievements,
  };
  const clean = (s) => String(s).replace(/[|:\n\r]/g, '/').slice(0, 24);
  const top = d.final.ranking.slice(0, 4).map((x) => `${x.rank}:${clean(x.name)}:${x.points}`).join('|');
  solana.memo(`mictlan|descent|${d.id}|${d.seed}|${top}`).then((sig) => { if (sig) { d.endTx = sig; store.save(); } });
  console.log(`[descent] ${d.id} terminado: ${top}`);
  store.save();
}

let busy = false;
function tick() {
  if (busy || !store) return;
  busy = true;
  try {
    const now = Date.now();
    for (const d of Object.values(store.descents)) {
      if (d.endedAt) continue;
      for (const id of d.botIds) {
        const r = store.runs[id];
        if (!r || r.status !== 'playing' || now < (r.botNextAt || 0)) continue;
        const [action, args] = smartMove(toState(r));
        const res = applyAction(r, action, args || {});
        r.botNextAt = now + BOT_MS;
        r.updatedAt = now;
        if (res.error) r.botNextAt = now + BOT_MS * 4; // por si el bot se atora: que no gire en loop
        afterAction(r);
        store.save();
      }
      // Termina cuando ya no entra nadie y los agentes REALES acabaron (o se quedaron quietos IDLE_MS).
      // Los bots son relleno: no se les espera, se quedan con lo que llevaban.
      const real = d.runIds.map((id) => store.runs[id]).filter(Boolean);
      const closed = !canJoin(d, now);
      if ((closed && real.every((r) => isDone(d, r, now))) || now - d.createdAt >= HARD_CAP_MS) finalize(d);
    }
  } catch (e) {
    console.error('[descent] tick falló:', e.message);
  } finally {
    busy = false;
  }
}

// Resumen público de un Descenso (para /api/descents/:id y el README).
function summary(d, baseUrl) {
  const st = d.final || standings(d);
  const ranking = d.final ? d.final.ranking : st.runs.map((r) => ({ runId: r.id, name: r.callsign, rank: st.rank[r.id], points: st.pts[r.id], status: r.status, floor: r.floor, ...(r.bot ? { bot: true } : {}) }));
  return {
    descentId: d.id,
    phase: d.endedAt ? 'ended' : canJoin(d) ? 'open' : 'closed',
    agents: `${realCount(d)}/${MAX_AGENTS}`, bots: d.botIds.length,
    createdAt: new Date(d.createdAt).toISOString(), endedAt: d.endedAt ? new Date(d.endedAt).toISOString() : null,
    rules: { maxAgents: MAX_AGENTS, joinWindowMin: JOIN_WINDOW_MS / 60000, idleMin: IDLE_MS / 60000, hardCapMin: HARD_CAP_MS / 60000 },
    ranking: ranking.map((x) => ({ ...x, watch: `${baseUrl}/watch/${x.runId}` })),
    achievements: (d.final ? d.final.achievements : st.achievements).map((a) => ({ name: a.name, rule: a.rule, holders: a.holders })),
    fairness: {
      seedHash: d.seedHash,
      seed: d.endedAt ? d.seed : null,
      openTx: solana.explorer(d.commitTx),
      resultTx: solana.explorer(d.endTx),
    },
  };
}

const seedRevealed = (run) => !run.descent || !!(store.descents[run.descent] || {}).endedAt;

module.exports = { init, join, afterAction, publicFor, summary, seedRevealed, MAX_AGENTS };
