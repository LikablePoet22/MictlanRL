// Muestra una partida completa del bot, turno por turno. Uso: node scripts/trace.js [semilla]
const { createRun, applyAction, toState } = require('../src/engine');
const { smartMove } = require('./sim');
const run = createRun({ id: 'trace', callsign: 'byte', seed: process.argv[2] || 'demo', graveyard: [] });
let seen = run.events.length;
console.log(run.events.join('\n'));
while (run.status === 'playing') {
  const [a, args] = smartMove(toState(run));
  applyAction(run, a, args || {});
  console.log(`\n> ${a} ${args ? JSON.stringify(args) : ''}   ❤ ${run.player.hp / 2}/${run.player.maxHp / 2}`);
  const ev = run.events.filter((e) => e.startsWith(`[t${run.turn}]`));
  console.log('  ' + ev.join('\n  '));
}
console.log(`\nRESULTADO: ${run.status}, score ${run.result.score}, turnos ${run.turn}`);
