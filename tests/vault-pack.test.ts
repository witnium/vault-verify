import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { VerificationResult } from '@witnium/chain-verify';
import { buildVaultPack, parseVaultPack, PackFormatError, verifyVaultPack } from '../src/index.js';
import { verifyLayers } from '../src/verify.js';
import { parseArgs } from '../src/cli.js';

const sha = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex');
const ORG = 'e2eb85ab-d1c9-4b11-927f-fe3dcc00d2b5';
const OTHER_ORG = '3c081d24-0000-4000-8000-000000000000';
const REGISTRY = '0x478ff6ef7a1e11e4c7004a9bd60e0a99bcafe2ed';
const FILE = new TextEncoder().encode('the contract, signed');
const TRUST = { organizationId: ORG, registry: REGISTRY };
const CHAIN_PACK = '{"packVersion":"2.2", "kept":"as is"}';

function manifest(over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    schema: 'witnium-vault/version/2',
    organizationId: ORG,
    vaultId: 'v-1',
    fileId: 'f-1',
    versionId: 'ver-2',
    sha256: sha(FILE),
    size: FILE.length,
    previous: { versionId: 'ver-1', manifestSha256: 'ab'.repeat(32) },
    createdAt: '2026-11-14T15:20:21.760Z',
    createdBy: 'u-1',
    storage: { key: 'k', versionId: 's3v' },
    ...over,
  });
}

type Witness = NonNullable<VerificationResult['witness']>;
const SIGNER = 'ee'.repeat(32);

/** What @witnium/chain-verify reports for a verified v5 witness of `m` and FILE. */
function chain(m: string, over: Partial<Witness> = {}, top: Partial<VerificationResult> = {}): VerificationResult {
  const witness: Witness = {
    contractAddress: REGISTRY,
    registryVersion: 5,
    capability: 'full',
    witnessId: 'cd'.repeat(32),
    dataId: sha(FILE),
    besuBlockNumber: 3099912,
    besuBlockHash: '0x' + '11'.repeat(32),
    besuBlockTime: 1763133621,
    transactionHash: '0x' + '22'.repeat(32),
    previousWitnessId: null,
    metadataCommitment: sha(m),
    revealAfter: 0,
    drandRound: 0,
    recordedTimestamp: null,
    userTimestamp: '2026-11-14T15:20:21Z',
    unsignedFields: [],
    signers: [{ pubKey: SIGNER, authorization: 'owner-signed-add', addedAt: { block: 3099864, txIndex: 0, logIndex: 0 }, ownerSignatureSpelling: 'lowercase' }],
    registry: {
      contractId: 'witnium-vault:' + ORG,
      authorizedWallet: '0x' + '33'.repeat(20),
      ownerKey: '44'.repeat(32),
      deployedAt: { block: 3099800, txIndex: 0, logIndex: 0 },
      deploymentTransactionHash: '0x' + '55'.repeat(32),
    },
    ownerOperations: [{ kind: 'add-signing-key', nonce: 1, key: SIGNER, at: { block: 3099864, txIndex: 0, logIndex: 0 }, ownerSigned: true }],
    ...over,
  };
  return {
    verdict: 'verified',
    reason: null,
    witness,
    inclusions: [
      {
        ethereumChainId: 1,
        anchorContract: '0x' + '66'.repeat(20),
        kind: 'chain-anchor-v2',
        anchor: { kind: 'chain-anchor-v2', anchorId: 1 },
        anchorId: 1,
        supplementRefKind: null,
        ethereumTime: 1763200000,
        periodStart: 1763078400,
        periodEnd: 1763164800,
        besuCheckpoint: 3100000,
        lagSeconds: 35200,
        lateAnchor: false,
        corroborationWindowSeconds: 66379,
        validatorSet: { status: 'authenticated', detail: 'the set at the evidence height', asOfEthereumTime: 1763200000 },
        notes: [],
      } as VerificationResult['inclusions'][number],
    ],
    provenUpperBound: { ethereumTime: 1763200000, ethereumChainId: 1, anchorContract: '0x' + '66'.repeat(20), anchorId: 1 },
    earliestAuthenticated: null,
    identity: { included: false },
    ownerCustody: { attestation: 'valid', custody: 'vendor-managed', attesterPublicKey: '0x' + 'd4'.repeat(32) } as VerificationResult['ownerCustody'],
    residualTrust: [],
    ...top,
  };
}

const bytes = (b: Uint8Array) => async function* () {
  yield b.subarray(0, 5);
  yield b.subarray(5);
};

