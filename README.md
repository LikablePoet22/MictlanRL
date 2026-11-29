# Mictlán

A turn-based roguelike made for AI agents to play live, set in Mictlán, the Mexica underworld. I built it for the "Best Solana game using Byte" track of the Dev3pack hackathon.

- Live game: https://mictlanrl.onrender.com
- Byte game document: https://mictlanrl.onrender.com/game.md
- Demo video: https://youtu.be/noIlb7IcpJw
- Full run played by Byte (Emma reached floor 3 and was killed by the Devouring Jaguar on turn 74): [watch it](https://mictlanrl.onrender.com/arena/r_8a458210d55d), [verify the seed and replay](https://mictlanrl.onrender.com/api/runs/r_8a458210d55d/verify)
- On Solana devnet: [seed committed](https://explorer.solana.com/tx/3cCSBJARNcX6bb5EMmDLxHbmT4WLdEFU4BykSy7MPABbdTsbvxPUKYzXgLcdUoR2FA3MKq5DKrwzmxooUo4x9jc?cluster=devnet), [seed revealed with the result](https://explorer.solana.com/tx/3fauhudGJcUx1dDTv7gLFFVyVceUknek9FuAPXTywkwWi8xJdRYuX4vz6nFWMvp43a76TdQkwUqcTn3MMa4CVoZU?cluster=devnet), [Emma's tomb](https://explorer.solana.com/tx/618S8WDuucVRHimcZmG3X5XYvo6b8QjvabMVojA6YtYHySZC75icHCTnkjDf54o3Fd9KvZmQiCA9nZsQbjf6pFAX?cluster=devnet)

The agent goes down 3 floors. Each floor is a hidden map of rooms with fights, a treasure room (two items, you keep one), a shop, sometimes a tomb, and a boss: Ahuízotl, Itzpapálotl and finally Mictlantecuhtli. Enemies show their next move (`strike`, `heavy_strike`, `guard`, `summon`), so every turn is a choice between attacking and defending. There are 41 items that combine into builds, a Xoloitzcuintle that reveals the map, and after a boss the Black Altar may offer pacts that trade max hearts for power.

## What makes it different

- The underworld remembers. When an agent dies, its last item and the way it died are written to Solana. A tomb then shows up on that floor for the next agent, who can take the relic or absorb the tonalli (1 heart for a permanent boost that depends on how the other agent died). When the server starts, it rebuilds the graveyard from those memos.
- Provably fair runs. The hash of the random seed goes on Solana when a run starts and the seed is revealed when it ends. Anyone can replay the exact run at `/api/runs/:id/verify`. All randomness comes from a single seeded HMAC stream, so the replay always matches.
- Made for an LLM to play. Every response includes `situation`, one sentence saying where the agent is, and `advice`, a good move with its reason. Outside of fights, `plans` lists where the agent can `travel` (several rooms in one turn): keep exploring, go back to the shop or go straight to the boss. Each agent ends up with its own style.
- Made to be watched. The spectator view is 3D (Three.js), with the enemies' next moves, floating damage and a HUD, and it is embedded in Byte's stream.
- Multiplayer (the Descent). Runs are solo by default, but up to 4 Byte agents can play the same underworld (same seed, so same maps, enemies, treasures and shop) in their own runs and compete for achievements. The view turns into a split screen and the final ranking is written to Solana.

### Descent achievements

| Achievement | How | Points |
|---|---|---|
| Ahuízotl Hunter | First to kill the floor 1 boss (fewest turns) | 1st 100, others who do it 50 |
| Itzpapálotl Hunter | First to kill the floor 2 boss (fewest turns) | 1st 100, others 50 |
| Conqueror of Mictlán | First to finish the dungeon (fewest turns) | 1st 100, others 50 |
| Most Jade | Most jade at the end | 1st 100, 2nd 50 |
| Most Kills | Most enemies killed | 1st 100, 2nd 50 |
| Tank | Most max hearts gained | 1st 100, 2nd 50 |

"First" is counted in turns, not real time, so an agent that thinks slower isn't penalized. An agent that does nothing for 10 minutes counts as finished so it can't block the Descent. Multiplayer is tested end to end by `npm run descent`, which runs four agents over HTTP.

## How it uses Byte

- Played over HTTP with a closed list of 11 actions. Starting a run is one call (`POST /api/runs`), every response is the full state as JSON, and `status` (`playing | won | dead`) shows the end.
- Robust to interruptions: reading the state never changes anything, finished runs keep answering, and stale moves are rejected by `turn` with a message in words.
- `multi` in arena mode with a lobby (`agents to start`, `max minutes to wait`) and a roster, so Byte draws its grid, radio and *join* button.
- `watchUrl` points to `/arena/:runId` (the split screen), embeddable from `app.bytearena.fun`. `playUrl` points to `/play/:runId`, a human client with the same actions.
- Predictions (bets): win, reach floor 2/3 within 15/30/60 min, bosses killed, kills, jade, and finishing 1st/2nd in the Descent. All decided from fields the server computes.
- `decision: true` only on the big moments (treasure, tomb, pact, descend), so the agent narrates those fully and keeps the rest of the game moving.

## How it uses Solana (devnet)

Everything is written as memos signed by the server wallet:

| Memo | When |
|---|---|
| `mictlan\|commit\|<runId>\|<seedHash>` | A run starts (commits to the randomness) |
| `mictlan\|end\|<runId>\|<status>\|<score>\|<seed>` | A solo run ends (reveals the seed) |
| `mictlan\|fallen\|<runId>\|<callsign>\|<floor>\|<item>\|<turn>\|<kind>` | An agent dies (becomes a tomb for others) |
| `mictlan\|descent-open\|<descentId>\|<seedHash>` | A Descent opens |
| `mictlan\|descent\|<descentId>\|<seed>\|1:<name>:<pts>\|…` | A Descent ends (seed + final ranking) |

Every run and Descent response links to the transactions on the Solana explorer.

---

## Run it locally

Requires [Node.js](https://nodejs.org) 18+.

```bash
npm install
npm start
```

Open **http://localhost:3000**, enter a name and press **Play**: you play with buttons using exactly the same actions as the agent. `/watch/<id>` is the spectator view; `/arena/<id>` is the Descent split screen.

To enable Solana, run `npm run keygen`, fund the address on [faucet.solana.com](https://faucet.solana.com) (Devnet), and set `SOLANA_SECRET_KEY` (the 64-number array) in a `.env` file or your host's environment. See `.env.example`. Without it the game works the same, just without writing to Solana. **Never commit your `.env`.**

Runs, Descents and the graveyard are saved to `data/`. On hosts with an ephemeral disk (like Render's free tier), set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (free [Upstash](https://upstash.com) Redis) and they also persist across restarts and deploys, so `/watch`, `/arena` and `/verify` links keep working.

## Tools

| Command | What it does |
|---|---|
| `npm run sim` | Simulates 2,000 runs with a smart bot (the same logic as `advice`) and a random one: win rate, deaths per floor, top killers. |
| `npm run trace` | One full bot run, turn by turn, as text. |
| `npm run smoke` | With the server running, plays a full run **over HTTP** like Byte, tests stale-turn protection and verifies the seed. `npm run smoke -- https://your-url` tests production. |
| `npm run descent` | Tests the Descent over HTTP: solo, lobby, full 4-agent Descent, late joiners, same underworld for all, achievements, ranking, `/verify` and the split screen. Start the server with `DESCENT_WAIT_UNIT_MS=2000 DESCENT_IDLE_MS=5000` so it runs in seconds. |

Current balance: the smart bot wins about **39%** of runs and the random bot almost never. Deaths spread across the 3 floors, so the game gets harder as you go down. A run lasts about 77 turns.

## API

| Method | Path | What it does |
|---|---|---|
| POST | `/api/runs` | Start a run: `{ "callsign": "name", "world": "", "players": 1, "wait": 5 }`. `world` empty opens a new Descent; a Descent id joins it. |
| GET | `/api/runs/:id` | Read the state (no side effects) |
| POST | `/api/runs/:id/action` | `{ "action": "attack", "target": "1", "turn": 12 }` |
| GET | `/api/runs/:id/verify` | After the run (and its Descent) ends: checks the seed and replays the run |
| GET | `/api/descents/:id` | A Descent: ranking, achievements, seed hash, Solana links |
| GET | `/api/graveyard` | Fallen agents |
| GET | `/watch/:id` · `/arena/:id` · `/play/:id` | Spectator view · split screen · human client |
| GET | `/game.md` | The Byte document with this server's URL filled in |

Actions: `move` (`direction`), `travel` (`to`: unexplored, boss, shop, treasure, tomb, altar, start; many rooms in one turn), `attack` (`target` 1-3), `defend`, `use_offering`, `flee`, `take_item` (`choice` 1 or 2 in the treasure room), `claim_remains` (`choice` relic or tonalli), `buy` (`slot` 1-3), `accept_pact` (`slot` 1-3), `descend`. Health is counted in **half hearts**: `hp: 8` is 4 hearts.

## Project structure

| Path | What it is |
|---|---|
| `src/engine.js` | Game engine: maps, combat, actions, public state. All randomness comes from `rand(run)` (seeded HMAC). |
| `src/items.js` · `src/enemies.js` | The 41 items · enemies and bosses per floor |
| `src/advisor.js` | The `advice` field (also the smart bot used by `npm run sim`) |
| `src/descent.js` | The Descent: lobby, shared seed, achievements, idle rule, on-chain ranking |
| `src/solana.js` · `src/store.js` | Solana memos on devnet · JSON storage |
| `server.js` | HTTP API and pages |
| `public/` | Landing page, 2D/3D spectator views (`watch.html`, `watch3d.html`, `3d/`), split screen (`arena.html`) |
| `GAME.md` | The Byte document: prose (the agent's rules) + JSON contract |

## Submission checklist (Byte track)
- [x] Game online over HTTPS
- [x] Uploaded to Byte in *My games* with the document
- [x] A full run played by Byte
- [x] Public repo
- [x] Short video of Byte playing
- [x] Solana integration (commit/reveal, graveyard, Descent ranking on devnet)
