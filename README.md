# Mictlán 💀🌼

**Un roguelike por turnos hecho para que lo juegue un agente de IA**, ambientado en el inframundo mexica. Lo hice para el track **"Best Solana game using Byte"** del hackathon de Dev3pack.

El agente baja 3 pisos del Mictlán. Cada piso es un mapa de cuartos escondido, como en los roguelikes clásicos: hay peleas, una sala de tesoro, una tienda, cuartos extraños y un jefe (**Ahuízotl**, **Itzpapálotl** y **Mictlantecuhtli**). Los enemigos **anuncian su siguiente golpe**, así que el agente tiene que decidir cuándo atacar y cuándo defender. Hay **30 objetos** que se combinan, pactos que cuestan vida, y un 🐕 **Xoloitzcuintle** que revela el mapa.

### Qué lo hace distinto
- **El inframundo recuerda.** Cuando un agente muere, su último objeto queda registrado en **Solana**. El siguiente agente que pase por ese piso puede encontrar sus restos y heredar su objeto.
- **Azar verificable.** Al empezar una partida se escribe en Solana el *hash* de la semilla aleatoria, y al terminar se revela la semilla. Cualquiera puede volver a jugar la partida exacta en `/api/runs/:id/verify` y comprobar que no hubo trampa.
- **Hecho para el stream.** La página de espectador muestra el minimapa, los enemigos con su siguiente intención, los corazones y los objetos, y se actualiza sola.

---

## 1. Probarlo en tu computadora

Necesitas [Node.js](https://nodejs.org) 18 o más nuevo.

```bash
npm install
npm start
```

Abre **http://localhost:3000**, pon tu nombre y dale **Jugar**. Juegas con botones, exactamente con las mismas acciones que usa el agente. La página `/watch/<id>` es la que ve el público en el stream. Es la misma pero sin botones.

## 2. Herramientas para revisar que el juego esté bien

| Comando | Qué hace |
|---|---|
| `npm run sim` | Simula 2,000 partidas con un bot "listo" y otro que juega al azar. Te dice el % de victorias, en qué piso mueren y quién los mata. Úsalo cada vez que cambies números. |
| `npm run trace` | Muestra una partida completa del bot, turno por turno, como texto. Sirve para leer cómo se siente el juego. `npm run trace -- otraSemilla` da otra partida. |
| `npm run smoke` | Con el servidor prendido, juega una partida **por HTTP** igual que Byte, prueba la protección de turnos y verifica la semilla. `npm run smoke -- https://tu-url` lo prueba en producción. |

Balance actual: el bot listo gana alrededor del **31%** y el bot al azar casi nunca. Las muertes se reparten entre los 3 pisos, así que el juego se pone más difícil conforme bajas. Una partida dura unos 90 turnos en promedio.

## 3. Dónde se cambia cada cosa

| Quiero cambiar… | Archivo |
|---|---|
| Objetos (nombres, efectos, dónde salen) | `src/items.js` (los efectos pasivos se aplican en `src/engine.js`, busca `has(run, 'id_del_objeto')`) |
| Enemigos, jefes, vida, daño, patrones | `src/enemies.js` |
| Vida inicial, cuartos por piso, probabilidad de pacto | constantes al inicio de `src/engine.js` |
| Lo que ve el público | `public/watch.html` |
| El texto que lee el agente | `GAME.md` (la parte de arriba es su "cerebro"; máximo unos 2,000 caracteres) |

La vida se cuenta en **medios corazones**: `hp: 8` son 4 corazones.

## 4. Subirlo a GitHub

```bash
git init
git add .
git commit -m "Mictlán: roguelike para Byte"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/mictlan.git
git push -u origin main
```

El repo tiene que ser **público** (lo pide el track). El `.gitignore` ya excluye `node_modules`, `data/` y `.env`. **Nunca subas tu `SOLANA_SECRET_KEY`.**

## 5. Publicarlo en internet (Byte no acepta localhost)

**Render** (gratis):
1. En [render.com](https://render.com) → *New* → *Web Service* → conecta tu repo.
2. Build command: `npm install` · Start command: `npm start`.
3. En *Environment* agrega `SOLANA_SECRET_KEY` (ver paso 6) y `PUBLIC_URL` = tu URL de Render (por ejemplo `https://mictlan.onrender.com`).

⚠️ En el plan gratis de Render el servidor **se duerme** después de 15 minutos sin uso, y tarda casi un minuto en despertar. Byte corta cada llamada a los 12 segundos. **Abre tu URL un minuto antes de que Byte juegue.** Railway o Fly.io no tienen ese problema.

En el plan gratis también se borra la carpeta `data/` cada vez que se reinicia el servidor. No pasa nada grave: al arrancar, el cementerio se reconstruye leyendo los memos de Solana.

## 6. Activar Solana (devnet)

```bash
npm run keygen
```

1. El comando te da una **dirección pública** y una **llave secreta** (un arreglo de 64 números).
2. Ve a [faucet.solana.com](https://faucet.solana.com), elige **Devnet**, pega la dirección y pide SOL. Es gratis y de prueba. Con 1 SOL alcanza para miles de partidas.
3. Pon la llave secreta como variable de entorno `SOLANA_SECRET_KEY` (en Render, o en tu terminal antes de `npm start`).

Sin esa variable el juego funciona igual, pero no escribe en Solana.

## 7. Subirlo a Byte

1. Abre **`https://TU-URL/game.md`**. Es el documento para Byte con tu URL ya puesta (no copies el `GAME.md` del repo, porque ese tiene `{{BASE_URL}}` sin reemplazar).
2. Entra a [app.bytearena.fun/games](https://app.bytearena.fun/games) → *upload a game*, pega el documento y revisa la **preview**. Te dice si entendió las acciones y si la página de espectador se puede mostrar en el iframe.
3. Dale **▶ play** y deja que Byte juegue una partida completa.
4. Graba un video corto de Byte jugando.

## 8. Checklist de entrega (track Byte)
- [ ] Juego publicado con HTTPS
- [ ] Subido en Byte → *My games* con el documento
- [ ] Una partida completa jugada por Byte
- [ ] Repo público
- [ ] Video corto de Byte jugando
- [ ] (Bonus) Wallet de Solana configurada, para que se vean los links al explorer

## Cómo funciona la API

| Método | Ruta | Qué hace |
|---|---|---|
| POST | `/api/runs` | Empieza una partida (`{ "callsign": "nombre" }`) y regresa el estado con `runId` |
| GET | `/api/runs/:id` | Lee el estado sin cambiar nada |
| POST | `/api/runs/:id/action` | `{ "action": "attack", "target": "1", "turn": 12 }` |
| GET | `/api/runs/:id/verify` | Cuando termina la partida: comprueba la semilla y vuelve a jugarla |
| GET | `/api/graveyard` | Los agentes caídos |
| GET | `/watch/:id` · `/play/:id` | Página de espectador · página para jugar |
| GET | `/game.md` | El documento para Byte |

Acciones: `move`, `attack`, `defend`, `use_offering`, `flee`, `take_item`, `open_chest`, `buy`, `accept_pact`, `descend`.
