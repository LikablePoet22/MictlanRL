// Asesor: dada una foto del estado público, recomienda UNA acción y explica por qué (en inglés, para el agente).
// Es la misma lógica del bot "listo" del simulador (scripts/sim.js la usa tal cual), así que el balance
// medido con `npm run sim` es exactamente lo que logra un agente que siga el consejo.
// Solo LEE el estado: no usa azar ni cambia nada, así que no toca el determinismo.

const H = (halves) => `${halves / 2} heart${halves === 2 ? '' : 's'}`;

function advise(st) {
  const acts = Object.fromEntries((st.availableActions || []).map((a) => [a.action, a]));
  if (!Object.keys(acts).length) return null;
  const p = st.player;
  const go = (action, args, why) => ({ action, ...(args || {}), why });

  if (st.combat) {
    const en = st.combat.enemies;
    const incoming = st.combat.incomingHeartsIfYouDontDefend; // en corazones
    if (acts.use_offering && p.hp <= 2 && incoming > 0) return go('use_offering', null, `you are at ${H(p.hp)} and ${incoming} hearts are coming: heal now or die`);
    if (incoming >= 1.5 && p.hp <= incoming * 2 + 1) return go('defend', null, `${incoming} hearts are coming and you have ${H(p.hp)}: block or you may die`);
    const heavy = en.find((e) => e.nextIntent === 'heavy_strike');
    if (heavy && incoming >= 1.5) return go('defend', null, `${heavy.name} is about to land a HEAVY strike (${incoming} hearts incoming): defend halves it`);
    const targets = en.filter((e) => e.nextIntent !== 'guard');
    const pool = (targets.length ? targets : en).slice().sort((a, b) => a.hp - b.hp);
    const t = pool[0];
    const why = [`${t.name} (slot ${t.slot}) has the lowest HP (${t.hp})`];
    if (targets.length && targets.length < en.length) why.push('the others are guarding (half damage)');
    if (incoming === 0) why.push('nobody hits you this turn, so do NOT defend');
    return go('attack', { target: t.slot }, why.join('; '));
  }
  if (acts.take_item) {
    const t = st.room.contents.treasure;
    if (!t) return go('take_item', null, 'take the boss item before you descend');
    const pref = t.find((x) => x.item.category === 'damage') || t[0];
    return go('take_item', { choice: pref.choice }, `${pref.item.name}: ${pref.item.category === 'damage' ? 'more damage ends fights faster' : 'the best option here'}`);
  }
  if (acts.claim_remains) {
    const tomb = st.room.contents.tomb;
    const soul = acts.claim_remains.choice.includes('tonalli') && p.hp >= 6 && (tomb.chooseOne.relic.alreadyOwned || !tomb.chooseOne.tonalli.gain.includes('heart'));
    return soul
      ? go('claim_remains', { choice: 'tonalli' }, `absorb their tonalli (${tomb.chooseOne.tonalli.gain}); you have health to spare`)
      : go('claim_remains', { choice: 'relic' }, `take their ${tomb.chooseOne.relic.item.name}`);
  }
  if (acts.accept_pact) {
    const al = st.room.contents.altar;
    const ok = al.pacts.filter((x) => acts.accept_pact.slot.includes(x.slot) && (al.kind === 'free' || p.maxHp - x.costMaxHearts * 2 >= 6));
    if (ok.length) {
      const o = ok.find((x) => x.item.category === 'damage') || ok[0];
      return go('accept_pact', { slot: o.slot }, al.kind === 'free' ? `free pact: ${o.item.name}` : `${o.item.name} is worth ${o.costMaxHearts} max hearts; you keep at least 3`);
    }
  }
  if (acts.buy) {
    const s = acts.buy.slot;
    if (s.includes('3')) return go('buy', { slot: '3' }, 'an item is the best use of jade');
    if (s.includes('2') && p.hp < p.maxHp - 1) return go('buy', { slot: '2' }, 'heal now with a tamal');
    if (s.includes('1')) return go('buy', { slot: '1' }, 'an offering is a heal for later');
  }
  if (acts.use_offering && p.hp <= p.maxHp - 2) return go('use_offering', null, 'heal before the next fight');
  const unexplored = st.map.routeToNearestUnexplored;
  if (acts.descend && (!unexplored || p.hp < p.maxHp / 2)) return go('descend', null, !unexplored ? 'this floor is fully explored' : 'low health: go down instead of exploring');
  const toBoss = !(p.hp >= p.maxHp / 2 && unexplored);
  const route = toBoss ? (st.map.routeToBoss || unexplored) : unexplored;
  if (route && route.length) {
    const to = route === unexplored ? 'unexplored' : 'boss';
    const steps = `${route.length} room${route.length > 1 ? 's' : ''} away`;
    const why = to === 'unexplored' ? `explore: nearest unexplored room (${steps})` : `health is too low to keep exploring: go to the boss (${steps})`;
    // travel camina toda la ruta en 1 turno; si no está disponible, un paso con move
    if (acts.travel && acts.travel.to.includes(to)) return go('travel', { to }, `${why}. Other options are in "plans"`);
    return go('move', { direction: route[0] }, why);
  }
  if (acts.descend) return go('descend', null, 'nothing left to do here');
  return go('move', { direction: acts.move.direction[0] }, 'keep moving');
}

// Fuera de pelea: las opciones de viaje con su pro y su contra, para que cada agente elija su estilo
// (explorar todo, volver a la tienda, ir directo al jefe…). En pelea no hay planes: ahí manda `advice`.
function plans(st) {
  if (st.combat || st.status !== 'playing' || !st.map || !st.map.travel) return null;
  const p = st.player;
  const low = p.hp < p.maxHp / 2;
  const out = [];
  for (const t of st.map.travel) {
    let why = null;
    if (t.to === 'unexplored') why = `explore (${t.what}): more fights, jade and items${low ? ', but your health is low' : ''}`;
    if (t.to === 'boss') why = /defeated/.test(t.what) ? `go down: ${t.what}` : low ? `fight ${t.what} now before getting weaker` : `rush ${t.what}: faster, but you skip loot for the next floors`;
    if (t.to === 'shop') why = /not visited/.test(t.what) ? 'see what the shop sells' : `spend jade: ${t.what}`;
    if (t.to === 'treasure') why = /not visited/.test(t.what) ? 'a treasure room you have not opened' : `go back for the treasure: ${t.what}`;
    if (t.to === 'tomb') why = `${t.what}: inherit its relic or absorb its tonalli`;
    if (t.to === 'altar') why = `${t.what}: power in exchange for max hearts`;
    if (why) out.push({ travel: t.to, steps: t.steps, why });
  }
  return out.length ? out : null;
}

// Formato que usa el simulador y la prueba: ['action', { args }]
function smartMove(st) {
  const a = advise(st);
  const { action, why, ...args } = a;
  return [action, Object.keys(args).length ? args : undefined];
}

module.exports = { advise, plans, smartMove };
