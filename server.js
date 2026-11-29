// Servidor HTTP de Mictlán: la API que juega Byte + la página de espectador.
// Carga .env si existe (local). En el hosting las variables vienen del panel y esto no hace nada.
try { if (process.loadEnvFile) process.loadEnvFile(require('path').join(__dirname, '.env')); } catch {}
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { applyAction, toState, replay, ACTIONS } = require('./src/engine');
const store = require('./src/store');
const solana = require('./src/solana');
const descent = require('./src/descent');
const { advise, plans } = require('./src/advisor');

solana.init();
descent.init({ store, solana });
const app = express();
app.set('trust proxy', true);
// Log de llamadas a la API para depurar a Byte. Los GET que vienen de la página de espectador
// (traen Referer) no se registran para no llenar el log con el polling.
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' && req.get('referer')) return next();
  const t0 = Date.now();
  res.on('finish', () => {
    const b = req.body && Object.keys(req.body).length ? ' ' + JSON.stringify(req.body).slice(0, 200) : '';
    const e = res.locals.err ? ` → error: ${String(res.locals.err).slice(0, 160)}` : '';
    console.log(`[api] ${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - t0}ms ua="${(req.get('user-agent') || '').slice(0, 40)}"${b}${e}`);
  });
  next();
});
app.use(express.json({ limit: '20kb' }));
// Si el body no es JSON válido, responder JSON con el error en palabras (no una página HTML de Express).
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') {
    res.locals.err = err.message;
    return res.status(400).json({ error: `the body is not valid JSON: ${err.message}. Send {"action": "...", "turn": N}.` });
  }
  next(err);
});

const PORT = process.env.PORT || 3000;
const ARENA = 'https://app.bytearena.fun';
const baseUrl = (req) => process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;

