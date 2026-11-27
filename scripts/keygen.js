// Crea la wallet del servidor para escribir en Solana devnet.
// Uso: node scripts/keygen.js
const { Keypair, Connection, LAMPORTS_PER_SOL } = require('@solana/web3.js');
const kp = Keypair.generate();
console.log('\nDirección pública (cárgale SOL de devnet aquí):');
console.log('  ' + kp.publicKey.toBase58());
console.log('\nPon esto como variable de entorno SOLANA_SECRET_KEY (¡no lo subas a git!):');
console.log('  ' + JSON.stringify(Array.from(kp.secretKey)));
console.log('\nPara cargarle SOL gratis de prueba: https://faucet.solana.com (elige Devnet y pega la dirección).');
(async () => {
  try {
    const c = new Connection(process.env.SOLANA_RPC || 'https://api.devnet.solana.com', 'confirmed');
    const sig = await c.requestAirdrop(kp.publicKey, 1 * LAMPORTS_PER_SOL);
    await c.confirmTransaction(sig, 'confirmed');
    console.log('\n✅ Airdrop de 1 SOL de devnet listo.');
  } catch (e) {
    console.log('\n(El airdrop automático falló: ' + e.message.slice(0, 80) + '. Usa el faucet de arriba.)');
  }
})();
