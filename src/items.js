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
    id: 'corazon_de_maiz', name: 'Corazón de Maíz', emoji: '🌽', category: 'health',
    pools: ['treasure', 'boss', 'shop'],
    description: '+1 corazón máximo y cura 1 corazón.',
    apply: (r) => { r.player.maxHp += 2; heal(r, 2); },
  },
  {
    id: 'pan_de_muerto', name: 'Pan de Muerto', emoji: '🍞', category: 'health',
    pools: ['treasure', 'boss', 'shop'],
    description: '+1 corazón máximo y te cura por completo.',
    apply: (r) => { r.player.maxHp += 2; r.player.hp = r.player.maxHp; },
  },
  {
    id: 'cempasuchil', name: 'Cempasúchil', emoji: '🌼', category: 'health',
    pools: ['treasure', 'shop'],
    description: 'Cada vez que bajas a un piso nuevo, curas 2 corazones.',
    apply: () => {},
  },
  {
    id: 'copal', name: 'Copal', emoji: '🔥', category: 'health',
    pools: ['treasure', 'shop', 'boss'],
    description: '+2 corazones de escudo de tonalli. El escudo se pierde antes que tus corazones reales.',
    apply: (r) => { r.player.shield += 4; },
  },
  {
    id: 'atole', name: 'Atole Caliente', emoji: '☕', category: 'health',
    pools: ['treasure', 'shop'],
    description: 'Curas medio corazón cada vez que limpias un cuarto de pelea.',
    apply: () => {},
  },
  {
    id: 'pulque', name: 'Vaso de Pulque', emoji: '🥛', category: 'health',
    pools: ['treasure', 'boss'],
    description: '+2 corazones máximos (llenos), pero -1 de daño.',
    apply: (r) => { r.player.maxHp += 4; heal(r, 4); r.player.damage = Math.max(1, r.player.damage - 1); },
  },
  {
    id: 'mezcal', name: 'Mezcal', emoji: '🍶', category: 'health',
    pools: ['treasure', 'pact'],
    description: 'Te cura por completo y +2 de daño, pero cada golpe tuyo tiene 15% de fallar.',
    apply: (r) => { r.player.hp = r.player.maxHp; r.player.damage += 2; },
  },
  {
    id: 'corazon_de_jade', name: 'Corazón de Jade', emoji: '💚', category: 'health',
    pools: ['boss', 'pact'],
    description: 'Vida extra: la primera vez que ibas a morir, vuelves con 2 corazones.',
    apply: () => {},
  },
  {
    id: 'chocolate', name: 'Chocolate de Cacao', emoji: '🍫', category: 'health',
    pools: ['treasure', 'shop'],
    description: '+1 corazón máximo y +1 ofrenda.',
    apply: (r) => { r.player.maxHp += 2; heal(r, 2); r.player.offerings += 1; },
  },
  {
    id: 'hueso_ancestro', name: 'Hueso de Ancestro', emoji: '🦴', category: 'health',
    pools: ['treasure', 'boss'],
    description: 'Cada enemigo que matas tiene 30% de curarte medio corazón.',
    apply: () => {},
  },

  // ───────────── DAÑO ─────────────
  {
    id: 'macuahuitl', name: 'Macuahuitl', emoji: '🗡️', category: 'damage',
    pools: ['treasure', 'boss', 'pact'],
    description: '+2 de daño.',
    apply: (r) => { r.player.damage += 2; },
  },
  {
    id: 'atlatl', name: 'Átlatl', emoji: '🏹', category: 'damage',
    pools: ['treasure', 'boss', 'pact'],
    description: '+1 golpe por ataque (pegas una vez más), pero -1 de daño por golpe.',
    apply: (r) => { r.player.hits += 1; r.player.damage = Math.max(1, r.player.damage - 1); },
  },
  {
    id: 'punta_obsidiana', name: 'Punta de Obsidiana', emoji: '🔪', category: 'damage',
    pools: ['treasure', 'shop', 'boss'],
    description: '+1 de daño y +15% de crítico (el crítico hace el doble).',
    apply: (r) => { r.player.damage += 1; r.player.critChance += 0.15; },
  },
  {
    id: 'flecha_mixcoatl', name: 'Flecha de Mixcóatl', emoji: '➶', category: 'damage',
    pools: ['treasure', 'boss'],
    description: 'Perforante: cada golpe también hace la mitad de su daño a otro enemigo vivo.',
    apply: () => {},
  },
  {
    id: 'chile_habanero', name: 'Chile Habanero', emoji: '🌶️', category: 'damage',
    pools: ['treasure', 'shop'],
    description: 'Tus golpes queman al objetivo: recibe 2 de daño al final de los siguientes 2 turnos.',
    apply: () => {},
  },
  {
    id: 'espejo_humeante', name: 'Espejo Humeante', emoji: '🪞', category: 'damage',
    pools: ['treasure', 'boss'],
    description: 'Mientras te defiendes, cada enemigo que te ataca recibe 4 de daño de vuelta.',
    apply: () => {},
  },
  {
    id: 'diente_jaguar', name: 'Diente de Jaguar', emoji: '🦷', category: 'damage',
    pools: ['treasure', 'shop', 'boss'],
    description: 'Tus golpes hacen +50% de daño a los jefes.',
    apply: () => {},
  },
  {
    id: 'garra_aguila', name: 'Garra de Águila', emoji: '🦅', category: 'damage',
    pools: ['treasure', 'boss'],
    description: 'Tu primer ataque de cada pelea hace el triple de daño.',
    apply: () => {},
  },
  {
    id: 'sangre_huitzilopochtli', name: 'Sangre de Huitzilopochtli', emoji: '🩸', category: 'damage',
    pools: ['pact', 'boss'],
    description: 'Furia: +1 de daño por cada corazón que te falta.',
    apply: () => {},
  },
  {
    id: 'chimalli', name: 'Chimalli', emoji: '🛡️', category: 'damage',
    pools: ['treasure', 'shop'],
    description: 'Escudo: al defenderte no recibes nada de daño, ni de golpes fuertes.',
    apply: () => {},
  },

  // ───────────── ROGUELIKE / UTILIDAD ─────────────
  {
    id: 'xoloitzcuintle', name: 'Xoloitzcuintle', emoji: '🐕', category: 'utility',
    pools: ['treasure', 'pact'],
    description: 'Tu xolo te guía: revela el mapa completo (cada cuarto y su tipo) en este piso y en todos los siguientes.',
    apply: (r) => { revealFloor(r, 'all'); },
  },
  {
    id: 'collar_xolo', name: 'Collar de Xolo', emoji: '📿', category: 'utility',
    pools: ['treasure', 'shop'],
    description: 'Revela dónde está el cuarto del jefe en este piso y en todos los siguientes.',
    apply: (r) => { revealFloor(r, 'boss'); },
  },
  {
    id: 'bolsa_cacao', name: 'Bolsa de Cacao', emoji: '💰', category: 'utility',
    pools: ['treasure', 'boss'],
    description: '+15 de jade ahora, y cada enemigo que matas suelta 1 de jade extra.',
    apply: (r) => { r.player.jade += 15; },
  },
  {
    id: 'sonaja', name: 'Sonaja de Chamán', emoji: '🪇', category: 'utility',
    pools: ['treasure', 'shop'],
    description: 'Huir de una pelea siempre funciona y no cuesta vida.',
    apply: () => {},
  },
  {
    id: 'mascara_calavera', name: 'Máscara de Calavera', emoji: '💀', category: 'utility',
    pools: ['treasure', 'boss'],
    description: 'Miedo: cada enemigo tiene 20% de congelarse y perder su turno.',
    apply: () => {},
  },
  {
    id: 'pluma_quetzal', name: 'Pluma de Quetzal', emoji: '🪶', category: 'utility',
    pools: ['treasure', 'shop'],
    description: 'Suerte: los cuartos de pelea sueltan botín mucho más seguido.',
    apply: () => {},
  },
  {
    id: 'ojo_tecolote', name: 'Ojo de Tecolote', emoji: '🦉', category: 'utility',
    pools: ['treasure', 'shop'],
    description: 'El tecolote ve lejos: revela la tienda, el tesoro, la tumba y el jefe en este piso y en todos los siguientes.',
    apply: (r) => { revealFloor(r, 'special'); },
  },
  {
    id: 'corazon_ofrendado', name: 'Corazón Ofrendado', emoji: '🫀', category: 'utility',
    pools: ['treasure', 'shop'],
    description: 'Mictlantecuhtli te desea: después de cada jefe siempre aparece un pacto.',
    apply: () => {},
  },
  {
    id: 'ofrenda_familiar', name: 'Ofrenda Familiar', emoji: '🕯️', category: 'utility',
    pools: ['treasure', 'shop'],
    description: '+2 ofrendas, y cada ofrenda cura 1 corazón extra.',
    apply: (r) => { r.player.offerings += 2; },
  },
  {
    id: 'huehuetl', name: 'Huēhuētl (tambor de guerra)', emoji: '🥁', category: 'utility',
    pools: ['treasure', 'boss'],
    description: 'Tambor de guerra: cuando empieza una pelea, cada enemigo recibe 3 de daño.',
    apply: () => {},
  },
  {
    id: 'corona_mictlantecuhtli', name: 'Corona de Mictlantecuhtli', emoji: '👑', category: 'utility',
    pools: ['pact'], pactCost: 4,
    description: 'El señor de los muertos te favorece: +2 de daño, +1 golpe y +10% de crítico.',
    apply: (r) => { r.player.damage += 2; r.player.hits += 1; r.player.critChance += 0.1; },
  },

  // ───────────── PACTOS (solo salen en el Altar Negro) ─────────────
  // pactCost = corazones máximos que cuesta en un altar de sangre, en MEDIOS corazones (2 = 1 ❤). Sin pactCost = 2.
  {
    id: 'tecpatl', name: 'Tecpatl', emoji: '🪨', category: 'damage',
    pools: ['pact'], pactCost: 4,
    description: 'El cuchillo de pedernal del sacrificio: +3 de daño.',
    apply: (r) => { r.player.damage += 3; },
  },
  {
    id: 'mascara_xipe', name: 'Máscara de Xipe Tótec', emoji: '🎭', category: 'health',
    pools: ['pact'], pactCost: 4,
    description: 'Cada enemigo que matas te cura medio corazón.',
    apply: () => {},
  },
  {
    id: 'pluma_quetzalcoatl', name: 'Pluma de Quetzalcóatl', emoji: '🐉', category: 'damage',
    pools: ['pact'], pactCost: 4,
    description: '+1 golpe por ataque, sin perder daño.',
    apply: (r) => { r.player.hits += 1; },
  },
  {
    id: 'luna_coyolxauhqui', name: 'Luna de Coyolxauhqui', emoji: '🌙', category: 'damage',
    pools: ['pact'],
    description: '+25% de crítico.',
    apply: (r) => { r.player.critChance += 0.25; },
  },
  {
    id: 'lagrima_tlaloc', name: 'Lágrima de Tláloc', emoji: '🌧️', category: 'health',
    pools: ['pact'],
    description: 'Cada vez que te defiendes, curas medio corazón.',
    apply: () => {},
  },
  {
    id: 'tzompantli', name: 'Tzompantli', emoji: '🗿', category: 'damage',
    pools: ['pact'],
    description: 'Cada 5 enemigos que matas, +1 de daño permanente.',
    apply: () => {},
  },
  {
    id: 'aliento_ehecatl', name: 'Aliento de Ehécatl', emoji: '🌬️', category: 'utility',
    pools: ['pact'],
    description: 'Al empezar cada pelea, los enemigos pierden su primer turno.',
    apply: () => {},
  },
  {
    id: 'humo_copal_negro', name: 'Humo de Copal Negro', emoji: '🌫️', category: 'utility',
    pools: ['pact'], pactCost: 4,
    description: '30% de esquivar cada ataque enemigo.',
    apply: () => {},
  },
  {
    id: 'piel_ocelote', name: 'Piel de Ocelote', emoji: '🐾', category: 'health',
    pools: ['pact'],
    description: 'Cada vez que bajas a un piso nuevo, ganas 2 corazones de escudo.',
    apply: () => {},
  },
  {
    id: 'velo_mictecacihuatl', name: 'Velo de Mictecacíhuatl', emoji: '🖤', category: 'health',
    pools: ['pact'],
    description: 'Los golpes fuertes te pegan como golpes normales.',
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
