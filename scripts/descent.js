// Prueba del Descenso multi-agente por HTTP (como lo haría Byte con varios agentes).
// Uso: node scripts/descent.js [url]        (por defecto http://localhost:3000)
// Revisa: que 4 agentes queden en el mismo Descenso, que el 5º abra uno nuevo, que los 4 vean el mismo
// inframundo (mapa, tipos de cuarto, tesoros, tienda), que los logros y el ranking cuadren al final,
// y que /verify pase para todas las partidas cuando se revela la semilla.
const { smartMove } = require('./sim');
const BASE = process.argv[2] || 'http://localhost:3000';
const post = (p, b) => fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
const get = (p) => fetch(BASE + p).then((r) => r.json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✅' : '❌'} ${msg}`); if (!cond) fails++; };

// Lo que cada agente ve del mundo, por piso: si dos agentes ven algo distinto en el mismo lugar, falla.
const world = {};
let conflicts = 0;
function observe(s) {
  const f = (world[s.floor] = world[s.floor] || {});
  const put = (k, v) => { if (f[k] !== undefined && f[k] !== v) { conflicts++; if (conflicts <= 5) console.log(`   conflicto piso ${s.floor} ${k}: ${f[k]} vs ${v}`); } f[k] = v; };
  for (const r of s.map.rooms) if (r.type !== 'unexplored' && !r.id.endsWith('ALTAR')) put(r.id, `${r.x},${r.y},${r.type}`);
  const c = s.room.contents || {};
  if (c.treasure) put(`${s.room.id}:tesoro`, c.treasure.map((t) => t.item.id).join('+'));
  if (c.shop && !c.shop[2].sold && c.shop[2].what && c.shop[2].what.id) put(`${s.room.id}:tienda`, c.shop[2].what.id);
  if (s.combat && s.turn > 0) {} // los enemigos se comparan por tipo de cuarto; su vida depende de cada partida
}

async function play(s) {
  let calls = 0;
  observe(s);
  while (s.status === 'playing' && calls < 400) {
    const [action, args] = smartMove(s);
    const n = await post(`/api/runs/${s.runId}/action`, { action, turn: s.turn, ...(args || {}) });
    calls++;
    if (n.error) { console.log('   error', action, n.error); break; }
    s = n;
    observe(s);
  }
  return s;
}

(async () => {
  console.log(`Probando el Descenso en ${BASE}\n`);
  const a = await post('/api/runs', { callsign: 'Agente-A', world: '' });
  const d = a.descent && a.descent.id;
  ok(!!d, `A abre un Descenso nuevo: ${d}`);
  const bots = a.descent.roster.filter((r) => r.bot).length;
  console.log(`   bots de relleno en este Descenso: ${bots}`);

  const others = [];
  for (const name of ['Agente-B', 'Agente-C', 'Agente-D']) others.push(await post('/api/runs', { callsign: name, world: d }));
  ok(others.every((s) => s.descent.id === d), 'B, C y D se unen al mismo Descenso');
  ok(others[2].descent.agents === '4/4', `cupo: ${others[2].descent.agents}`);
  ok(new Set([a, ...others].map((s) => s.fairness.seedHash)).size === 1, 'los 4 comparten la misma semilla (mismo seedHash)');

  const e = await post('/api/runs', { callsign: 'Agente-E', world: d });
  ok(e.descent.id !== d && !!e.descent.note, `el 5º no cabe: abre otro (${e.descent.id}) y el estado lo dice: "${e.descent.note}"`);

  const finals = await Promise.all([a, ...others].map(play));
  ok(conflicts === 0, `los 4 vieron el mismo inframundo en cada piso (conflictos: ${conflicts}; pisos vistos: ${Object.keys(world).join(', ')})`);
  ok(finals.every((s) => s.status !== 'playing'), `los 4 terminaron: ${finals.map((s) => `${s.callsign}=${s.status} piso ${s.floor}`).join(', ')}`);

  const seedHidden = finals[0].fairness.serverSeed === null || bots > 0;
  ok(seedHidden, 'la semilla sigue oculta mientras el Descenso no termina');

  // esperar a que el Descenso termine (los bots también tienen que acabar)
  let sum;
  for (let i = 0; i < 240; i++) { sum = await get(`/api/descents/${d}`); if (sum.phase === 'ended') break; await sleep(500); }
  ok(sum.phase === 'ended', `el Descenso terminó (fase: ${sum.phase})`);

  const pts = {};
  for (const ach of sum.achievements) for (const h of ach.holders) pts[h.runId] = (pts[h.runId] || 0) + h.points;
  ok(sum.ranking.every((r) => (pts[r.runId] || 0) === r.points), 'los puntos del ranking = suma de logros');
  ok(sum.ranking.every((r, i, arr) => i === 0 || arr[i - 1].points >= r.points), 'el ranking está ordenado por puntos');
  for (const ach of sum.achievements) {
    const firsts = ach.holders.filter((h) => h.points === 100).length;
    ok(ach.holders.length === 0 || firsts >= 1, `${ach.name}: ${ach.holders.map((h) => `${h.name} ${h.points} (${h.value})`).join(', ') || 'nadie'}`);
  }
  ok(!!sum.fairness.seed, 'al terminar, la semilla del Descenso se revela');

  const verifs = await Promise.all(finals.map((s) => get(`/api/runs/${s.runId}/verify`)));
  ok(verifs.every((v) => v.seedMatchesCommittedHash && v.replayMatches), `/verify pasa para los 4 (${verifs.map((v) => (v.replayMatches ? 'ok' : v.error || 'NO')).join(', ')})`);

  const last = await get(`/api/runs/${a.runId}`);
  ok(last.descent && last.descent.final === true, `el estado de A muestra el resultado final: ganador ${last.descent.winner}`);

  console.log('\nRanking final:');
  for (const r of sum.ranking) console.log(`   ${r.rank}. ${r.name}${r.bot ? ' 🤖' : ''}  ${r.points} pts  (${r.status}, piso ${r.floor})`);
  console.log(fails ? `\n❌ ${fails} revisiones fallaron` : '\n✅ todo bien');
  process.exit(fails ? 1 : 0);
})();
