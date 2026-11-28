// Prueba del Descenso multi-agente (modo arena) por HTTP, como lo haría Byte con varios agentes.
// Uso: node scripts/descent.js [url]        (por defecto http://localhost:3000)
// Para que no tarde minutos, levanta el servidor con tiempos cortos:
//   DESCENT_WAIT_UNIT_MS=2000 DESCENT_IDLE_MS=5000 npm start      (1 "minuto" de espera = 2 s; inactivo = 5 s)
// Revisa: jugar solo, esperar en el lobby (acciones bloqueadas sin gastar turno), empezar al vencer la espera,
// llenarse con 4, que quien llega tarde abra otro, que todos vean el mismo inframundo, el agente inactivo,
// los logros, el ranking, la semilla revelada al final, /verify y la pantalla dividida.
const { smartMove } = require('./sim');
const BASE = process.argv[2] || 'http://localhost:3000';
const post = (p, b) => fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
const get = (p) => fetch(BASE + p).then((r) => r.json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const start = (callsign, world = '', players, wait) => post('/api/runs', { callsign, world, ...(players !== undefined ? { players: String(players) } : {}), ...(wait !== undefined ? { wait: String(wait) } : {}) });

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✅' : '❌'} ${msg}`); if (!cond) fails++; };

// Lo que cada agente ve del mundo, por Descenso y piso: si dos agentes ven algo distinto en el mismo lugar, falla.
const worlds = {};
let conflicts = 0;
function observe(s) {
  const w = (worlds[s.descent.id] = worlds[s.descent.id] || {});
  const f = (w[s.floor] = w[s.floor] || {});
  const put = (k, v) => { if (f[k] !== undefined && f[k] !== v) { conflicts++; if (conflicts <= 5) console.log(`   conflicto piso ${s.floor} ${k}: ${f[k]} vs ${v}`); } f[k] = v; };
  for (const r of s.map.rooms) if (r.type !== 'unexplored' && !r.id.endsWith('ALTAR')) put(r.id, `${r.x},${r.y},${r.type}`);
  const c = s.room.contents || {};
  if (c.treasure) put(`${s.room.id}:tesoro`, c.treasure.map((t) => t.item.id).join('+'));
  if (c.shop && !c.shop[2].sold && c.shop[2].what && c.shop[2].what.id) put(`${s.room.id}:tienda`, c.shop[2].what.id);
}
async function play(s) {
  for (let calls = 0; s.status === 'playing' && calls < 400; calls++) {
    observe(s);
    const [action, args] = smartMove(s);
    const n = await post(`/api/runs/${s.runId}/action`, { action, turn: s.turn, ...(args || {}) });
    if (n.error) { console.log('   error', action, n.error); return n; }
    s = n;
  }
  return s;
}
async function waitPhase(id, want, secs = 60) {
  let d;
  for (let i = 0; i < secs * 2; i++) { d = await get(`/api/descents/${id}`); if (d.phase === want) break; await sleep(500); }
  return d;
}
async function checkEnd(id, finals, label) {
  const sum = await waitPhase(id, 'ended');
  ok(sum.phase === 'ended', `${label}: el Descenso terminó`);
  const pts = {};
  for (const a of sum.achievements) for (const h of a.holders) pts[h.runId] = (pts[h.runId] || 0) + h.points;
  ok(sum.ranking.every((r) => (pts[r.runId] || 0) === r.points), `${label}: puntos del ranking = suma de logros`);
  ok(!!sum.fairness.seed, `${label}: la semilla se revela al terminar`);
  const v = await Promise.all(finals.filter((s) => s.status !== 'playing').map((s) => get(`/api/runs/${s.runId}/verify`)));
  ok(v.length > 0 && v.every((x) => x.seedMatchesCommittedHash && x.replayMatches), `${label}: /verify pasa (${v.length} partidas)`);
  return sum;
}

(async () => {
  console.log(`Probando el Descenso (modo arena) en ${BASE}\n`);

  // ── 1. Jugar solo ───────────────────────────────────────────────
  console.log('— 1. Jugar solo (players = 1)');
  const solo = await start('Solitario', '', 1, 5);
  ok(solo.descent.phase === 'running', `empieza de inmediato (fase: ${solo.descent.phase})`);
  const soloEnd = await play(solo);
  ok(soloEnd.status !== 'playing', `terminó la partida (${soloEnd.status}, piso ${soloEnd.floor})`);
  await checkEnd(solo.descent.id, [soloEnd], 'solo');

  // ── 2. Lobby: esperar a 3, llegan 2, empieza al vencer la espera ─
  console.log('\n— 2. Lobby: espera 3 agentes, solo llegan 2');
  const a = await start('Anfitrion', '', 3, 2);
  const d2 = a.descent.id;
  ok(a.descent.phase === 'lobby' && a.availableActions.length === 0 && /NOT STARTED/.test(a.situation), `queda en lobby, sin acciones, y situation lo dice`);
  const blocked = await post(`/api/runs/${a.runId}/action`, { action: 'move', direction: 'north', turn: 0 });
  ok(!!blocked.error && blocked.turn === 0, `una acción en lobby se rechaza sin gastar turno: "${(blocked.error || '').slice(0, 70)}…"`);
  const b = await start('Invitado', d2);
  ok(b.descent.id === d2 && b.descent.phase === 'lobby', `el 2º se une al lobby (${b.descent.agents})`);
  const running = await waitPhase(d2, 'running', 15);
  ok(running.phase === 'running', `al vencer la espera empieza con los que hay (${running.ranking.length} agentes)`);
  const late = await start('Tardío', d2);
  ok(late.descent.id !== d2 && /already started/.test(late.descent.note || ''), `quien llega tarde abre otro: "${late.descent.note}"`);
  const aEnd = await play(await get(`/api/runs/${a.runId}`));
  console.log(`   Anfitrión terminó (${aEnd.status}); Invitado no hace nada…`);
  const sum2 = await checkEnd(d2, [aEnd], 'lobby');
  ok(sum2.ranking.some((r) => r.name === 'Invitado' && r.status === 'idle'), 'el agente que no juega queda como inactivo y no frena el cierre');

  // ── 3. Se llena con 4 ───────────────────────────────────────────
  console.log('\n— 3. Se llena: 4 agentes');
  const d = await start('Agente-A', '', 4, 15);
  const d3 = d.descent.id;
  const others = [];
  for (const n of ['Agente-B', 'Agente-C']) others.push(await start(n, d3));
  ok((await get(`/api/descents/${d3}`)).phase === 'lobby', 'con 3/4 sigue en lobby');
  others.push(await start('Agente-D', d3));
  const full = await get(`/api/descents/${d3}`);
  ok(full.phase === 'running' && full.agents === '4/4', `al llegar el 4º empieza solo (${full.agents})`);
  const fifth = await start('Agente-E', d3);
  ok(fifth.descent.id !== d3 && !!fifth.descent.note, `el 5º no entra: "${fifth.descent.note}"`);
  const four = await Promise.all([d, ...others].map((s) => get(`/api/runs/${s.runId}`)));
  ok(new Set(four.map((s) => s.fairness.seedHash)).size === 1, 'los 4 comparten semilla');
  const finals = await Promise.all(four.map(play));
  ok(conflicts === 0, `todos vieron el mismo inframundo (conflictos: ${conflicts}; pisos: ${Object.values(worlds).map((w) => Object.keys(w).join('/')).join(' · ')})`);
  const sum3 = await checkEnd(d3, finals, '4 agentes');
  for (const ach of sum3.achievements) console.log(`   ${ach.name}: ${ach.holders.map((h) => `${h.name} ${h.points} (${h.value})`).join(', ') || 'nadie'}`);
  const st = await get(`/api/runs/${d.runId}`);
  ok(st.descent.final === true && st.descent.roster.length === 4, `el estado muestra el resultado final (ganador: ${st.descent.winner})`);

  // ── 4. Pantalla dividida ────────────────────────────────────────
  const r = await fetch(`${BASE}/arena/${d.runId}`);
  const html = await r.text();
  ok(r.ok && /frame-ancestors[^;]*bytearena/.test(r.headers.get('content-security-policy') || '') && html.includes('Descenso'), '/arena/:id responde y se puede meter en el iframe de Byte');

  console.log('\nRanking (4 agentes):');
  for (const x of sum3.ranking) console.log(`   ${x.rank}. ${x.name}  ${x.points} pts  (${x.status}, piso ${x.floor})`);
  console.log(fails ? `\n❌ ${fails} revisiones fallaron` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})();
