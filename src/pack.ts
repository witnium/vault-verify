/** SPEC §1: the Witnium Vault Evidence Pack, format 3. */

export const VAULT_PACK_FORMAT = 'witnium-vault-pack/3';

export type VaultPack = {
  format: typeof VAULT_PACK_FORMAT;
  /** The manifest's exact bytes, as UTF-8 text. */
  manifest: string;
  /** The Chain verification pack's exact bytes, as UTF-8 text. */
  chainPack: string;
};

export class PackFormatError extends Error {}

/** A lone UTF-16 surrogate: text no UTF-8 byte sequence encodes. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** SPEC §1: the one text of a pack, `JSON.stringify` of its members in this order. */
export function buildVaultPack(manifest: string, chainPack: string): string {
  for (const [name, s] of [['manifest', manifest], ['chainPack', chainPack]] as const) {
    if (LONE_SURROGATE.test(s)) throw new PackFormatError(`${name}: not well-formed Unicode`);
  }
  const pack: VaultPack = { format: VAULT_PACK_FORMAT, manifest, chainPack };
  return JSON.stringify(pack);
}

/**
 * SPEC §4.1. The text must be exactly what `buildVaultPack` makes of its
 * members, so a pack has one reading: no whitespace, no other order, no
 * duplicate or extra members.
 */
export function parseVaultPack(text: string): VaultPack {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new PackFormatError('the pack is not JSON');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new PackFormatError('the pack is not a JSON object');
  }
  const { format, manifest, chainPack } = value as Record<string, unknown>;
  if (typeof format !== 'string') throw new PackFormatError('format is not a string');
  if (format !== VAULT_PACK_FORMAT) throw new PackFormatError(`unknown format ${JSON.stringify(format)}`);
  if (typeof manifest !== 'string') throw new PackFormatError('manifest: not a string');
  if (typeof chainPack !== 'string') throw new PackFormatError('chainPack: not a string');
  if (buildVaultPack(manifest, chainPack) !== text) {
    throw new PackFormatError('the pack is not in its one form: {"format","manifest","chainPack"}, as JSON.stringify writes it');
  }
  return { format, manifest, chainPack };
}
