// HUD encima de la escena 3D: minimapa, corazones, stats, objetos, bitácora, Solana y botones (modo jugar).
const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const ICON = { start: '🏠', combat: '⚔️', treasure: '👑', shop: '💰', grave: '🪦', altar: '🌑', boss: '💀', unexplored: '' };
const TITLE = { start: 'Entrada', combat: 'Cuarto de pelea', treasure: 'Sala del tesoro', shop: 'La tienda', grave: 'La tumba', altar: 'El Altar Negro', boss: 'Cuarto del jefe' };

let heartId = 0;
function heartSvg(fill, color) {
  const id = 'h' + heartId++;
  const w = fill === 'full' ? 100 : fill === 'half' ? 50 : 0;
  return `<svg class="heart" viewBox="0 0 26 24"><defs><clipPath id="${id}"><rect width="${26 * w / 100}" height="24"/></clipPath></defs>
    <path d="M13 22 3 12a5.5 5.5 0 0 1 10-7.5A5.5 5.5 0 0 1 23 12Z" fill="#2b2136" stroke="#4a3b60" stroke-width="1.2"/>
    <path d="M13 22 3 12a5.5 5.5 0 0 1 10-7.5A5.5 5.5 0 0 1 23 12Z" fill="${color}" clip-path="url(#${id})"/></svg>`;
}
export function setHearts(hp, maxHp, shieldHalves, hit = false) {
  let h = '';
  for (let i = 0; i < maxHp; i += 2) h += heartSvg(hp >= i + 2 ? 'full' : hp === i + 1 ? 'half' : 'empty', '#e5383b');
  for (let i = 0; i < shieldHalves; i += 2) h += heartSvg(shieldHalves >= i + 2 ? 'full' : 'half', '#5aa9ff');
  const el = $('hearts');
  el.innerHTML = h;
  if (hit) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }
}

function mapHtml(m) {
  const rooms = m.rooms;
  if (!rooms.length) return '';
  const xs = rooms.map((r) => r.x), ys = rooms.map((r) => r.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const cols = maxX - minX + 1;
  const byPos = Object.fromEntries(rooms.map((r) => [`${r.x},${r.y}`, r]));
  let cells = '';
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
    const r = byPos[`${x},${y}`];
    if (!r) { cells += '<div class="cell"></div>'; continue; }
    const cls = ['cell', 'room', r.type, r.visited ? 'visited' : '', r.here ? 'here' : ''].join(' ');
    cells += `<div class="${cls}">${r.here ? '🧍' : ICON[r.type] || ''}</div>`;
  }
  const size = Math.min(30, Math.floor(190 / Math.max(cols, 3)));
  return `<div class="grid" style="grid-template-columns: repeat(${cols}, ${size}px)">${cells}</div>`;
}

// Objetos que hay en el cuarto, con lo que hace cada uno (en 3D solo se ve el emoji flotando).
function roomItemsHtml(s) {
  const c = s.room.contents || {};
  const rows = [];
  const row = (tag, it, extra = '') => rows.push(`<div class="ri"><span class="em">${it.emoji}</span><div><b>${tag ? `${esc(tag)} · ` : ''}${esc(it.name)}</b>${extra ? ` <span class="tag">${esc(extra)}</span>` : ''}<div class="fx">${esc(it.effect)}</div></div></div>`);
  if (c.treasure) c.treasure.forEach((t) => row(`opción ${t.choice}`, t.item, 'solo uno'));
  if (c.pedestal) row('botín del jefe', c.pedestal);
  if (c.shop) c.shop.filter((x) => !x.sold).forEach((x) => (typeof x.what === 'object' && x.what ? row(`slot ${x.slot}`, x.what, `${x.price} jade`) : rows.push(`<div class="ri"><span class="em">${x.slot === '1' ? '🕯️' : '🫔'}</span><div><b>slot ${x.slot} · ${esc(x.what)}</b> <span class="tag">${x.price} jade</span></div></div>`)));
  if (c.altar) c.altar.pacts.forEach((p) => row(`pacto ${p.slot}`, p.item, p.costMaxHearts ? `−${p.costMaxHearts} ❤ máx.` : 'gratis'));
  if (c.tomb) {
    row('reliquia', c.tomb.chooseOne.relic.item, c.tomb.chooseOne.relic.alreadyOwned || '');
    rows.push(`<div class="ri"><span class="em">🔥</span><div><b>tonalli de ${esc(c.tomb.fallenAgent)}</b> <span class="tag">−${c.tomb.chooseOne.tonalli.costHearts} ❤</span><div class="fx">${esc(c.tomb.chooseOne.tonalli.gain)} permanente (${esc(c.tomb.howTheyDied)}).</div></div></div>`);
  }
  return rows.length ? `<div class="here"><h3>En este cuarto</h3>${rows.join('')}</div>` : '';
}

