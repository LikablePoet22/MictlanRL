// Simula miles de partidas con un bot "listo" y uno "al azar" para balancear.
// Uso: node scripts/sim.js [n]
const crypto = require('crypto');
const { createRun, applyAction, toState } = require('../src/engine');

function smartMove(st) {
  const acts = Object.fromEntries(st.availableActions.map((a) => [a.action, a]));
  const p = st.player;
  if (st.combat) {
    const en = st.combat.enemies;
    const incoming = st.combat.incomingHeartsIfYouDontDefend;
    if (acts.use_offering && p.hp <= 2 && incoming > 0) return ['use_offering'];
    if (incoming >= 1.5 && p.hp <= incoming * 2 + 1) return ['defend'];
    if (en.some((e) => e.nextIntent === 'heavy_strike') && incoming >= 1.5) return ['defend'];
    const targets = en.filter((e) => e.nextIntent !== 'guard');
    const pool = targets.length ? targets : en;
    pool.sort((a, b) => a.hp - b.hp);
    return ['attack', { target: pool[0].slot }];
  }
  if (acts.take_item) {
    const t = st.room.contents.treasure;
    if (!t) return ['take_item'];
    const pref = t.find((x) => x.item.category === 'damage') || t[0];
    return ['take_item', { choice: pref.choice }];
  }
  if (acts.claim_remains) {
    const tomb = st.room.contents.tomb;
    const wantSoul = acts.claim_remains.choice.includes('tonalli') && p.hp >= 6 && (tomb.chooseOne.relic.alreadyOwned || !tomb.chooseOne.tonalli.gain.includes('corazón'));
    return ['claim_remains', { choice: wantSoul ? 'tonalli' : 'relic' }];
  }
  if (acts.accept_pact) {
    const al = st.room.contents.altar;
    const ok = al.pacts.filter((x) => acts.accept_pact.slot.includes(x.slot) && (al.kind === 'free' || p.maxHp - x.costMaxHearts * 2 >= 6));
    if (ok.length) return ['accept_pact', { slot: (ok.find((x) => x.item.category === 'damage') || ok[0]).slot }];
  }
  if (acts.buy) { const s = acts.buy.slot; if (s.includes('3')) return ['buy', { slot: '3' }]; if (s.includes('2') && p.hp < p.maxHp - 1) return ['buy', { slot: '2' }]; if (s.includes('1')) return ['buy', { slot: '1' }]; }
  if (acts.use_offering && p.hp <= p.maxHp - 2) return ['use_offering'];
  const unexplored = st.map.routeToNearestUnexplored;
  if (acts.descend && (!unexplored || p.hp < p.maxHp / 2)) return ['descend'];
  const route = (p.hp >= p.maxHp / 2 && unexplored) ? unexplored : (st.map.routeToBoss || unexplored);
  if (route && route.length) return ['move', { direction: route[0] }];
  if (acts.descend) return ['descend'];
  return ['move', { direction: acts.move.direction[0] }];
}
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
    if (r.status === 'dead') { floorDeath[r.floor] = (floorDeath[r.floor] || 0) + 1; const c = r.result.cause.replace(/ \(piso.*/, ''); causes[c] = (causes[c] || 0) + 1; if (r.items.length) graveyard.push({ callsign: r.callsign, floor: r.floor, item: r.items[r.items.length - 1], turn: r.turn, kind: r.result.deathKind }); }
  }
  console.log(`\n== bot ${name} (${n} partidas) ==`);
  console.log(`ganó ${(res.won / n * 100).toFixed(1)}%  murió ${(res.dead / n * 100).toFixed(1)}%  sin terminar ${res.playing}`);
  console.log('muertes por piso', floorDeath);
  console.log(`turnos prom ${(turns / n).toFixed(0)}  objetos prom ${(items / n).toFixed(1)}  score prom ${(score / n).toFixed(0)}`);
  console.log('causas top', Object.entries(causes).sort((a, b) => b[1] - a[1]).slice(0, 6));
}
}
