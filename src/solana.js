// Integración con Solana (devnet por defecto).
// Todo se escribe como "memos" firmados por la wallet del servidor:
//   mictlan|commit|<runId>|<seedHash>                 -> al empezar (compromiso del azar)
//   mictlan|end|<runId>|<status>|<score>|<seed>       -> al terminar (revela la semilla)
//   mictlan|fallen|<runId>|<callsign>|<floor>|<item>|<turn>|<kind> -> cuando un agente muere
//   (kind = cómo murió: heavy | boss | strike | flee; los memos viejos sin kind cuentan como strike)
//   mictlan|descent-open|<descentId>|<seedHash>       -> al abrir un Descenso multi-agente
//   mictlan|descent|<descentId>|<seed>|1:<nombre>:<pts>|2:… -> al terminar: semilla + ranking de logros
// Así cualquiera puede comprobar en el explorer que la semilla no se cambió,
// y el "cementerio" de agentes muertos vive en la cadena.
// Si no configuras SOLANA_SECRET_KEY, el juego funciona igual pero sin escribir en Solana.

const {
  Connection, Keypair, Transaction, TransactionInstruction, PublicKey, sendAndConfirmTransaction,
} = require('@solana/web3.js');

const MEMO_PROGRAM = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const CLUSTER = process.env.SOLANA_CLUSTER || 'devnet';
const RPC = process.env.SOLANA_RPC || 'https://api.devnet.solana.com';

let keypair = null;
let connection = null;

function init() {
  const raw = process.env.SOLANA_SECRET_KEY;
  if (!raw) { console.log('[solana] SOLANA_SECRET_KEY no está configurada: el juego corre sin escribir en Solana.'); return; }
  try {
    keypair = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
    connection = new Connection(RPC, 'confirmed');
    console.log(`[solana] wallet ${keypair.publicKey.toBase58()} en ${CLUSTER}`);
  } catch (e) {
    console.error('[solana] SOLANA_SECRET_KEY inválida (debe ser el arreglo JSON de 64 números):', e.message);
  }
}

const enabled = () => !!keypair;
const clean = (s) => String(s).replace(/[|\n\r]/g, '/').slice(0, 40);
const explorer = (sig) => (sig ? `https://explorer.solana.com/tx/${sig}?cluster=${CLUSTER}` : null);
const walletUrl = () => (keypair ? `https://explorer.solana.com/address/${keypair.publicKey.toBase58()}?cluster=${CLUSTER}` : null);

async function memo(text) {
  if (!keypair) return null;
  const tx = new Transaction().add(new TransactionInstruction({
    keys: [{ pubkey: keypair.publicKey, isSigner: true, isWritable: false }],
    programId: MEMO_PROGRAM,
    data: Buffer.from(text, 'utf8'),
  }));
  try {
    return await sendAndConfirmTransaction(connection, tx, [keypair], { commitment: 'confirmed' });
  } catch (e) {
    console.error('[solana] memo falló:', e.message);
    return null;
  }
}

const commit = (runId, seedHash) => memo(`mictlan|commit|${runId}|${seedHash}`);
const reveal = (runId, status, score, seed) => memo(`mictlan|end|${runId}|${status}|${score}|${seed}`);
const fallen = (g) => memo(`mictlan|fallen|${g.runId}|${clean(g.callsign)}|${g.floor}|${g.item}|${g.turn}|${g.kind || 'strike'}`);

// Reconstruye el cementerio leyendo los memos de la wallet (por si el servidor perdió su disco).
async function readGraveyardFromChain(limit = 500) {
  if (!keypair) return [];
  const sigs = await connection.getSignaturesForAddress(keypair.publicKey, { limit });
  const out = [];
  for (const s of sigs) {
    if (!s.memo || !s.memo.includes('mictlan|fallen|')) continue;
    const m = s.memo.slice(s.memo.indexOf('mictlan|fallen|')).replace(/"$/, '');
    const [, , runId, callsign, floor, item, turn, kind] = m.split('|');
    out.push({ runId, callsign, floor: Number(floor), item, turn: Number(turn), kind: kind || 'strike', tx: explorer(s.signature) });
  }
  return out.reverse();
}

module.exports = { init, enabled, memo, commit, reveal, fallen, explorer, walletUrl, readGraveyardFromChain, CLUSTER };
