/**
 * The page's report on the public example, read as the text a reader sees
 * (the report is a DOM-free tree: web/src/tree.ts).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { verifyVaultPack } from '../src/index.js';
import { report } from '../web/src/report.js';
import { toText } from '../web/src/tree.js';
import { chainTrust, EXAMPLE_FILE, EXAMPLE_SHA256, examplePack, replay } from './example.js';

const pins = JSON.parse(readFileSync(new URL('./fixtures/example/pins.json', import.meta.url), 'utf8')) as {
  organizationId: string;
  registry: string;
};
const KEY = 'SECRET-SECRET-SECRET'; // stands for a provider key in the endpoint the reader entered
const build = { vaultVerify: '0.0.0-test', chainVerify: '0.0.0-test', trustSha256: 'f'.repeat(64), commit: 'test' };

async function reportFor(file: Uint8Array, endpoint: string) {
  const r = await verifyVaultPack(examplePack(), async function* () { yield file; }, {
    trust: pins,
    chain: { trust: chainTrust(), ethereum: new Map([[1, replay()]]) },
  });
  const tree = report(r, {
    pins: { ...pins, organizationFromPack: false, registryFromPack: true },
    fileName: 'witnium-vault-example.txt',
    fileSha256: createHash('sha256').update(file).digest('hex'),
    packName: 'witnium-vault-example.evidence.json',
    endpoints: new Map([[1, endpoint]]),
    build,
  });
  return { r, tree, text: toText(tree).replace(/\n+/g, '\n') };
}

describe('the report on the example', () => {
  it('says verified, with the file’s SHA-256 and when it existed', async () => {
    const { text } = await reportFor(EXAMPLE_FILE, 'https://mainnet.gateway.tenderly.co');
    expect(text).toContain('Verified');
    expect(text).toContain('This file existed, exactly as it is, no later than ');
    expect(text).toContain(EXAMPLE_SHA256);
    expect(text).toContain('mainnet.gateway.tenderly.co');
    // A pin taken from the pack is marked as such.
    expect(text).toContain('(taken from the pack)');
  });

  it('names no endpoint the reader entered, not even its host', async () => {
    const endpoint = `https://${KEY.toLowerCase()}.quiknode.pro/${KEY}/`;
    const { tree, text } = await reportFor(EXAMPLE_FILE, endpoint);
    expect(text).toContain('the endpoint you entered (address not shown)');
    expect(JSON.stringify(tree).toLowerCase()).not.toContain(KEY.toLowerCase());
  });

  it('for another file: not verified, what did check out, and what that rests on', async () => {
    const { r, text } = await reportFor(new TextEncoder().encode('Witnium Vault\n'), 'https://rpc.mevblocker.io');
    expect(r.verdict).toBe('invalid');
    expect(text).toContain('Not verified');
    expect(text).toContain('What did check out');
    expect(text).toContain('so the pack is not evidence for this file');
    for (const t of r.chain!.residualTrust) expect(text).toContain(t);
    expect(text).not.toMatch(/genuine|proves a real/);
  });
});