export function render(s, o = {}) {
  $('floorname').innerHTML = `Piso ${s.floor}/${s.floorsTotal} · <b>${esc(s.floorName)}</b>`;
  $('chips').innerHTML = `<div class="chip">agente <b>${esc(s.callsign)}</b></div><div class="chip">turno <b>${s.turn}</b></div><div class="chip">bajas <b>${s.stats.kills}</b></div><div class="chip">puntos <b>${s.score}</b></div>`;
  $('map').innerHTML = `<h3>Mapa</h3>${mapHtml(s.map)}<div class="legend">${s.map.roomsVisited}/${s.map.roomsOnFloor} · ${s.map.bossRoomKnown ? '💀 jefe localizado' : 'jefe sin localizar'}</div>`;
  $('log').innerHTML = `${roomItemsHtml(s)}<h3>Lo que pasa</h3>${s.lastEvents.slice().reverse().map((e) => `<div class="ev">${esc(e.replace(/^\[t\d+\]\s*/, ''))}</div>`).join('')}`;
  const boss = s.combat && s.combat.enemies.some((e) => e.boss);
  $('title').innerHTML = `<span class="t">${s.combat ? (boss ? '¡JEFE!' : '¡Pelea!') : TITLE[s.room.type] || ''}</span>${s.combat ? `<span class="s">daño entrante si no defiende: ${s.combat.incomingHeartsIfYouDontDefend} ❤</span>` : ''}`;
  const p = s.player;
  setHearts(o.hp ?? p.hp, p.maxHp, o.shield ?? Math.round(parseFloat(p.shieldHearts) * 2));
  $('stats').innerHTML = `<div class="chip">🗡️ <b>${p.damage}</b></div><div class="chip">✖ <b>${p.hitsPerAttack}</b></div><div class="chip">🎯 <b>${p.critChancePercent}%</b></div><div class="chip">🕯️ <b>${p.offerings}</b></div><div class="chip jade">◆ <b>${p.jade}</b></div>${p.extraLife ? '<div class="chip">💚</div>' : ''}`;
  $('items').innerHTML = s.items.map((it) => `<div class="it" title="${esc(it.name)}: ${esc(it.effect)}">${it.emoji}</div>`).join('');
  const f = s.fairness || {};
  $('fair').innerHTML = `<h3>Azar verificable · Solana</h3>hash: <code>${esc((f.seedHash || '').slice(0, 16))}…</code> ${f.commitTx ? `<a href="${f.commitTx}" target="_blank">compromiso ↗</a>` : f.onchain ? 'escribiendo…' : 'Solana apagado'}${f.revealTx ? ` · <a href="${f.revealTx}" target="_blank">semilla ↗</a>` : ''}`;
}

export function overlay(s, mode) {
  const over = $('over');
  if (s.status === 'playing') { over.className = 'overlay'; return; }
  over.className = 'overlay on';
  over.innerHTML = `<div><div class="big ${s.status}">${s.status === 'won' ? '¡LIBRE!' : 'MUERTO'}</div>
    <p>${esc(s.result.cause)} · piso ${s.result.floorReached}</p><div class="score">${s.result.score} puntos</div>
    ${mode === 'play' ? '<p><button onclick="location.href=\'/\'" class="again">Jugar otra vez</button></p>' : ''}</div>`;
}

export function controls(s, act, err) {
  const el = $('controls');
  if (!el) return;
  if (s.status !== 'playing') { el.innerHTML = '<button data-a="home">Nueva partida</button>'; el.querySelector('button').onclick = () => { location.href = '/'; }; return; }
  const L = { north: '⬆️ norte', south: '⬇️ sur', east: '➡️ este', west: '⬅️ oeste' };
  const btns = [];
  for (const a of s.availableActions) {
    if (a.direction) a.direction.forEach((d) => btns.push([L[d], 'move', { direction: d }]));
    else if (a.target) a.target.forEach((t) => { const e = s.combat.enemies.find((x) => x.slot === t); btns.push([`🗡️ ${e ? e.name : t}`, 'attack', { target: t }]); });
    else if (a.action === 'accept_pact') a.slot.forEach((t) => { const p = s.room.contents.altar.pacts.find((x) => x.slot === t); btns.push([`🩸 ${p.item.emoji} ${p.item.name}${p.costMaxHearts ? ` (−${p.costMaxHearts}❤)` : ' (gratis)'}`, 'accept_pact', { slot: t }]); });
    else if (a.action === 'buy') a.slot.forEach((t) => btns.push([`💰 comprar ${t}`, 'buy', { slot: t }]));
    else if (a.action === 'take_item' && a.choice) a.choice.forEach((c) => { const t = s.room.contents.treasure.find((x) => x.choice === c); btns.push([`✋ ${t.item.emoji} ${t.item.name}`, 'take_item', { choice: c }]); });
    else if (a.action === 'claim_remains') a.choice.forEach((c) => btns.push([c === 'relic' ? '🪦 heredar reliquia' : '🔥 absorber tonalli', 'claim_remains', { choice: c }]));
    else btns.push([{ defend: '🛡️ defender', use_offering: '🕯️ ofrenda', flee: '🏃 huir', take_item: '✋ tomar', descend: '🕳️ bajar' }[a.action] || a.action, a.action, {}]);
  }
  el.innerHTML = btns.map((b, i) => `<button data-i="${i}">${esc(b[0])}</button>`).join('') + (err ? `<span class="err">${esc(err)}</span>` : '');
  el.querySelectorAll('button').forEach((b) => { const x = btns[+b.dataset.i]; b.onclick = () => act(x[1], x[2]); });
}
