// Enemigos y jefes por piso. Daño en MEDIOS corazones (2 = 1 corazón).
// intents posibles (el agente SIEMPRE ve el siguiente intent de cada enemigo):
//   strike        -> golpe normal (daño `strike`). Defender lo bloquea completo.
//   heavy_strike  -> golpe fuerte (daño `heavy`). Defender lo reduce a la mitad.
//   guard         -> se cubre: recibe la mitad de daño este turno y no ataca
//   summon        -> invoca un esbirro si hay lugar (máx 3 enemigos)

const FLOORS = [
  {
    number: 1,
    name: 'Itzcuintlán',
    subtitle: 'The river of dogs',
    enemies: [
      { id: 'perro_sombra', name: 'Shadow Dog', emoji: '🐕‍🦺', hp: 6, strike: 1, heavy: 2, weights: { strike: 4, heavy: 1, guard: 3 } },
      { id: 'anima_errante', name: 'Wandering Soul', emoji: '👻', hp: 8, strike: 1, heavy: 2, weights: { strike: 2, heavy: 1, guard: 4 } },
      { id: 'calavera_maldita', name: 'Cursed Skull', emoji: '💀', hp: 5, strike: 1, heavy: 2, weights: { strike: 3, heavy: 1, guard: 3 } },
    ],
    boss: {
      id: 'ahuizotl', name: 'Ahuízotl', emoji: '🐊', hp: 22, strike: 1, heavy: 2, boss: true,
      pattern: ['strike', 'guard', 'heavy_strike', 'strike', 'guard', 'summon'],
      summon: 'perro_sombra',
      lore: 'The water dog of the river. It drags the careless to the bottom.',
    },
    roomEnemies: [1, 2],
  },
  {
    number: 2,
    name: 'Itztépetl',
    subtitle: 'The obsidian hills',
    enemies: [
      { id: 'viento_obsidiana', name: 'Obsidian Wind', emoji: '🌪️', hp: 9, strike: 1, heavy: 2, weights: { strike: 4, heavy: 2, guard: 2 } },
      { id: 'guerrero_caido', name: 'Fallen Warrior', emoji: '⚔️', hp: 11, strike: 1, heavy: 3, weights: { strike: 3, heavy: 1, guard: 4 } },
      { id: 'murcielago', name: 'Obsidian Bat', emoji: '🦇', hp: 6, strike: 1, heavy: 2, weights: { strike: 5, heavy: 1, guard: 2 } },
    ],
    boss: {
      id: 'itzpapalotl', name: 'Itzpapálotl', emoji: '🦋', hp: 36, strike: 1, heavy: 3, boss: true,
      pattern: ['strike', 'guard', 'heavy_strike', 'strike', 'guard', 'summon', 'guard'],
      summon: 'murcielago',
      lore: 'The obsidian butterfly. Her wings are made of knives.',
    },
    roomEnemies: [1, 2],
  },
  {
    number: 3,
    name: 'Apanohuaya',
    subtitle: 'The black waters',
    enemies: [
      { id: 'jaguar', name: 'Devouring Jaguar', emoji: '🐆', hp: 14, strike: 1, heavy: 3, weights: { strike: 3, heavy: 2, guard: 3 } },
      { id: 'serpiente', name: 'Black Water Serpent', emoji: '🐍', hp: 11, strike: 1, heavy: 2, weights: { strike: 4, heavy: 2, guard: 3 } },
      { id: 'tzitzimitl', name: 'Tzitzimitl', emoji: '☠️', hp: 16, strike: 1, heavy: 3, weights: { strike: 3, heavy: 2, guard: 4 } },
    ],
    boss: {
      id: 'mictlantecuhtli', name: 'Mictlantecuhtli', emoji: '💀👑', hp: 64, strike: 1, heavy: 4, boss: true, final: true,
      pattern: ['strike', 'guard', 'heavy_strike', 'summon', 'strike', 'guard'],
      // fase 2 (menos de 50% de vida): más agresivo
      pattern2: ['heavy_strike', 'strike', 'guard', 'summon', 'strike', 'heavy_strike', 'guard'],
      summon: 'serpiente',
      lore: 'The lord of Mictlán. Defeat him and your soul will be free.',
    },
    roomEnemies: [1, 2],
  },
];

const ALL_ENEMIES = Object.fromEntries(
  FLOORS.flatMap((f) => [...f.enemies, f.boss]).map((e) => [e.id, e])
);

module.exports = { FLOORS, ALL_ENEMIES };
