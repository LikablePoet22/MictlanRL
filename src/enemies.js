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
    subtitle: 'El río de los perros',
    enemies: [
      { id: 'perro_sombra', name: 'Perro Sombra', emoji: '🐕‍🦺', hp: 6, strike: 1, heavy: 2, weights: { strike: 4, heavy: 1, guard: 3 } },
      { id: 'anima_errante', name: 'Ánima Errante', emoji: '👻', hp: 8, strike: 1, heavy: 2, weights: { strike: 2, heavy: 1, guard: 4 } },
      { id: 'calavera_maldita', name: 'Calavera Maldita', emoji: '💀', hp: 5, strike: 1, heavy: 2, weights: { strike: 3, heavy: 1, guard: 3 } },
    ],
    boss: {
      id: 'ahuizotl', name: 'Ahuízotl', emoji: '🐊', hp: 22, strike: 1, heavy: 2, boss: true,
      pattern: ['strike', 'guard', 'heavy_strike', 'strike', 'guard', 'summon'],
      summon: 'perro_sombra',
      lore: 'El perro de agua del río. Arrastra al fondo a los descuidados.',
    },
    roomEnemies: [1, 2],
  },
  {
    number: 2,
    name: 'Itztépetl',
    subtitle: 'Los cerros de obsidiana',
    enemies: [
      { id: 'viento_obsidiana', name: 'Viento de Obsidiana', emoji: '🌪️', hp: 9, strike: 1, heavy: 2, weights: { strike: 4, heavy: 2, guard: 2 } },
      { id: 'guerrero_caido', name: 'Guerrero Caído', emoji: '⚔️', hp: 11, strike: 1, heavy: 3, weights: { strike: 3, heavy: 1, guard: 4 } },
      { id: 'murcielago', name: 'Murciélago de Obsidiana', emoji: '🦇', hp: 6, strike: 1, heavy: 2, weights: { strike: 5, heavy: 1, guard: 2 } },
    ],
    boss: {
      id: 'itzpapalotl', name: 'Itzpapálotl', emoji: '🦋', hp: 36, strike: 1, heavy: 3, boss: true,
      pattern: ['strike', 'guard', 'heavy_strike', 'strike', 'guard', 'summon', 'guard'],
      summon: 'murcielago',
      lore: 'La mariposa de obsidiana. Sus alas están hechas de cuchillos.',
    },
    roomEnemies: [1, 2],
  },
  {
    number: 3,
    name: 'Apanohuaya',
    subtitle: 'Las aguas negras',
    enemies: [
      { id: 'jaguar', name: 'Jaguar Devorador', emoji: '🐆', hp: 14, strike: 1, heavy: 3, weights: { strike: 3, heavy: 2, guard: 3 } },
      { id: 'serpiente', name: 'Serpiente de Aguas Negras', emoji: '🐍', hp: 11, strike: 1, heavy: 2, weights: { strike: 4, heavy: 2, guard: 3 } },
      { id: 'tzitzimitl', name: 'Tzitzimitl', emoji: '☠️', hp: 16, strike: 1, heavy: 3, weights: { strike: 3, heavy: 2, guard: 4 } },
    ],
    boss: {
      id: 'mictlantecuhtli', name: 'Mictlantecuhtli', emoji: '💀👑', hp: 64, strike: 1, heavy: 4, boss: true, final: true,
      pattern: ['strike', 'guard', 'heavy_strike', 'summon', 'strike', 'guard'],
      // fase 2 (menos de 50% de vida): más agresivo
      pattern2: ['heavy_strike', 'strike', 'guard', 'summon', 'strike', 'heavy_strike', 'guard'],
      summon: 'serpiente',
      lore: 'El señor del Mictlán. Derrótalo y tu alma será libre.',
    },
    roomEnemies: [1, 2],
  },
];

const ALL_ENEMIES = Object.fromEntries(
  FLOORS.flatMap((f) => [...f.enemies, f.boss]).map((e) => [e.id, e])
);

module.exports = { FLOORS, ALL_ENEMIES };
