// Los 41 objetos de Mictlán.
// hp se cuenta en MEDIOS corazones (2 = 1 corazón), como en Isaac.
// `apply` corre una sola vez al recoger el objeto. Los efectos pasivos se
// revisan en engine.js con hasItem(run, id).
//
// pools: dónde puede salir -> treasure (sala de tesoro), boss (lo suelta el jefe),
//        shop (tienda), pact (Altar Negro, después de un jefe)

const ITEMS = [
  // ───────────── VIDA ─────────────
  {
    id: 'corazon_de_maiz', name: 'Corn Heart', emoji: '🌽', category: 'health',
    pools: ['treasure', 'boss', 'shop'],
    description: '+1 max heart and heals 1 heart.',
    apply: (r) => { r.player.maxHp += 2; heal(r, 2); },
  },
  {
    id: 'pan_de_muerto', name: 'Pan de Muerto', emoji: '🍞', category: 'health',
    pools: ['treasure', 'boss', 'shop'],
    description: '+1 max heart and fully heals you.',
    apply: (r) => { r.player.maxHp += 2; r.player.hp = r.player.maxHp; },
  },
  {
    id: 'cempasuchil', name: 'Cempasúchil', emoji: '🌼', category: 'health',
    pools: ['treasure', 'shop'],
    description: 'Every time you go down to a new floor, you heal 2 hearts.',
    apply: () => {},
  },
  {
    id: 'copal', name: 'Copal', emoji: '🔥', category: 'health',
    pools: ['treasure', 'shop', 'boss'],
    description: '+2 tonalli shield hearts. The shield is lost before your real hearts.',
    apply: (r) => { r.player.shield += 4; },
  },
  {
    id: 'atole', name: 'Hot Atole', emoji: '☕', category: 'health',
    pools: ['treasure', 'shop'],
    description: 'You heal half a heart every time you clear a combat room.',
    apply: () => {},
  },
  {
    id: 'pulque', name: 'Cup of Pulque', emoji: '🥛', category: 'health',
    pools: ['treasure', 'boss'],
    description: '+2 max hearts (filled), but -1 damage.',
    apply: (r) => { r.player.maxHp += 4; heal(r, 4); r.player.damage = Math.max(1, r.player.damage - 1); },
  },
  {
    id: 'mezcal', name: 'Mezcal', emoji: '🍶', category: 'health',
    pools: ['treasure', 'pact'],
    description: 'Fully heals you and +2 damage, but each of your hits has a 15% chance to miss.',
    apply: (r) => { r.player.hp = r.player.maxHp; r.player.damage += 2; },
  },
  {
    id: 'corazon_de_jade', name: 'Jade Heart', emoji: '💚', category: 'health',
    pools: ['boss', 'pact'],
    description: 'Extra life: the first time you would die, you come back with 2 hearts.',
    apply: () => {},
  },
  {
    id: 'chocolate', name: 'Cacao Chocolate', emoji: '🍫', category: 'health',
    pools: ['treasure', 'shop'],
    description: '+1 max heart and +1 offering.',
    apply: (r) => { r.player.maxHp += 2; heal(r, 2); r.player.offerings += 1; },
  },
  {
    id: 'hueso_ancestro', name: 'Ancestor Bone', emoji: '🦴', category: 'health',
    pools: ['treasure', 'boss'],
    description: 'Each enemy you kill has a 30% chance to heal you half a heart.',
    apply: () => {},
  },

  // ───────────── DAÑO ─────────────
  {
    id: 'macuahuitl', name: 'Macuahuitl', emoji: '🗡️', category: 'damage',
    pools: ['treasure', 'boss', 'pact'],
    description: '+2 damage.',
    apply: (r) => { r.player.damage += 2; },
  },
  {
    id: 'atlatl', name: 'Átlatl', emoji: '🏹', category: 'damage',
    pools: ['treasure', 'boss', 'pact'],
    description: '+1 hit per attack (you strike once more), but -1 damage per hit.',
    apply: (r) => { r.player.hits += 1; r.player.damage = Math.max(1, r.player.damage - 1); },
  },
  {
    id: 'punta_obsidiana', name: 'Obsidian Point', emoji: '🔪', category: 'damage',
    pools: ['treasure', 'shop', 'boss'],
    description: '+1 damage and +15% crit chance (crits deal double).',
    apply: (r) => { r.player.damage += 1; r.player.critChance += 0.15; },
  },
  {
    id: 'flecha_mixcoatl', name: 'Mixcóatl Arrow', emoji: '➶', category: 'damage',
    pools: ['treasure', 'boss'],
    description: 'Piercing: each hit also deals half its damage to another living enemy.',
    apply: () => {},
  },
  {
    id: 'chile_habanero', name: 'Chile Habanero', emoji: '🌶️', category: 'damage',
    pools: ['treasure', 'shop'],
    description: 'Your hits burn the target: it takes 2 damage at the end of the next 2 turns.',
    apply: () => {},
  },
  {
    id: 'espejo_humeante', name: 'Smoking Mirror', emoji: '🪞', category: 'damage',
    pools: ['treasure', 'boss'],
    description: 'While you defend, each enemy that attacks you takes 4 damage back.',
    apply: () => {},
  },
  {
    id: 'diente_jaguar', name: 'Jaguar Tooth', emoji: '🦷', category: 'damage',
    pools: ['treasure', 'shop', 'boss'],
    description: 'Your hits deal +50% damage to bosses.',
    apply: () => {},
  },
  {
    id: 'garra_aguila', name: 'Eagle Claw', emoji: '🦅', category: 'damage',
    pools: ['treasure', 'boss'],
    description: 'Your first attack in each fight deals triple damage.',
    apply: () => {},
  },
  {
    id: 'sangre_huitzilopochtli', name: 'Blood of Huitzilopochtli', emoji: '🩸', category: 'damage',
    pools: ['pact', 'boss'],
    description: 'Fury: +1 damage for each heart you are missing.',
    apply: () => {},
  },
  {
    id: 'chimalli', name: 'Chimalli', emoji: '🛡️', category: 'damage',
    pools: ['treasure', 'shop'],
    description: 'Shield: when you defend you take no damage at all, not even from heavy strikes.',
    apply: () => {},
  },

  // ───────────── ROGUELIKE / UTILIDAD ─────────────
  {
    id: 'xoloitzcuintle', name: 'Xoloitzcuintle', emoji: '🐕', category: 'utility',
    pools: ['treasure', 'pact'],
    description: 'Your xolo guides you: reveals the whole map (every room and its type) on this floor and all the next ones.',
    apply: (r) => { revealFloor(r, 'all'); },
  },
  {
    id: 'collar_xolo', name: 'Xolo Collar', emoji: '📿', category: 'utility',
    pools: ['treasure', 'shop'],
    description: 'Reveals where the boss room is on this floor and all the next ones.',
    apply: (r) => { revealFloor(r, 'boss'); },
  },
  {
    id: 'bolsa_cacao', name: 'Cacao Pouch', emoji: '💰', category: 'utility',
    pools: ['treasure', 'boss'],
    description: '+15 jade now, and each enemy you kill drops 1 extra jade.',
    apply: (r) => { r.player.jade += 15; },
  },
  {
    id: 'sonaja', name: 'Shaman Rattle', emoji: '🪇', category: 'utility',
    pools: ['treasure', 'shop'],
    description: 'Fleeing a fight always works and costs no health.',
    apply: () => {},
  },
  {
    id: 'mascara_calavera', name: 'Skull Mask', emoji: '💀', category: 'utility',
    pools: ['treasure', 'boss'],
    description: 'Fear: each enemy has a 20% chance to freeze and lose its turn.',
    apply: () => {},
  },
  {
    id: 'pluma_quetzal', name: 'Quetzal Feather', emoji: '🪶', category: 'utility',
    pools: ['treasure', 'shop'],
    description: 'Luck: combat rooms drop loot much more often.',
    apply: () => {},
  },
  {
    id: 'ojo_tecolote', name: 'Owl Eye', emoji: '🦉', category: 'utility',
    pools: ['treasure', 'shop'],
    description: 'The owl sees far: reveals the shop, treasure, tomb and boss on this floor and all the next ones.',
    apply: (r) => { revealFloor(r, 'special'); },
  },
  {
    id: 'corazon_ofrendado', name: 'Offered Heart', emoji: '🫀', category: 'utility',
    pools: ['treasure', 'shop'],
    description: 'Mictlantecuhtli wants you: a pact always appears after every boss.',
    apply: () => {},
  },
  {
    id: 'ofrenda_familiar', name: 'Family Ofrenda', emoji: '🕯️', category: 'utility',
    pools: ['treasure', 'shop'],
    description: '+2 offerings, and each offering heals 1 extra heart.',
    apply: (r) => { r.player.offerings += 2; },
  },
  {
    id: 'huehuetl', name: 'Huēhuētl (war drum)', emoji: '🥁', category: 'utility',
    pools: ['treasure', 'boss'],
    description: 'War drum: when a fight starts, every enemy takes 3 damage.',
    apply: () => {},
  },
  {
    id: 'corona_mictlantecuhtli', name: 'Crown of Mictlantecuhtli', emoji: '👑', category: 'utility',
    pools: ['pact'], pactCost: 4,
    description: 'The lord of the dead favors you: +2 damage, +1 hit and +10% crit chance.',
    apply: (r) => { r.player.damage += 2; r.player.hits += 1; r.player.critChance += 0.1; },
  },

  // ───────────── PACTOS (solo salen en el Altar Negro) ─────────────
  // pactCost = corazones máximos que cuesta en un altar de sangre, en MEDIOS corazones (2 = 1 ❤). Sin pactCost = 2.
  {
    id: 'tecpatl', name: 'Tecpatl', emoji: '🪨', category: 'damage',
    pools: ['pact'], pactCost: 4,
    description: 'The flint knife of sacrifice: +3 damage.',
    apply: (r) => { r.player.damage += 3; },
  },
  {
    id: 'mascara_xipe', name: 'Mask of Xipe Tótec', emoji: '🎭', category: 'health',
    pools: ['pact'], pactCost: 4,
    description: 'Each enemy you kill heals you half a heart.',
    apply: () => {},
  },
  {
    id: 'pluma_quetzalcoatl', name: 'Quetzalcóatl Feather', emoji: '🐉', category: 'damage',
    pools: ['pact'], pactCost: 4,
    description: '+1 hit per attack, with no damage loss.',
    apply: (r) => { r.player.hits += 1; },
  },
  {
    id: 'luna_coyolxauhqui', name: 'Coyolxauhqui Moon', emoji: '🌙', category: 'damage',
    pools: ['pact'],
    description: '+25% crit chance.',
    apply: (r) => { r.player.critChance += 0.25; },
  },
  {
    id: 'lagrima_tlaloc', name: 'Tear of Tláloc', emoji: '🌧️', category: 'health',
    pools: ['pact'],
    description: 'Every time you defend, you heal half a heart.',
    apply: () => {},
  },
  {
    id: 'tzompantli', name: 'Tzompantli', emoji: '🗿', category: 'damage',
    pools: ['pact'],
    description: 'Every 5 enemies you kill, +1 permanent damage.',
    apply: () => {},
  },
  {
    id: 'aliento_ehecatl', name: 'Breath of Ehécatl', emoji: '🌬️', category: 'utility',
    pools: ['pact'],
    description: 'When each fight starts, the enemies lose their first turn.',
    apply: () => {},
  },
  {
    id: 'humo_copal_negro', name: 'Black Copal Smoke', emoji: '🌫️', category: 'utility',
    pools: ['pact'], pactCost: 4,
    description: '30% chance to dodge each enemy attack.',
    apply: () => {},
  },
  {
    id: 'piel_ocelote', name: 'Ocelot Pelt', emoji: '🐾', category: 'health',
    pools: ['pact'],
    description: 'Every time you go down to a new floor, you gain 2 shield hearts.',
    apply: () => {},
  },
  {
    id: 'velo_mictecacihuatl', name: 'Veil of Mictecacíhuatl', emoji: '🖤', category: 'health',
    pools: ['pact'],
    description: 'Heavy strikes hit you like normal strikes.',
    apply: () => {},
  },
];

const BY_ID = Object.fromEntries(ITEMS.map((i) => [i.id, i]));

// helpers que algunos objetos necesitan (se inyectan desde engine para evitar ciclos)
let heal = () => {};
let revealFloor = () => {};
let revealAdjacent = () => {};
function bindHelpers(h) { heal = h.heal; revealFloor = h.revealFloor; revealAdjacent = h.revealAdjacent; }

function publicItem(id) {
  const i = BY_ID[id];
  if (!i) return null;
  return { id: i.id, name: i.name, emoji: i.emoji, category: i.category, effect: i.description };
}

module.exports = { ITEMS, BY_ID, bindHelpers, publicItem };
