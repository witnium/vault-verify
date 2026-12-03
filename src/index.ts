/**
 * @witnium/vault-verify: verifies Witnium Vault Evidence Packs (format 3)
 * without Witnium: it checks Witnium Vault's layer, the file and its manifest,
 * and hands the embedded Chain pack to @witnium/chain-verify, whose only network
 * access is the Ethereum RPC the caller supplies. See SPEC.md.
 */
export { VAULT_PACK_FORMAT, buildVaultPack, parseVaultPack, PackFormatError, type VaultPack } from './pack.js';
export { bindManifest, readManifest, BindingError, type VaultTrust, type VersionFacts } from './bind.js';
export {
  verifyVaultPack,
  verifyLayers,
  type FileBytes,
  type VaultVerificationResult,
  type VaultVerifyOptions,
} from './verify.js';
