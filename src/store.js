// Guarda partidas, Descensos y cementerio.
//  - Siempre en archivos JSON (carpeta data/), como antes.
//  - Y, si existen UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN, también en Upstash Redis:
//    así las partidas sobreviven a los reinicios y deploys de Render (su disco gratis se borra).
// Al arrancar, `ready` carga lo que haya en Redis antes de que el servidor acepte peticiones.
// Solo se escribe lo que cambió, para gastar pocos comandos del plan gratis.
const fs = require('fs');
const path = require('path');

const DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const RUNS_FILE = path.join(DIR, 'runs.json');
const GRAVE_FILE = path.join(DIR, 'graveyard.json');
const DESCENTS_FILE = path.join(DIR, 'descents.json');
const MAX_RUNS = 3000;

fs.mkdirSync(DIR, { recursive: true });
const read = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };

const runs = read(RUNS_FILE, {});
const graveyard = read(GRAVE_FILE, []);
const descents = read(DESCENTS_FILE, {}); // Descensos multi-agente (src/descent.js)

// ───────────── Upstash Redis (opcional) ─────────────
const R_URL = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/^"|"$/g, '').replace(/\/$/, '');
const R_TOKEN = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim().replace(/^"|"$/g, '');
const redisOn = !!(R_URL && R_TOKEN);
const K = { run: (id) => `mictlan:run:${id}`, runs: 'mictlan:runs', descent: (id) => `mictlan:descent:${id}`, descents: 'mictlan:descents', grave: 'mictlan:graveyard' };

async function pipeline(cmds) {
  if (!cmds.length) return [];
  const res = await fetch(`${R_URL}/pipeline`, {
    method: 'POST',
    headers: { authorization: `Bearer ${R_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(cmds),
  });
  if (!res.ok) throw new Error(`Upstash HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
  const out = await res.json();
  const err = out.find((x) => x && x.error);
  if (err) throw new Error(`Upstash: ${err.error}`);
  return out.map((x) => x.result);
}

// Firmas de lo último que se escribió, para no reescribir lo que no cambió.
const sent = { runs: {}, descents: {}, grave: '' };
const runSig = (r) => `${r.turn}|${r.status}|${r.commitTx || ''}|${r.revealTx || ''}|${r.updatedAt || r.createdAt || ''}|${r.events.length}`;

async function loadFromRedis() {
  const [runIds, descentIds, grave] = await pipeline([['SMEMBERS', K.runs], ['SMEMBERS', K.descents], ['GET', K.grave]]);
  const fetchAll = async (ids, key) => {
    const out = [];
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const vals = await pipeline([['MGET', ...chunk.map(key)]]);
      (vals[0] || []).forEach((v, j) => { if (v) out.push([chunk[j], JSON.parse(v)]); });
    }
    return out;
  };
  for (const [id, r] of await fetchAll(runIds || [], K.run)) { runs[id] = r; sent.runs[id] = runSig(r); }
  for (const [id, d] of await fetchAll(descentIds || [], K.descent)) { descents[id] = d; sent.descents[id] = JSON.stringify(d); }
  if (grave) {
    const g = JSON.parse(grave);
    graveyard.splice(0, graveyard.length, ...g);
    sent.grave = grave;
  }
  console.log(`[store] Upstash: ${Object.keys(runs).length} partidas, ${Object.keys(descents).length} Descensos, ${graveyard.length} tumbas cargadas`);
}

let flushing = Promise.resolve();
function flushRedis(removed) {
  if (!redisOn) return;
  const cmds = [];
  for (const id of removed) { cmds.push(['DEL', K.run(id)], ['SREM', K.runs, id]); delete sent.runs[id]; }
  for (const [id, r] of Object.entries(runs)) {
    const sig = runSig(r);
    if (sent.runs[id] === sig) continue;
    cmds.push(['SET', K.run(id), JSON.stringify(r)]);
    if (sent.runs[id] === undefined) cmds.push(['SADD', K.runs, id]);
    sent.runs[id] = sig;
  }
  for (const [id, d] of Object.entries(descents)) {
    const js = JSON.stringify(d);
    if (sent.descents[id] === js) continue;
    cmds.push(['SET', K.descent(id), js]);
    if (sent.descents[id] === undefined) cmds.push(['SADD', K.descents, id]);
    sent.descents[id] = js;
  }
  const g = JSON.stringify(graveyard);
  if (g !== sent.grave) { cmds.push(['SET', K.grave, g]); sent.grave = g; }
  if (!cmds.length) return;
  // en orden, uno tras otro; si falla, se olvidan las firmas para reintentar en el siguiente guardado
  flushing = flushing.then(() => pipeline(cmds)).catch((e) => {
    console.error('[store] Upstash no guardó:', e.message);
    sent.runs = {}; sent.descents = {}; sent.grave = '';
  });
}

let timer = null;
function save() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    const ids = Object.keys(runs);
    const removed = [];
    if (ids.length > MAX_RUNS) {
      ids.sort((a, b) => runs[a].createdAt - runs[b].createdAt).slice(0, ids.length - MAX_RUNS).forEach((id) => { delete runs[id]; removed.push(id); });
    }
    fs.writeFileSync(RUNS_FILE, JSON.stringify(runs));
    fs.writeFileSync(GRAVE_FILE, JSON.stringify(graveyard, null, 1));
    fs.writeFileSync(DESCENTS_FILE, JSON.stringify(descents));
    flushRedis(removed);
  }, 300);
}

// El servidor espera esto antes de escuchar. Si Upstash falla, arranca igual con lo que haya en disco.
const ready = redisOn
  ? loadFromRedis().catch((e) => console.error('[store] no se pudo leer Upstash (sigo con el disco):', e.message))
  : Promise.resolve(console.log('[store] sin Upstash: solo archivos en data/'));

module.exports = { runs, graveyard, descents, save, ready, redisOn };