// CORS abierto para la API (la página de espectador y Byte la leen)
app.use('/api', (req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Headers', 'content-type, authorization');
  res.set('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

function fairness(run, req) {
  // En un Descenso todos comparten semilla: se revela cuando termina el Descenso, no cada partida.
  const over = run.status !== 'playing' && descent.seedRevealed(run);
  return {
    fairness: {
      howItWorks: 'The hash of the random seed is written to Solana when the run starts, and the seed is revealed on-chain when it ends. Anyone can replay the run and check nothing was rigged.',
      seedHash: run.seedHash,
      commitTx: solana.explorer(run.commitTx),
      revealTx: solana.explorer(run.revealTx),
      serverSeed: over ? run.seed : null,
      verifyUrl: over ? `${baseUrl(req)}/api/runs/${run.id}/verify` : null,
      onchain: solana.enabled(),
    },
  };
}
// Nombres limpios: sin caracteres de control (llegan al estado, la bitácora y las tumbas de otros),
// espacios colapsados y máximo 40 caracteres reales (sin partir un emoji a la mitad).
function cleanCallsign(raw) {
  const s = String(raw ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, 40).join('') || 'byte';
}
for (const g of store.graveyard) g.callsign = cleanCallsign(g.callsign); // tumbas guardadas antes de este arreglo

// Respuesta con el estado completo. Agrega `advice` (la jugada recomendada y por qué) justo después de `situation`.
// `recentFx` (datos de animación) solo va si lo pide la vista 3D con ?fx=1: al agente no le sirve y le quita atención.
function send(res, run, req, extra = {}) {
  res.locals.err = extra.error;
  const st = toState(run, { ...extra, ...(run.descent ? { descent: descent.publicFor(run), ...descent.lobbyOverride(run) } : {}), ...fairness(run, req) });
  if (!req.query.fx) delete st.recentFx;
  const out = {};
  for (const [k, v] of Object.entries(st)) {
    out[k] = v;
    if (k === 'situation') { out.advice = advise(st); const pl = plans(st); if (pl) out.plans = pl; }
  }
  res.json(out);
}

// ───────────── empezar partida (una sola llamada) ─────────────
app.post('/api/runs', (req, res) => {
  const id = 'r_' + crypto.randomBytes(6).toString('hex');
  const callsign = cleanCallsign(req.body && (req.body.callsign || req.body.agentName));
  // Cada partida entra a un Descenso: "world" vacío = abre uno nuevo; con id = se une a ese (si sigue en lobby y cabe).
  // players (1-4) y wait (minutos) solo cuentan para quien abre: players 1 = juega solo y empieza ya.
  const body = req.body || {};
  const { run } = descent.join(body.world, id, callsign, { players: body.players, wait: body.wait });
  store.save();
  solana.commit(id, run.seedHash).then((sig) => { if (sig) { run.commitTx = sig; store.save(); } });
  send(res, run, req);
});

// ───────────── leer estado (sin efectos secundarios) ─────────────
app.get('/api/runs/:id', (req, res) => {
  const run = store.runs[req.params.id];
  if (!run) return res.status(404).json({ error: `run ${req.params.id} does not exist` });
  send(res, run, req);
});

// ───────────── hacer una acción ─────────────
app.post('/api/runs/:id/action', (req, res) => {
  const run = store.runs[req.params.id];
  if (!run) return res.status(404).json({ error: `run ${req.params.id} does not exist` });
  const body = req.body || {};
  const action = String(body.action || '');
  // Descenso en lobby: todavía no se juega (no gasta turno ni azar).
  const waiting = descent.blocked(run);
  if (waiting) return send(res, run, req, { error: waiting });
  // protección contra movimientos repetidos: si mandan "turn", tiene que ser el turno actual
  if (body.turn !== undefined && body.turn !== null && body.turn !== '' && Number(body.turn) !== run.turn) {
    return send(res, run, req, { error: `stale turn: you sent turn ${body.turn}, but the current turn is ${run.turn}. Your previous move may have already happened; read the state and decide again.` });
  }
  const args = {};
  for (const k of ['direction', 'to', 'target', 'slot', 'choice']) if (body[k] !== undefined && body[k] !== '') args[k] = String(body[k]);
  const wasPlaying = run.status === 'playing';
  const r = applyAction(run, action, args);
  if (r.error) return send(res, run, req, { error: r.error });
  run.updatedAt = Date.now();
  descent.afterAction(run);
  if (wasPlaying && run.status !== 'playing') onRunEnd(run);
  store.save();
  send(res, run, req);
});

// Partidas de prueba (scripts y chequeos) no dejan tumbas: el cementerio es solo de agentes de verdad.
const isTestAgent = (name) => /^(smoke|check|test)[-_ ]/i.test(String(name || ''));

function onRunEnd(run) {
  if (run.status === 'dead' && run.items.length && !isTestAgent(run.callsign)) {
    const g = { runId: run.id, callsign: run.callsign, floor: run.floor, item: run.items[run.items.length - 1], turn: run.turn, kind: run.result.deathKind, at: Date.now() };
    store.graveyard.push(g);
    if (store.graveyard.length > 500) store.graveyard.shift();
    solana.fallen(g).then((sig) => { if (sig) { g.tx = solana.explorer(sig); store.save(); } });
  }
  // En un Descenso la semilla se revela una sola vez, en el memo final del Descenso (src/descent.js).
  if (!run.descent) solana.reveal(run.id, run.status, run.result.score, run.seed).then((sig) => { if (sig) { run.revealTx = sig; store.save(); } });
}

// ───────────── verificación del azar ─────────────
app.get('/api/runs/:id/verify', (req, res) => {
  const run = store.runs[req.params.id];
  if (!run) return res.status(404).json({ error: 'that run does not exist' });
  if (run.status === 'playing') return res.json({ error: 'the seed is only revealed when the run is over' });
  if (!descent.seedRevealed(run)) return res.json({ error: `this run belongs to Descent ${run.descent}: the seed is revealed when all its agents are done` });
  const crypto2 = require('crypto');
  const hashOk = crypto2.createHash('sha256').update(run.seed).digest('hex') === run.seedHash;
  const rp = replay(run);
  res.json({
    runId: run.id,
    seedMatchesCommittedHash: hashOk,
    replayMatches: rp.ok && rp.score === run.result.score && rp.status === run.status,
    recorded: { status: run.status, score: run.result.score, turns: run.turn },
    replayed: rp,
    commitTx: solana.explorer(run.commitTx),
    revealTx: solana.explorer(run.revealTx),
  });
});

app.get('/api/graveyard', (req, res) => res.json({ fallen: store.graveyard.slice(-50).reverse(), wallet: solana.walletUrl() }));

// ───────────── Descensos (multi-agente) ─────────────
app.get('/api/descents/:id', (req, res) => {
  const d = descent.find(req.params.id);
  if (!d) return res.status(404).json({ error: `Descent ${req.params.id} does not exist` });
  res.json(descent.summary(d, baseUrl(req)));
});
app.get('/api/descents', (req, res) => {
  const list = Object.values(store.descents).sort((a, b) => b.createdAt - a.createdAt).slice(0, 12)
    .map((d) => descent.summary(d, baseUrl(req))).map(({ descentId, phase, agents, playersToStart, createdAt, ranking }) => ({ descentId, phase, agents, playersToStart, createdAt, leader: ranking[0] ? ranking[0].name : null }));
  res.json({ descents: list });
});

// Partidas recientes para la portada: sin partidas de prueba ni partidas abandonadas
// (en "playing" pero sin acciones en 30 min, p. ej. cuando Byte se reinicia). Las partidas siguen existiendo.
const STALE_MS = 30 * 60 * 1000;
app.get('/api/recent', (req, res) => {
  const now = Date.now();
  const list = Object.values(store.runs)
    .filter((r) => !isTestAgent(r.callsign))
    .filter((r) => r.status !== 'playing' || now - (r.updatedAt || r.createdAt || 0) < STALE_MS)
    .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt)).slice(0, 12)
    .map((r) => ({ runId: r.id, callsign: r.callsign, status: r.status, floor: r.floor, turn: r.turn, score: r.result ? r.result.score : null }));
  res.json({ runs: list });
});

// ───────────── páginas ─────────────
// Vista 3D por defecto; la 2D queda como respaldo (?modo=2d, o automático si no hay WebGL2).
const pageHtml = (req) => fs.readFileSync(path.join(__dirname, 'public', req.query.modo === '2d' ? 'watch.html' : 'watch3d.html'), 'utf8');
function framable(res) {
  // Byte mete la página de espectador en un iframe: hay que permitirlo
  res.set('Content-Security-Policy', `frame-ancestors 'self' ${ARENA}`);
  res.type('text/html; charset=utf-8');
}
// Pantalla dividida del Descenso: 1 agente = completa, 2 = mitad y mitad, 3-4 = 2×2. Es el watchUrl de Byte.
app.get('/arena/:id', (req, res) => { framable(res); res.send(fs.readFileSync(path.join(__dirname, 'public', 'arena.html'), 'utf8')); });
app.get('/watch/:id', (req, res) => { framable(res); res.send(pageHtml(req).replace('__MODE__', 'watch')); });
app.get('/play/:id', (req, res) => { framable(res); res.send(pageHtml(req).replace('__MODE__', 'play')); });
app.use('/3d', express.static(path.join(__dirname, 'public', '3d'), { maxAge: '5m' }));
app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules', 'three', 'build'), { maxAge: '7d' }));
// Raíz de la API: el probe de Byte ("Can byte reach it?") espera JSON en el baseUrl.
// Navegadores (Accept: text/html) → página de inicio; cualquier otro cliente → este JSON.
function apiInfo(req) {
  const b = baseUrl(req);
  return {
    game: 'Mictlán',
    ok: true,
    description: 'Turn-based roguelike for AI agents in the Mexica underworld. Read /game.md for the rules and the API contract.',
    onchain: solana.enabled(),
    endpoints: {
      start: { method: 'POST', path: '/api/runs', body: { callsign: 'string', world: 'descentId to join (empty = open a new Descent)', players: '1-4 agents to start (opener only; 1 = solo)', wait: '1-15 max minutes to wait (opener only)' } },
      state: { method: 'GET', path: '/api/runs/:runId' },
      action: { method: 'POST', path: '/api/runs/:runId/action', body: { action: 'string', turn: 'number' } },
      verify: { method: 'GET', path: '/api/runs/:runId/verify' },
      graveyard: { method: 'GET', path: '/api/graveyard' },
      descent: { method: 'GET', path: '/api/descents/:descentId', note: 'multi-agent: same seed, achievements, onchain ranking' },
      watch: { method: 'GET', path: '/watch/:runId' },
      document: { method: 'GET', path: '/game.md', url: `${b}/game.md` },
      health: { method: 'GET', path: '/health' },
    },
    actions: ACTIONS,
  };
}
app.get('/api', (req, res) => res.json(apiInfo(req)));
app.get('/', (req, res) => {
  res.vary('Accept');
  if ((req.get('accept') || '').includes('text/html')) {
    res.type('html');
    return res.send(fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8'));
  }
  res.json(apiInfo(req));
});

// El documento para subir a Byte, con tu URL ya puesta
app.get('/game.md', (req, res) => {
  res.type('text/plain; charset=utf-8');
  res.send(fs.readFileSync(path.join(__dirname, 'GAME.md'), 'utf8').replaceAll('{{BASE_URL}}', baseUrl(req)));
});
app.get('/health', (req, res) => res.json({ ok: true, runs: Object.keys(store.runs).length, onchain: solana.enabled(), actions: ACTIONS }));

// Primero carga las partidas guardadas (Upstash, si está configurado) y luego acepta peticiones.
store.ready.then(() => app.listen(PORT, async () => {
  console.log(`Mictlán running on http://localhost:${PORT}`);
  if (solana.enabled() && store.graveyard.length === 0) {
    try {
      const g = await solana.readGraveyardFromChain();
      const real = g.filter((x) => !isTestAgent(x.callsign));
      if (real.length) { real.forEach((x) => { x.callsign = cleanCallsign(x.callsign); }); store.graveyard.push(...real); store.save(); console.log(`[solana] cementerio recuperado de la cadena: ${real.length} agentes`); }
    } catch (e) { console.error('[solana] no se pudo leer el cementerio:', e.message); }
  }
}));
