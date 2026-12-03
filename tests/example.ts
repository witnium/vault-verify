/**
 * The public example: a file holding exactly the 13 bytes "Witnium Vault"
 * (`printf 'Witnium Vault' | shasum -a 256` gives e331f321…aefe5), stored in
 * Witnium Vault by Witnium Technologies AB, witnessed on Witnium Chain and
 * anchored on Ethereum mainnet, and its Evidence Pack exactly as issued. The
 * Ethereum answers the verifier got for it are recorded beside it and replayed,
 * so the tests need no network; a call the recording does not hold fails.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parseTrustConfig, type EthereumClient } from '@witnium/chain-verify';

const fixture = (name: string) => new URL(`./fixtures/example/${name}`, import.meta.url);

export const EXAMPLE_FILE = new TextEncoder().encode('Witnium Vault');
export const EXAMPLE_SHA256 = 'e331f3211d2caa52a0b0790de2fcbb9e3b485eb46717123ff567cebf207aefe5';
export const examplePack = () => readFileSync(fixture('witnium-vault-example.evidence.json'), 'utf8');

type Recorded = { method: string; args: unknown[]; result: unknown }[];

/** An Ethereum client that answers only with the recorded answers. */
export function replay(): EthereumClient {
  const recorded: Recorded = JSON.parse(readFileSync(fixture('ethereum-answers.json'), 'utf8'));
  const answers = new Map(recorded.map((c) => [`${c.method}${JSON.stringify(c.args)}`, c.result]));
  return new Proxy({} as EthereumClient, {
    get: (_t, method: string) => async (...args: unknown[]) => {
      const key = `${method}${JSON.stringify(args)}`;
      if (!answers.has(key)) throw new Error(`unrecorded Ethereum call ${key}`);
      return answers.get(key);
    },
  });
}

/** The trust file published with @witnium/chain-verify. */
export function chainTrust() {
  const path = createRequire(import.meta.url).resolve('@witnium/chain-verify/trust/witnium-trust.json');
  return parseTrustConfig(JSON.parse(readFileSync(path, 'utf8')));
}
