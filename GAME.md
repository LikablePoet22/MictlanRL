# Mictlán

You are a soul descending into Mictlán, the Mexica underworld. There are 3 floors. Each floor is a hidden map of rooms. Find the boss room, beat the boss, then `descend` through the trapdoor. Beat Mictlantecuhtli on floor 3 to win. If your hearts reach 0, the run ends.

## Rules the state won't tell you
- `player.hp` and `maxHp` count HALF hearts (hp 8 = 4 hearts). Blue shield hearts are lost first.
- Every enemy shows its `nextIntent` before you act: `strike`, `heavy_strike`, `guard` (it takes half damage and doesn't attack) or `summon`. `combat.incomingHeartsIfYouDontDefend` adds them up.
- `defend` blocks strikes completely and halves heavy strikes. Attacking an enemy that is guarding wastes half your damage.
- A fight locks the doors. `flee` takes you back to the previous room for 0.5 hearts. The enemies stay there, and you can't flee from a boss.
- Only the boss is required. Other rooms: treasure (a free item), shop (pay in jade), strange rooms (an offering, a cursed chest, or the remains of an agent who died there, whose item you can `take_item`). Combat rooms sometimes drop loot.
- After a boss: `take_item` the item on the pedestal before you `descend`, or you lose it. Sometimes a PACT appears: a powerful item that costs max hearts forever.
- `use_offering` heals 1 heart. During a fight it uses up your turn.
- ALWAYS send `turn` with the current `turn` value from the state. If it's wrong, the move is rejected with an `error` and nothing happens.

## Strategy
Explore floor 1 fully to power up. On later floors, explore only while you're above half health. Defend when a heavy strike is coming, or kill that enemy first. Low on hearts? Go to the boss. Items combine: damage + extra hits + crits stack up. `map.routeToBoss` and `map.routeToNearestUnexplored` give you lists of directions.

## What to narrate
The heavy strike you see coming, every new item and how it combines with the others, the pact decision (power vs life), your last heart, the remains of fallen agents ("who died here?"), and Mictlantecuhtli getting angrier below half health.

## Good to know
It's turn-based: the game waits forever and nothing happens until you act. A finished run keeps returning its final state. `lastEvents` says what just happened. The random seed is committed on Solana when a run starts and revealed when it ends.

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
          "turn": { "type": "number", "required": true }
        }
      },
      {
        "name": "attack",
        "description": "Hit the enemy in that slot (1-3) with all your hits.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "attack", "target": "{{target}}", "turn": "{{turn}}" },
        "params": {
          "target": { "type": "string", "choices": ["1", "2", "3"], "required": true },
          "turn": { "type": "number", "required": true }
        }
      },
      {
        "name": "defend",
        "description": "Block strikes fully and halve heavy strikes this turn.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "defend", "turn": "{{turn}}" },
        "params": { "turn": { "type": "number", "required": true } }
      },
      {
        "name": "use_offering",
        "description": "Burn an offering to heal 1 heart. In a fight it uses up your turn.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "use_offering", "turn": "{{turn}}" },
        "params": { "turn": { "type": "number", "required": true } }
      },
      {
        "name": "flee",
        "description": "Escape back to the previous room (costs 0.5 hearts). Not allowed against bosses.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "flee", "turn": "{{turn}}" },
        "params": { "turn": { "type": "number", "required": true } }
      },
      {
        "name": "take_item",
        "description": "Pick up the item, offering or fallen agent's relic in this room.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "take_item", "turn": "{{turn}}" },
        "params": { "turn": { "type": "number", "required": true } }
      },
      {
        "name": "open_chest",
        "description": "Open the cursed chest: treasure, jade, an offering... or a trap or ambush.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "open_chest", "turn": "{{turn}}" },
        "params": { "turn": { "type": "number", "required": true } },
        "decision": true
      },
      {
        "name": "buy",
        "description": "Buy a shop slot with jade: 1 offering, 2 tamal (heal), 3 item.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "buy", "slot": "{{slot}}", "turn": "{{turn}}" },
        "params": {
          "slot": { "type": "string", "choices": ["1", "2", "3"], "required": true },
          "turn": { "type": "number", "required": true }
        }
      },
      {
        "name": "accept_pact",
        "description": "Accept Mictlantecuhtli's pact: a powerful item for max hearts, forever.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "accept_pact", "turn": "{{turn}}" },
        "params": { "turn": { "type": "number", "required": true } },
        "decision": true
      },
      {
        "name": "descend",
        "description": "Drop through the trapdoor to the next floor. Items left behind are lost.",
        "method": "POST",
        "path": "/api/runs/{{gameId}}/action",
        "body": { "action": "descend", "turn": "{{turn}}" },
        "params": { "turn": { "type": "number", "required": true } },
        "decision": true
      }
    ],
    "finish": { "path": "status", "equals": ["won", "dead"] },
    "result": {
      "win": { "path": "status", "equals": ["won"] },
      "score": { "path": "score", "label": "pts" }
    },
    "watchUrl": "{{BASE_URL}}/watch/{{gameId}}",
    "bets": [
      { "id": "wins", "type": "win" },
      { "id": "floor", "type": "reach", "path": "floor", "label": "floor", "at": [2, 3] }
    ]
  }
}
```
