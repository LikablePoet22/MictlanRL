// Simula miles de partidas con un bot "listo" y uno "al azar" para balancear.
// Uso: node scripts/sim.js [n]
const crypto = require('crypto');
const { createRun, applyAction, toState } = require('../src/engine');

// El bot "listo" es el mismo asesor que le da `advice` a los agentes (src/advisor.js).
const { smartMove } = require('../src/advisor');
function randomMove(st, rnd) {
  const a = st.availableActions[Math.floor(rnd() * st.availableActions.length)];
  const args = {};
  for (const k of ['target', 'direction', 'slot', 'choice']) if (a[k]) args[k] = a[k][Math.floor(rnd() * a[k].length)];
  return [a.action, args];
}

function play(policy, i, graveyard) {
  const run = createRun({ id: 'sim' + i, callsign: 'bot' + i, seed: crypto.randomBytes(16).toString('hex'), graveyard });
  let steps = 0;
  while (run.status === 'playing' && steps < 400) {
    const st = toState(run);
    const [a, args] = policy(st, Math.random);
    const r = applyAction(run, a, args || {});
    if (r.error) throw new Error(`${a} ${JSON.stringify(args)}: ${r.error}`);
    steps++;
  }
  return run;
}

module.exports = { smartMove, randomMove, play };
if (require.main === module) main();
function main() {
const n = +process.argv[2] || 2000;
for (const [name, pol] of [['listo', smartMove], ['azar', randomMove]]) {
  const res = { won: 0, dead: 0, playing: 0 }; const floorDeath = {}; let turns = 0, items = 0, score = 0;
  const graveyard = [];
  const causes = {};
  for (let i = 0; i < n; i++) {
    const r = play(pol, i, graveyard);
    res[r.status]++; turns += r.turn; items += r.items.length; score += (r.result ? r.result.score : 0);
    if (r.status === 'dead') { floorDeath[r.floor] = (floorDeath[r.floor] || 0) + 1; const c = r.result.cause.replace(/ \((floor|piso).*/, ''); causes[c] = (causes[c] || 0) + 1; if (r.items.length) graveyard.push({ callsign: r.callsign, floor: r.floor, item: r.items[r.items.length - 1], turn: r.turn, kind: r.result.deathKind }); }
  }
  console.log(`\n== bot ${name} (${n} partidas) ==`);
  console.log(`ganó ${(res.won / n * 100).toFixed(1)}%  murió ${(res.dead / n * 100).toFixed(1)}%  sin terminar ${res.playing}`);
  console.log('muertes por piso', floorDeath);
  console.log(`turnos prom ${(turns / n).toFixed(0)}  objetos prom ${(items / n).toFixed(1)}  score prom ${(score / n).toFixed(0)}`);
  console.log('causas top', Object.entries(causes).sort((a, b) => b[1] - a[1]).slice(0, 6));
}
}
