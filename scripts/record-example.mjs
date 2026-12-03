// Records the Ethereum answers the verifier gets for the example Evidence Pack,
// so the tests replay them without network (tests/example.ts).
//
//   node scripts/record-example.mjs <rpc-url>
//
// The endpoint must answer eth_getLogs over 10,000-block ranges. Writes
// tests/fixtures/example/ethereum-answers.json and fails unless the pack verifies.
import { readFileSync, writeFileSync } from 'node:fs';
import { JsonRpcEthereumClient } from '@witnium/chain-verify';
import { verifyVaultPack } from '../dist/index.js';

const [rpc] = process.argv.slice(2);
if (!rpc) throw new Error('usage: node scripts/record-example.mjs <rpc-url>');
const dir = new URL('../tests/fixtures/example/', import.meta.url);
const pack = readFileSync(new URL('witnium-vault-example.evidence.json', dir), 'utf8');
const file = readFileSync(new URL('witnium-vault-example.txt', dir));
const pins = JSON.parse(readFileSync(new URL('pins.json', dir), 'utf8'));
const trust = JSON.parse(readFileSync(new URL('../node_modules/@witnium/chain-verify/trust/witnium-trust.json', import.meta.url), 'utf8'));

const real = new JsonRpcEthereumClient(rpc);
const calls = [];
const recording = new Proxy(real, {
  get(target, method, receiver) {
    const value = Reflect.get(target, method, receiver);
    if (typeof value !== 'function') return value;
    return async (...args) => {
      const result = await value.apply(target, args);
      calls.push({ method, args, result });
      return result;
    };
  },
});

const { parseTrustConfig } = await import('@witnium/chain-verify');
const r = await verifyVaultPack(pack, async function* () { yield file; }, {
  trust: pins,
  chain: { trust: parseTrustConfig(trust), ethereum: new Map([[1, recording]]) },
});
if (r.verdict !== 'verified') throw new Error(`the example does not verify: ${r.verdict}: ${r.reason}`);
writeFileSync(new URL('ethereum-answers.json', dir), JSON.stringify(calls));
console.log(`verified; ${calls.length} Ethereum answers recorded`);