/** verifyLayers with a stand-in Chain verifier answering `result`, recording what it was given. */
async function run(m: string, result: VerificationResult, file = bytes(FILE), trust = TRUST, pack = buildVaultPack(m, CHAIN_PACK)) {
  const verifyChain = vi.fn(async () => result);
  const fileSpy = vi.fn(file);
  const r = await verifyLayers(pack, fileSpy, trust, verifyChain);
  return { r, verifyChain, fileSpy };
}

describe('pack format 3', () => {
  it('round-trips and keeps both embedded documents byte for byte', () => {
    const m = manifest();
    expect(parseVaultPack(buildVaultPack(m, CHAIN_PACK))).toEqual({ format: 'witnium-vault-pack/3', manifest: m, chainPack: CHAIN_PACK });
  });

  const one = (rest: string) => `{"format":"witnium-vault-pack/3",${rest}}`;
  it.each([
    ['not JSON', 'nope'],
    ['an array', '[]'],
    ['a missing member', one('"manifest":"m"')],
    ['an extra member', one('"manifest":"m","chainPack":"c","note":"x"')],
    ['a duplicate member', one('"manifest":"m","manifest":"m","chainPack":"c"')],
    ['another member order', '{"manifest":"m","format":"witnium-vault-pack/3","chainPack":"c"}'],
    ['whitespace', '{"format": "witnium-vault-pack/3","manifest":"m","chainPack":"c"}'],
    ['another format', '{"format":"witnium-vault-proof/2","manifest":"m","chainPack":"c"}'],
    ['an embedded object', one('"manifest":"m","chainPack":{}')],
    ['a lone surrogate in the manifest', one('"manifest":"\\ud800","chainPack":"c"')],
  ])('refuses %s', (_why, text) => {
    expect(() => parseVaultPack(text)).toThrow(PackFormatError);
  });

  it('refuses a deeply nested format without failing to say why', () => {
    const deep = '['.repeat(20000) + ']'.repeat(20000);
    expect(() => parseVaultPack(`{"format":${deep},"manifest":"m","chainPack":"c"}`)).toThrow('format is not a string');
  });

  it('refuses to build a pack around text that has no UTF-8 encoding', () => {
    expect(() => buildVaultPack('\ud800', CHAIN_PACK)).toThrow(PackFormatError);
  });
});

