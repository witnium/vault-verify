import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { describeRef } from '@witnium/chain-verify';
import { verifyVaultPack } from '../src/index.js';
import { chainTrust, EXAMPLE_FILE, EXAMPLE_SHA256, examplePack, replay } from './example.js';

const pins = JSON.parse(readFileSync(new URL('./fixtures/example/pins.json', import.meta.url), 'utf8')) as {
  organizationId: string;
  registry: string;
};
const once = (bytes: Uint8Array) => async function* () {
  yield bytes;
};
const verify = (file: Uint8Array, trust = pins) =>
  verifyVaultPack(examplePack(), once(file), { trust, chain: { trust: chainTrust(), ethereum: new Map([[1, replay()]]) } });

describe('the public example', () => {
  it('is the file anyone can make: printf \'Witnium Vault\'', () => {
    const onDisk = readFileSync(new URL('./fixtures/example/witnium-vault-example.txt', import.meta.url));
    expect(Buffer.compare(onDisk, Buffer.from(EXAMPLE_FILE))).toBe(0);
    expect(createHash('sha256').update(EXAMPLE_FILE).digest('hex')).toBe(EXAMPLE_SHA256);
  });

  it('verifies end to end: file, manifest, witness and Ethereum anchor', async () => {
    const r = await verify(EXAMPLE_FILE);
    expect(r).toMatchObject({ verdict: 'verified', reason: null });
    expect(r.version).toMatchObject({ sha256: EXAMPLE_SHA256, size: 13, organizationId: pins.organizationId });
    expect(r.chain?.witness?.contractAddress.toLowerCase()).toBe(pins.registry);
    const anchor = r.chain!.inclusions[0]!;
    expect(anchor.ethereumChainId).toBe(1);
    expect(describeRef(anchor.anchor)).toMatch(/^the ChainAnchorV3 primary starting 2026-12-03T/);
  });

  it('is not evidence for any other file', async () => {
    const r = await verify(new TextEncoder().encode('Witnium Vault\n'));
    expect(r.verdict).toBe('invalid');
  });

  it('is not evidence for another organization or registry', async () => {
    expect((await verify(EXAMPLE_FILE, { ...pins, organizationId: '00000000-0000-0000-0000-000000000000' })).verdict).toBe('invalid');
    expect((await verify(EXAMPLE_FILE, { ...pins, registry: '0x0000000000000000000000000000000000000001' })).verdict).toBe('invalid');
  });
});
