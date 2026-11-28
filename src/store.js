// Guarda partidas y cementerio en archivos JSON (carpeta data/).
// Sencillo a propósito: para un hackathon no necesitas base de datos.
const fs = require('fs');
const path = require('path');

const DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const RUNS_FILE = path.join(DIR, 'runs.json');
const GRAVE_FILE = path.join(DIR, 'graveyard.json');
const DESCENTS_FILE = path.join(DIR, 'descents.json');
const MAX_RUNS = 3000;

fs.mkdirSync(DIR, { recursive: true });
const read = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };

const runs = read(RUNS_FILE, {});
const graveyard = read(GRAVE_FILE, []);
const descents = read(DESCENTS_FILE, {}); // Descensos multi-agente (src/descent.js)

let timer = null;
function save() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    const ids = Object.keys(runs);
    if (ids.length > MAX_RUNS) {
      ids.sort((a, b) => runs[a].createdAt - runs[b].createdAt).slice(0, ids.length - MAX_RUNS).forEach((id) => delete runs[id]);
    }
    fs.writeFileSync(RUNS_FILE, JSON.stringify(runs));
    fs.writeFileSync(GRAVE_FILE, JSON.stringify(graveyard, null, 1));
    fs.writeFileSync(DESCENTS_FILE, JSON.stringify(descents));
  }, 300);
}

module.exports = { runs, graveyard, descents, save };
