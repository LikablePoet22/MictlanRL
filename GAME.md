# Mictlán

Eres un alma que baja al Mictlán, el inframundo mexica. Hay 3 pisos, cada uno un mapa oculto de cuartos. Encuentra al jefe, véncelo y usa `descend`. Vence a Mictlantecuhtli en el piso 3 para ganar. Si tus corazones llegan a 0, se acaba.

## Reglas que el estado no dice
- Cree a `situation`: tu piso, tu cuarto y qué hay ahí. `room.exits` son VECINOS. `lastEvents` es solo del piso actual.
- `player.hp`/`maxHp` cuentan MEDIOS corazones (hp 8 = 4 corazones). El escudo azul se pierde primero.
- Cada enemigo muestra su `nextIntent`: `strike`, `heavy_strike`, `guard` (recibe la mitad, no ataca) o `summon`. `combat.incomingHeartsIfYouDontDefend` los suma.
- `defend` bloquea golpes normales y reduce a la mitad los fuertes. Pegarle a quien se cubre hace la mitad.
- Las peleas cierran las puertas. `flee` vuelve al cuarto anterior por 0.5 corazones; los enemigos se quedan. No se huye de un jefe. Lo que invoca un jefe muere de 1 golpe.
- Las salas especiales son callejones y se ven desde al lado: tesoro (2 objetos, `take_item` choice 1 o 2, el otro se pierde), tienda (jade) y tumba.
- La tumba es de un agente que murió en este piso (registrado en Solana). `claim_remains`: "relic" toma su objeto; "tonalli" cuesta 1 corazón y da una mejora permanente según cómo murió.
- Tras un jefe: `take_item` del pedestal antes de `descend`. A veces se abre el Altar Negro con 1-3 pactos (`accept_pact` slot): de sangre cuestan corazones máximos (puedes tomar varios); gratis, solo uno.
- `use_offering` cura 1 corazón; en pelea gasta tu turno.
- SIEMPRE manda `turn` = el `turn` actual, o se rechaza.

## Estrategia
Explora todo el piso 1; después, solo con más de media vida. Defiende golpes fuertes o mata primero a ese enemigo. ¿Poca vida? Al jefe. Usa `map.routeToBoss` / `map.routeToNearestUnexplored`.

## Narra en español
El golpe fuerte que viene, cada objeto y sus combos, el tesoro, la tumba ("¿quién era?"), el pacto, tu último corazón y a Mictlantecuhtli bajo media vida.

```json
{
  "name": "Mictlán",
  "api": {
    "baseUrl": "{{BASE_URL}}",
    "start": {
      "method": "POST",
      "path": "/api/runs",
      "body": { "callsign": "{{callsign}}" },
      "save": { "gameId": "runId" }
    },
    "state": { "method": "GET", "path": "/api/runs/{{gameId}}" },
    "actions": [
      {
        "name": "move",
        "description": "Walk through a door. Entering an uncleared combat or boss room starts a fight.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "move", "direction": "{{direction}}", "turn": "{{turn}}" },
        "params": {
          "direction": { "type": "string", "choices": ["north", "south", "east", "west"], "required": true },
          "turn": { "type": "string", "required": true }
        },
        "decision": true
      },
      {
        "name": "attack",
        "description": "Hit the enemy in that slot (1-3) with all your hits.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "attack", "target": "{{target}}", "turn": "{{turn}}" },
        "params": {
          "target": { "type": "string", "choices": ["1", "2", "3"], "required": true },
          "turn": { "type": "string", "required": true }
        },
        "decision": true
      },
      {
        "name": "defend",
        "description": "Block normal strikes and halve heavy strikes this turn.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "defend", "turn": "{{turn}}" },
        "params": { "turn": { "type": "string", "required": true } },
        "decision": true
      },
      {
        "name": "use_offering",
        "description": "Burn an offering to heal 1 heart. In a fight it uses your turn.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "use_offering", "turn": "{{turn}}" },
        "params": { "turn": { "type": "string", "required": true } },
        "decision": true
      },
      {
        "name": "flee",
        "description": "Run back to the previous room (costs 0.5 hearts). Not allowed against bosses.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "flee", "turn": "{{turn}}" },
        "params": { "turn": { "type": "string", "required": true } },
        "decision": true
      },
      {
        "name": "take_item",
        "description": "Take an item. Treasure room: pick pedestal 1 or 2, the other is lost. Boss pedestal: send 1.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "take_item", "choice": "{{choice}}", "turn": "{{turn}}" },
        "params": {
          "choice": { "type": "string", "choices": ["1", "2"], "required": true },
          "turn": { "type": "string", "required": true }
        },
        "decision": true
      },
      {
        "name": "claim_remains",
        "description": "At a tomb pick ONE: 'relic' takes the fallen agent's item; 'tonalli' costs 1 heart for a permanent stat.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "claim_remains", "choice": "{{choice}}", "turn": "{{turn}}" },
        "params": {
          "choice": { "type": "string", "choices": ["relic", "tonalli"], "required": true },
          "turn": { "type": "string", "required": true }
        },
        "decision": true
      },
      {
        "name": "buy",
        "description": "Buy a shop slot with jade: 1 offering, 2 tamal (heals), 3 item.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "buy", "slot": "{{slot}}", "turn": "{{turn}}" },
        "params": {
          "slot": { "type": "string", "choices": ["1", "2", "3"], "required": true },
          "turn": { "type": "string", "required": true }
        },
        "decision": true
      },
      {
        "name": "accept_pact",
        "description": "At the Black Altar, seal the pact in that slot. Blood altar: costs max hearts, take several. Free altar: only one.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "accept_pact", "slot": "{{slot}}", "turn": "{{turn}}" },
        "params": {
          "slot": { "type": "string", "choices": ["1", "2", "3"], "required": true },
          "turn": { "type": "string", "required": true }
        },
        "decision": true
      },
      {
        "name": "descend",
        "description": "Drop through the trapdoor to the next floor. Items left behind are lost.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "descend", "turn": "{{turn}}" },
        "params": { "turn": { "type": "string", "required": true } },
        "decision": true
      }
    ],
    "finish": { "path": "status", "equals": ["won", "dead"] },
    "result": {
      "win": { "path": "status", "equals": ["won"] },
      "score": { "path": "score", "label": "puntos" }
    },
    "watchUrl": "{{BASE_URL}}/watch/{{gameId}}",
    "bets": [
      { "id": "wins", "type": "win" },
      { "id": "floor", "type": "reach", "path": "floor", "label": "piso", "at": [2, 3] }
    ]
  }
}
```
