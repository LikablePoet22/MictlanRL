// Los 30 objetos de Mictlán.
// hp se cuenta en MEDIOS corazones (2 = 1 corazón), como en Isaac.
// `apply` corre una sola vez al recoger el objeto. Los efectos pasivos se
// revisan en engine.js con hasItem(run, id).
//
// pools: dónde puede salir -> treasure (sala de tesoro), boss (lo suelta el jefe),
//        shop (tienda), pact (altar de pacto)

const ITEMS = [
  // ───────────── VIDA ─────────────
  {
    id: 'corazon_de_maiz', name: 'Corazón de Maíz', emoji: '🌽', category: 'health',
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
    description: 'Each time you go down to a new floor, heal 2 hearts.',
    apply: () => {},
  },
  {
    id: 'copal', name: 'Copal', emoji: '🔥', category: 'health',
    pools: ['treasure', 'shop', 'boss'],
    description: '+2 tonalli shield hearts. Shield is lost before your real hearts.',
    apply: (r) => { r.player.shield += 4; },
  },
  {
    id: 'atole', name: 'Atole Caliente', emoji: '☕', category: 'health',
    pools: ['treasure', 'shop'],
    description: 'Heal half a heart every time you clear a combat room.',
    apply: () => {},
  },
  {
    id: 'pulque', name: 'Vaso de Pulque', emoji: '🥛', category: 'health',
    pools: ['treasure', 'boss'],
    description: '+2 max hearts (filled) but -1 damage.',
    apply: (r) => { r.player.maxHp += 4; heal(r, 4); r.player.damage = Math.max(1, r.player.damage - 1); },
  },
  {
    id: 'mezcal', name: 'Mezcal', emoji: '🍶', category: 'health',
    pools: ['treasure', 'pact'],
    description: 'Full heal and +2 damage, but each of your hits has a 15% chance to miss.',
    apply: (r) => { r.player.hp = r.player.maxHp; r.player.damage += 2; },
  },
  {
    id: 'corazon_de_jade', name: 'Corazón de Jade', emoji: '💚', category: 'health',
    pools: ['boss', 'pact'],
    description: 'Extra life: the first time you would die, you come back with 2 hearts.',
    apply: () => {},
  },
  {
    id: 'chocolate', name: 'Chocolate de Cacao', emoji: '🍫', category: 'health',
    pools: ['treasure', 'shop'],
    description: '+1 max heart and +1 offering.',
    apply: (r) => { r.player.maxHp += 2; heal(r, 2); r.player.offerings += 1; },
  },
  {
    id: 'hueso_ancestro', name: 'Hueso de Ancestro', emoji: '🦴', category: 'health',
    pools: ['treasure', 'boss'],
    description: 'Every enemy you kill has a 30% chance to heal you half a heart.',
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
    description: '+1 hit per attack (you strike one more time), but -1 damage per hit.',
    apply: (r) => { r.player.hits += 1; r.player.damage = Math.max(1, r.player.damage - 1); },
  },
  {
    id: 'punta_obsidiana', name: 'Punta de Obsidiana', emoji: '🔪', category: 'damage',
    pools: ['treasure', 'shop', 'boss'],
    description: '+1 damage and +15% critical chance (crits deal double).',
    apply: (r) => { r.player.damage += 1; r.player.critChance += 0.15; },
  },
  {
    id: 'flecha_mixcoatl', name: 'Flecha de Mixcóatl', emoji: '➶', category: 'damage',
    pools: ['treasure', 'boss'],
    description: 'Piercing: every hit also deals half its damage to another living enemy.',
    apply: () => {},
  },
  {
    id: 'chile_habanero', name: 'Chile Habanero', emoji: '🌶️', category: 'damage',
    pools: ['treasure', 'shop'],
    description: 'Your hits set the target on fire: it takes 2 damage at the end of the next 2 turns.',
    apply: () => {},
  },
  {
    id: 'espejo_humeante', name: 'Espejo Humeante', emoji: '🪞', category: 'damage',
    pools: ['treasure', 'boss'],
    description: 'While you defend, every enemy that attacks you takes 4 damage back.',
    apply: () => {},
  },
  {
    id: 'diente_jaguar', name: 'Diente de Jaguar', emoji: '🦷', category: 'damage',
    pools: ['treasure', 'shop', 'boss'],
    description: 'Your hits deal +50% damage to bosses.',
    apply: () => {},
  },
  {
    id: 'garra_aguila', name: 'Garra de Águila', emoji: '🦅', category: 'damage',
    pools: ['treasure', 'boss'],
    description: 'Your first attack in every combat deals triple damage.',
    apply: () => {},
  },
  {
    id: 'sangre_huitzilopochtli', name: 'Sangre de Huitzilopochtli', emoji: '🩸', category: 'damage',
    pools: ['pact', 'boss'],
    description: 'Berserk: +1 damage for every heart you are missing.',
    apply: () => {},
  },
  {
    id: 'chimalli', name: 'Chimalli', emoji: '🛡️', category: 'damage',
    pools: ['treasure', 'shop'],
    description: 'Shield: when you defend you take no damage at all, even from heavy strikes.',
    apply: () => {},
  },

  // ───────────── ROGUELIKE / UTILIDAD ─────────────
  {
    id: 'xoloitzcuintle', name: 'Xoloitzcuintle', emoji: '🐕', category: 'utility',
    pools: ['treasure', 'pact'],
    description: 'Your xolo guides you: reveals the full map (every room and its type) on this floor and every floor after.',
    apply: (r) => { revealFloor(r, 'all'); },
  },
  {
    id: 'collar_xolo', name: 'Collar de Xolo', emoji: '📿', category: 'utility',
    pools: ['treasure', 'shop'],
    description: 'Reveals where the boss room is on this floor and every floor after.',
    apply: (r) => { revealFloor(r, 'boss'); },
  },
  {
    id: 'bolsa_cacao', name: 'Bolsa de Cacao', emoji: '💰', category: 'utility',
    pools: ['treasure', 'boss'],
    description: '+15 jade now, and every enemy you kill drops 1 extra jade.',
    apply: (r) => { r.player.jade += 15; },
  },
  {
    id: 'sonaja', name: 'Sonaja de Chamán', emoji: '🪇', category: 'utility',
    pools: ['treasure', 'shop'],
    description: 'Fleeing a fight always works and costs no health.',
    apply: () => {},
  },
  {
    id: 'mascara_calavera', name: 'Máscara de Calavera', emoji: '💀', category: 'utility',
    pools: ['treasure', 'boss'],
    description: 'Fear: each enemy has a 20% chance to freeze and skip its turn.',
    apply: () => {},
  },
  {
    id: 'pluma_quetzal', name: 'Pluma de Quetzal', emoji: '🪶', category: 'utility',
    pools: ['treasure', 'shop'],
    description: 'Luck: combat rooms drop loot much more often and cursed chests are kinder.',
    apply: () => {},
  },
  {
    id: 'ojo_tecolote', name: 'Ojo de Tecolote', emoji: '🦉', category: 'utility',
    pools: ['treasure', 'shop'],
    description: 'The owl sees ahead: you always know the type of every room next to you.',
    apply: (r) => { revealAdjacent(r); },
  },
  {
    id: 'ofrenda_familiar', name: 'Ofrenda Familiar', emoji: '🕯️', category: 'utility',
    pools: ['treasure', 'shop'],
    description: '+2 offerings, and each offering heals 1 extra heart.',
    apply: (r) => { r.player.offerings += 2; },
  },
  {
    id: 'huehuetl', name: 'Huēhuētl (tambor de guerra)', emoji: '🥁', category: 'utility',
    pools: ['treasure', 'boss'],
    description: 'War drum: when a fight starts, every enemy takes 3 damage.',
    apply: () => {},
  },
  {
    id: 'corona_mictlantecuhtli', name: 'Corona de Mictlantecuhtli', emoji: '👑', category: 'utility',
    pools: ['pact'],
    description: 'The lord of the dead favors you: +2 damage, +1 hit, +10% critical chance.',
    apply: (r) => { r.player.damage += 2; r.player.hits += 1; r.player.critChance += 0.1; },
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
