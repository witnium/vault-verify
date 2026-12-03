import type { VerificationResult } from '@witnium/chain-verify';
import { JsonError, parseStrict } from './json.js';

/** SPEC §3: pins from a source other than the pack. */
export type VaultTrust = {
  organizationId: string;
  /** The organization's Witnium Vault registry on Witnium Chain (0x address). */
  registry: string;
};

/** SPEC §2: what the manifest states about the version. */
export type VersionFacts = {
  schema: 'witnium-vault/version/1' | 'witnium-vault/version/2';
  organizationId: string;
  vaultId: string;
  fileId: string;
  versionId: string;
  sha256: string;
  size: number;
  /**
   * Schema /2: the version before it, or null for a file's first version.
   * Schema /1 manifests do not say, so this is `unknown` for them.
   */
  previous: { versionId: string; manifestSha256: string } | null | 'unknown';
  createdAt: string;
  createdBy: string;
};

export class BindingError extends Error {}

const HEX64 = /^[0-9a-f]{64}$/;
export const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const SCHEMAS = ['witnium-vault/version/1', 'witnium-vault/version/2'] as const;

function text(m: Record<string, unknown>, key: string): string {
  const v = m[key];
  if (typeof v !== 'string' || v.length === 0) throw new BindingError(`manifest: ${key} is not a nonempty string`);
  return v;
}

/** SPEC §2: the members the verifier reads, each with its type checked. */
export function readManifest(manifestText: string): VersionFacts {
  let value: unknown;
  let sources: Map<string, string>;
  try {
    ({ value, sources } = parseStrict(manifestText, ['size']));
  } catch (e) {
    if (e instanceof JsonError) throw new BindingError(`manifest: ${e.message}`);
    throw e;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new BindingError('manifest: not a JSON object');
  }
  const m = value as Record<string, unknown>;
  const schema = m.schema;
  if (!SCHEMAS.includes(schema as (typeof SCHEMAS)[number])) {
    throw new BindingError(typeof schema === 'string' ? `manifest: unknown schema ${JSON.stringify(schema)}` : 'manifest: schema is not a string');
  }
  const sha256 = text(m, 'sha256');
  if (!HEX64.test(sha256)) throw new BindingError('manifest: sha256 is not 64 lowercase hex');
  // Exactly as written: JSON.parse rounds 1.0000000000000001 to 1.
  const size = m.size;
  if (typeof size !== 'number' || !/^(0|[1-9][0-9]*)$/.test(sources.get('size') ?? '') || !Number.isSafeInteger(size)) {
    throw new BindingError('manifest: size is not written as a nonnegative integer');
  }
  let previous: VersionFacts['previous'];
  if (schema === 'witnium-vault/version/1') {
    if ('previous' in m) throw new BindingError('manifest: a schema /1 manifest has no previous');
    previous = 'unknown';
  } else {
    const p = m.previous;
    if (p === null) {
      previous = null;
    } else if (typeof p === 'object' && p !== null && !Array.isArray(p)) {
      const link = p as Record<string, unknown>;
      if (typeof link.versionId !== 'string' || link.versionId.length === 0) {
        throw new BindingError('manifest: previous.versionId is not a nonempty string');
      }
      if (typeof link.manifestSha256 !== 'string' || !HEX64.test(link.manifestSha256)) {
        throw new BindingError('manifest: previous.manifestSha256 is not 64 lowercase hex');
      }
      previous = { versionId: link.versionId, manifestSha256: link.manifestSha256 };
    } else {
      throw new BindingError('manifest: previous is neither null nor a link');
    }
  }
  return {
    schema: schema as VersionFacts['schema'],
    organizationId: text(m, 'organizationId'),
    vaultId: text(m, 'vaultId'),
    fileId: text(m, 'fileId'),
    versionId: text(m, 'versionId'),
    sha256,
    size,
    previous,
    createdAt: text(m, 'createdAt'),
    createdBy: text(m, 'createdBy'),
  };
}

/**
 * SPEC §4.3–§4.7: binds a verified Chain result to this manifest under the
 * pins. `manifestSha256` is computed by the caller over the manifest's exact
 * UTF-8 bytes. The file is checked after this (§4.8). Throws BindingError on
 * the first rule that fails.
 */
export function bindManifest(
  chain: VerificationResult,
  manifestText: string,
  manifestSha256: string,
  trust: VaultTrust,
): VersionFacts {
  if (chain.verdict !== 'verified') throw new Error('bindManifest needs a verified Chain result');
  const w = chain.witness;
  if (!w) throw new Error('a verified Chain result without a witness');
  if (w.registryVersion !== 5 || w.capability !== 'full') {
    throw new BindingError(
      `the witness is on a registry v${w.registryVersion} (${w.capability}), which does not sign the metadata commitment`,
    );
  }
  for (const field of ['dataId', 'metadataCommitment']) {
    if (w.unsignedFields.includes(field)) throw new BindingError(`the witness's ${field} is not signed`);
  }
  if (w.contractAddress.toLowerCase() !== trust.registry.toLowerCase()) {
    throw new BindingError(`the witness is on registry ${w.contractAddress}, not the pinned ${trust.registry}`);
  }
  if (manifestSha256 !== w.metadataCommitment) {
    throw new BindingError("the manifest's SHA-256 is not the witness's metadata commitment");
  }
  const facts = readManifest(manifestText);
  if (facts.organizationId !== trust.organizationId) {
    throw new BindingError(`the manifest names organization ${facts.organizationId}, not the pinned ${trust.organizationId}`);
  }
  if (facts.sha256 !== w.dataId) throw new BindingError("the manifest's sha256 is not the witness's data ID");
  if (chain.identity?.included) {
    for (const s of chain.identity.signers) {
      if (s.attestation === 'valid' && s.orgId !== trust.organizationId) {
        throw new BindingError(`signer ${s.pubKey} is attested to organization ${s.orgId}, not the pinned one`);
      }
    }
  }
  return facts;
}