describe('verifying a pack', () => {
  it('verifies a matching file and manifest, and hands the Chain verifier the embedded pack', async () => {
    const m = manifest();
    const { r, verifyChain } = await run(m, chain(m));
    expect(r.verdict).toBe('verified');
    expect(r.reason).toBeNull();
    expect(r.version).toMatchObject({ organizationId: ORG, versionId: 'ver-2', sha256: sha(FILE), size: FILE.length, previous: { versionId: 'ver-1', manifestSha256: 'ab'.repeat(32) } });
    expect(verifyChain).toHaveBeenCalledWith(JSON.parse(CHAIN_PACK));
  });

  it('reports a schema /1 manifest as not stating its predecessor', async () => {
    const m = JSON.stringify({ ...JSON.parse(manifest()), schema: 'witnium-vault/version/1', previous: undefined });
    const { r } = await run(m, chain(m));
    expect(r.verdict).toBe('verified');
    expect(r.version?.previous).toBe('unknown');
  });

  it('accepts the pinned registry in any letter case', async () => {
    const m = manifest();
    const { r } = await run(m, chain(m), undefined, { ...TRUST, registry: '0x478FF6EF7A1E11E4C7004A9BD60E0A99BCAFE2ED' });
    expect(r.verdict).toBe('verified');
  });

  it("accepts a Witnium Vault signer attested for a person of the pinned organization", async () => {
    const m = manifest();
    const signer = { pubKey: SIGNER, attestation: 'valid' as const, userId: 'u-1', orgId: ORG, purpose: 'witnium-vault' as const, onBehalfOf: true as const, authorizationId: 'auth-1', oauthGrantId: null, oauthClientId: 'client-1', attesterPublicKey: 'bb'.repeat(32) };
    const { r } = await run(m, chain(m, {}, { identity: { included: true, signers: [signer] } }));
    expect(r.verdict).toBe('verified');
  });

  it("passes the Chain verifier's other verdicts through, without reading the file", async () => {
    const m = manifest();
    const { r, fileSpy } = await run(m, { ...chain(m), verdict: 'inconclusive', reason: 'anchor not finalized' });
    expect(r).toMatchObject({ verdict: 'inconclusive', reason: 'Chain pack: anchor not finalized', version: null });
    expect(fileSpy).not.toHaveBeenCalled();
  });

  const otherOrgSigner = { pubKey: SIGNER, attestation: 'valid' as const, userId: 'u', orgId: OTHER_ORG, purpose: 'user-permanent' as const, oauthGrantId: null, oauthClientId: null, attesterPublicKey: 'bb'.repeat(32) };
  const refusals: [string, () => Promise<Awaited<ReturnType<typeof run>>>, RegExp][] = [
    ['a registry before v5', () => { const m = manifest(); return run(m, chain(m, { registryVersion: 4 })); }, /does not sign the metadata commitment/],
    ['an existence-only witness', () => { const m = manifest(); return run(m, chain(m, { capability: 'existence-and-inclusion' })); }, /does not sign/],
    ['an unsigned metadata commitment', () => { const m = manifest(); return run(m, chain(m, { unsignedFields: ['metadataCommitment'] })); }, /not signed/],
    ['another registry', () => { const m = manifest(); return run(m, chain(m, { contractAddress: '0x' + '99'.repeat(20) })); }, /not the pinned/],
    ['a manifest the witness does not commit to', () => { const m = manifest(); return run(manifest({ createdBy: 'u-2' }), chain(m)); }, /metadata commitment/],
    ['another organization in the manifest', () => { const m = manifest({ organizationId: OTHER_ORG }); return run(m, chain(m)); }, /names organization/],
    ['a manifest sha256 that is not the data ID', () => { const m = manifest({ sha256: 'ef'.repeat(32) }); return run(m, chain(m)); }, /manifest's sha256/],
    ['an unknown schema', () => { const m = manifest({ schema: 'witnium-vault/version/3' }); return run(m, chain(m)); }, /unknown schema/],
    ['a schema /1 manifest with a previous', () => { const m = manifest({ schema: 'witnium-vault/version/1' }); return run(m, chain(m)); }, /has no previous/],
    ['a malformed previous link', () => { const m = manifest({ previous: { versionId: 'ver-1' } }); return run(m, chain(m)); }, /previous.manifestSha256/],
    ['a size that is not an integer', () => { const m = manifest({ size: '21' }); return run(m, chain(m)); }, /size/],
    ['a size JSON.parse would round', () => { const m = manifest().replace(`"size":${FILE.length}`, `"size":${FILE.length}.0000000000000001`); return run(m, chain(m)); }, /size is not written as/],
    ['a size written with an exponent', () => { const m = manifest().replace(`"size":${FILE.length}`, `"size":2.0e1`); return run(m, chain(m)); }, /size is not written as/],
    ['a signer attested to another organization', () => { const m = manifest(); return run(m, chain(m, {}, { identity: { included: true, signers: [otherOrgSigner] } })); }, /attested to organization/],
  ];
  it.each(refusals)('refuses %s, before reading the file', async (_why, go, message) => {
    const { r, fileSpy } = await go();
    expect(r.verdict).toBe('invalid');
    expect(r.reason).toMatch(message);
    expect(r.version).toBeNull();
    expect(fileSpy).not.toHaveBeenCalled();
  });

  it('refuses a different file', async () => {
    const m = manifest();
    const { r, fileSpy } = await run(m, chain(m), bytes(new TextEncoder().encode('the contract, forged!')));
    expect(r).toMatchObject({ verdict: 'invalid', reason: "the file's SHA-256 is not the witness's data ID" });
    expect(fileSpy).toHaveBeenCalledOnce();
  });

  it('refuses a file whose length is not the manifest size', async () => {
    const m = manifest({ size: FILE.length + 1 });
    const { r } = await run(m, chain(m));
    expect(r.reason).toMatch(/bytes; the manifest says/);
  });

  it('refuses a pin that is not an address before anything else', async () => {
    const m = manifest();
    await expect(run(m, chain(m), undefined, { ...TRUST, registry: 'nope' })).rejects.toThrow(/not a 0x address/);
  });

  it('refuses a Chain pack that repeats a member, nested or not, without running the Chain verifier', async () => {
    const m = manifest();
    for (const inner of ['{"a":1,"a":2}', '{"a":{"b":[{"c":1,"c":1}]}}']) {
      const { r, verifyChain } = await run(m, chain(m), undefined, undefined, buildVaultPack(m, inner));
      expect(r.reason).toMatch(/^chainPack: the member .* appears twice$/);
      expect(verifyChain).not.toHaveBeenCalled();
    }
    // Same names in different objects, and names repeated as values, are not repeats.
    const fine = await run(m, chain(m), undefined, undefined, buildVaultPack(m, '{"a":{"x":"a"},"b":{"x":["a","a"]},"c":"\\"x\\""}'));
    expect(fine.r.verdict).toBe('verified');
  });

  it('refuses a manifest that repeats a member before running the Chain verifier, whatever it would answer', async () => {
    const m = manifest().replace('"vaultId":"v-1"', '"vaultId":"v-1","vaultId":"v-9"');
    const { r, verifyChain } = await run(m, { ...chain(m), verdict: 'inconclusive', reason: 'anchor not finalized' });
    expect(r).toMatchObject({ verdict: 'invalid', reason: 'manifest: the member "vaultId" appears twice' });
    expect(verifyChain).not.toHaveBeenCalled();
  });

  it('reads deeply nested documents that JSON.parse accepts', async () => {
    const deep = '['.repeat(5000) + ']'.repeat(5000);
    const m = manifest({ extension: 'x' }).replace('"x"', deep);
    const { r } = await run(m, chain(m));
    expect(r.verdict).toBe('verified');
  });

  it('refuses a deeply nested schema without failing to say why', async () => {
    const m = manifest().replace('"witnium-vault/version/2"', '['.repeat(20000) + ']'.repeat(20000));
    const { r } = await run(m, chain(m));
    expect(r).toMatchObject({ verdict: 'invalid', reason: 'manifest: schema is not a string' });
  });

  it('keeps no copy of the manifest in the result, so it always serializes', async () => {
    const deep = '['.repeat(20000) + ']'.repeat(20000);
    const m = manifest({ extension: 'x' }).replace('"x"', deep);
    const { r } = await run(m, chain(m));
    expect(r.verdict).toBe('verified');
    expect(() => JSON.stringify(r, null, 2)).not.toThrow();
  });

  it('reads the top-level size, not a nested one, whatever the order', async () => {
    const m = JSON.stringify({ before: { size: 1.5 }, ...JSON.parse(manifest()), after: { size: 2.5e3 } });
    const { r } = await run(m, chain(m));
    expect(r.verdict).toBe('verified');
  });

  it('reports a malformed pack, and a Chain pack that is not JSON, without running the Chain verifier', async () => {
    const m = manifest();
    const a = await run(m, chain(m), undefined, undefined, '{"format":"x"}');
    expect(a.r).toMatchObject({ verdict: 'invalid', chain: null });
    expect(a.verifyChain).not.toHaveBeenCalled();
    const b = await run(m, chain(m), undefined, undefined, buildVaultPack(m, 'not json'));
    expect(b.r).toMatchObject({ verdict: 'invalid', reason: 'chainPack: not JSON', chain: null });
    expect(b.verifyChain).not.toHaveBeenCalled();
  });

  it('runs @witnium/chain-verify itself in verifyVaultPack', async () => {
    const r = await verifyVaultPack(buildVaultPack(manifest(), '{}'), bytes(FILE), { trust: TRUST, chain: { trust: {} as never, ethereum: new Map() } });
    expect(r.verdict).toBe('invalid');
    expect(r.reason).toMatch(/^Chain pack: /);
    expect(r.chain?.verdict).toBe('invalid');
  });
});

describe('the command line', () => {
  const base = ['--pack', 'p', '--file', 'f', '--organization', ORG, '--registry', REGISTRY, '--trust', 't', '--ethereum-rpc', '1=https://rpc.example'];
  it('reads a complete command line', () => {
    expect(parseArgs([...base, '--json'])).toMatchObject({ pack: 'p', file: 'f', organizationId: ORG, registry: REGISTRY, json: true });
  });
  it('hands the RPC client the URL in its normal spelling', () => {
    expect(parseArgs([...base.slice(0, -1), '1=HTTPS://RPC.example/v3']).rpcs.get(1)).toBe('https://rpc.example/v3');
  });
  it.each([
    ['a flag taken as a value', ['--pack', '--json', ...base.slice(2)]],
    ['a malformed registry', base.map((a) => (a === REGISTRY ? '0x12' : a))],
    ['an RPC that is not a URL', [...base.slice(0, -1), '1=http://']],
    ['an empty organization', base.map((a) => (a === ORG ? '' : a))],
    ['an RPC URL with credentials', [...base.slice(0, -1), '1=https://user:secret@rpc.example']],
    ['an unsafe chain id', [...base.slice(0, -1), '99999999999999999999=https://rpc.example']],
    ['a repeated flag', [...base, '--file', 'g']],
    ['a missing flag', base.slice(2)],
  ])('refuses %s', (_why, argv) => {
    expect(() => parseArgs(argv)).toThrow();
  });
});
