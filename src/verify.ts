import { createSHA256 } from 'hash-wasm';
import { verifyPack, type VerificationResult, type VerifyOptions } from '@witnium/chain-verify';
import { ADDRESS, BindingError, bindManifest, type VaultTrust, type VersionFacts } from './bind.js';
import { JsonError, parseStrict } from './json.js';
import { PackFormatError, parseVaultPack } from './pack.js';

export type VaultVerificationResult = {
  /** As in @witnium/chain-verify: inconclusive is never a success. */
  verdict: 'verified' | 'invalid' | 'inconclusive';
  /** Why the verdict is not `verified`. */
  reason: string | null;
  /** The manifest's statements, once bound (verified only). */
  version: VersionFacts | null;
  /** The Chain verifier's full result, null when the pack was malformed before it ran. */
  chain: VerificationResult | null;
};

export type VaultVerifyOptions = {
  trust: VaultTrust;
  /** For the embedded Chain pack: the @witnium/chain-verify trust file and Ethereum clients. */
  chain: VerifyOptions;
};

/** The file's bytes, read only once every other check has passed (SPEC §4.8). */
export type FileBytes = () => AsyncIterable<Uint8Array>;

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

async function digest(chunks: AsyncIterable<Uint8Array>): Promise<{ sha256: string; size: number }> {
  const hasher = await createSHA256();
  hasher.init();
  let size = 0;
  for await (const chunk of chunks) {
    hasher.update(chunk);
    size += chunk.length;
  }
  return { sha256: hasher.digest('hex'), size };
}

const fail = (reason: string, chain: VerificationResult | null): VaultVerificationResult => ({
  verdict: 'invalid',
  reason,
  version: null,
  chain,
});

/**
 * SPEC §4 with the Chain verifier passed in. `verifyVaultPack` is this with
 * @witnium/chain-verify; a service that keeps one configured Chain verifier passes
 * that, and tests pass a stand-in to reach the binding steps.
 */
export async function verifyLayers(
  packText: string,
  file: FileBytes,
  trust: VaultTrust,
  verifyChain: (chainPack: unknown) => Promise<VerificationResult>,
): Promise<VaultVerificationResult> {
  if (!ADDRESS.test(trust.registry)) throw new Error('trust: registry is not a 0x address');
  if (trust.organizationId.length === 0) throw new Error('trust: organizationId is empty');
  let pack;
  try {
    pack = parseVaultPack(packText);
  } catch (e) {
    if (e instanceof PackFormatError) return fail(e.message, null);
    throw e;
  }
  // §4.1: both embedded documents are JSON without repeated members, before anything runs.
  let inner: unknown;
  try {
    parseStrict(pack.manifest);
  } catch (e) {
    if (e instanceof JsonError) return fail(`manifest: ${e.message}`, null);
    throw e;
  }
  try {
    inner = parseStrict(pack.chainPack).value;
  } catch (e) {
    if (e instanceof JsonError) return fail(`chainPack: ${e.message}`, null);
    throw e;
  }
  const chain = await verifyChain(inner);
  if (chain.verdict !== 'verified') {
    return { verdict: chain.verdict, reason: `Chain pack: ${chain.reason}`, version: null, chain };
  }
  const manifestSha256 = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pack.manifest))));
  let version: VersionFacts;
  try {
    version = bindManifest(chain, pack.manifest, manifestSha256, trust);
  } catch (e) {
    if (e instanceof BindingError) return fail(e.message, chain);
    throw e;
  }
  const actual = await digest(file());
  if (actual.sha256 !== version.sha256) return fail("the file's SHA-256 is not the witness's data ID", chain);
  if (actual.size !== version.size) return fail(`the file is ${actual.size} bytes; the manifest says ${version.size}`, chain);
  return { verdict: 'verified', reason: null, version, chain };
}

/** SPEC §4: verify a Witnium Vault pack against the file it covers. */
export function verifyVaultPack(packText: string, file: FileBytes, options: VaultVerifyOptions): Promise<VaultVerificationResult> {
  return verifyLayers(packText, file, options.trust, (inner) => verifyPack(inner, options.chain));
}
