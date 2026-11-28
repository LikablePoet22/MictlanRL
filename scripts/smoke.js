// Prueba completa por HTTP: juega una partida entera contra el servidor como lo haría Byte.
// Uso: node scripts/smoke.js [url]   (por defecto http://localhost:3000)
const { smartMove } = require('./sim');
const BASE = process.argv[2] || 'http://localhost:3000';
const post = (p, b) => fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
(async () => {
  let s = await post('/api/runs', { callsign: 'smoke-bot' });
  const id = s.runId;
  console.log('partida', id, '→ mírala en', `${BASE}/watch/${id}`);
  let calls = 1;
  while (s.status === 'playing' && calls < 400) {
    const [action, args] = smartMove(s);
    s = await post(`/api/runs/${id}/action`, { action, turn: s.turn, ...(args || {}) });
    calls++;
    if (s.error) { console.log('ERROR', action, s.error); break; }
  }
  // un movimiento repetido (turno viejo) debe rechazarse con palabras
  const stale = await post(`/api/runs/${id}/action`, { action: 'defend', turn: 0 });
  console.log('turno viejo →', stale.error);
  console.log(`fin: ${s.status}, piso ${s.floor}, score ${s.score}, turnos ${s.turn}, llamadas ${calls}`);
  const size = JSON.stringify(s).length;
  console.log('tamaño del estado', size, 'bytes');
  // En un Descenso la semilla se revela cuando terminan todos sus agentes: espera hasta 2 min.
  let v;
  for (let i = 0; i < 120; i++) {
    v = await fetch(`${BASE}/api/runs/${id}/verify`).then((r) => r.json());
    if (!v.error) break;
    if (i === 0) console.log('esperando a que termine el Descenso para revelar la semilla…', s.descent ? s.descent.id : '');
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.log('verificación:', { semilla: v.seedMatchesCommittedHash, replay: v.replayMatches });
})();
