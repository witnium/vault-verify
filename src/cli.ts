#!/usr/bin/env node
/**
 * witnium-vault-verify: verify a Witnium Vault Evidence Pack against its file.
 * Exit codes as @witnium/chain-verify: 0 verified, 1 invalid, 3 inconclusive, 2 usage.
 */
import { createReadStream, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { JsonRpcEthereumClient, parseTrustConfig, type EthereumClient } from '@witnium/chain-verify';
// The Chain verifier's own account of the Chain layer, so it is said one way only.
import { render as renderChain } from '@witnium/chain-verify/dist/cli.js';
import { ADDRESS } from './bind.js';
import { verifyVaultPack, type VaultVerificationResult } from './verify.js';

const USAGE =
  'usage: witnium-vault-verify --pack <pack.json> --file <file> --organization <id> --registry <0x address> ' +
  '--trust <chain-trust.json> --ethereum-rpc <chainId>=<url> [--ethereum-rpc ...] [--json]';

export type CliArgs = {
  pack: string;
  file: string;
  organizationId: string;
  registry: string;
  trust: string;
  rpcs: Map<number, string>;
  json: boolean;
};

const VALUED = ['--pack', '--file', '--organization', '--registry', '--trust'];

export function parseArgs(argv: string[]): CliArgs {
  const one: Record<string, string> = {};
  const rpcs = new Map<number, string>();
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const value = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === '--json') {
      if (json) throw new Error('--json given twice');
      json = true;
    } else if (a === '--ethereum-rpc') {
      const m = /^([1-9][0-9]*)=(.+)$/.exec(value());
      const chainId = Number(m?.[1]);
      if (!m || !Number.isSafeInteger(chainId)) throw new Error('--ethereum-rpc must be <chainId>=<http(s) url>');
      let url: URL;
      try {
        url = new URL(m[2]!);
      } catch {
        throw new Error(`--ethereum-rpc: ${m[2]} is not a URL`);
      }
      if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('--ethereum-rpc must be an http(s) URL');
      if (url.username || url.password) throw new Error('--ethereum-rpc must not carry credentials in the URL');
      if (rpcs.has(chainId)) throw new Error(`--ethereum-rpc given twice for chain ${chainId}`);
      rpcs.set(chainId, url.href);
    } else if (VALUED.includes(a)) {
      if (a in one) throw new Error(`${a} given twice`);
      one[a] = value();
    } else throw new Error(`unknown argument ${a}`);
  }
  for (const a of VALUED) if (!(a in one)) throw new Error(`${a} is required`);
  if (!ADDRESS.test(one['--registry']!)) throw new Error('--registry must be a 0x address');
  if (one['--organization']!.length === 0) throw new Error('--organization must not be empty');
  if (rpcs.size === 0) throw new Error('at least one --ethereum-rpc is required');
  return {
    pack: one['--pack']!,
    file: one['--file']!,
    organizationId: one['--organization']!,
    registry: one['--registry']!,
    trust: one['--trust']!,
    rpcs,
    json,
  };
}

export function render(r: VaultVerificationResult): string {
  const lines = [`verdict: ${r.verdict.toUpperCase()}${r.reason ? ` (${r.reason})` : ''}`];
  const v = r.version;
  if (v) {
    lines.push(
      `version ${v.versionId} of file ${v.fileId} in vault ${v.vaultId}, organization ${v.organizationId}`,
      `  file SHA-256 ${v.sha256}, ${v.size} bytes`,
      `  the manifest says: stored ${v.createdAt} by ${v.createdBy}`,
      v.previous === 'unknown'
        ? '  previous version: not stated (schema /1 manifest)'
        : v.previous
          ? `  previous version ${v.previous.versionId}, manifest SHA-256 ${v.previous.manifestSha256} (verify its own pack to rely on it)`
          : '  first version of the file',
    );
  }
  if (r.chain) lines.push('', 'Chain layer (@witnium/chain-verify):', renderChain(r.chain));
  return lines.join('\n');
}

/** Decodes UTF-8, refusing bytes that are not (SPEC §1: the pack is UTF-8 text). */
function utf8(bytes: Uint8Array, what: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error(`${what} is not UTF-8`);
  }
}

export async function main(argv: string[]): Promise<number> {
  let args: CliArgs;
  let packBytes: Uint8Array;
  let trust;
  try {
    args = parseArgs(argv);
    packBytes = readFileSync(args.pack);
    trust = parseTrustConfig(JSON.parse(utf8(readFileSync(args.trust), args.trust)));
  } catch (e) {
    process.stderr.write(`${(e as Error).message}\n${USAGE}\n`);
    return 2;
  }
  let packText: string | null;
  try {
    packText = utf8(packBytes, 'the pack');
  } catch {
    packText = null;
  }
  const ethereum = new Map<number, EthereumClient>();
  for (const [chainId, url] of args.rpcs) ethereum.set(chainId, new JsonRpcEthereumClient(url));
  // A pack that is not UTF-8 is outside SPEC §1: an invalid pack, not a usage error.
  const result: VaultVerificationResult =
    packText === null
      ? { verdict: 'invalid', reason: 'the pack is not UTF-8', version: null, chain: null }
      : await verifyVaultPack(packText, () => createReadStream(args.file), {
          trust: { organizationId: args.organizationId, registry: args.registry },
          chain: { trust, ethereum },
        });
  process.stdout.write((args.json ? JSON.stringify(result, null, 2) : render(result)) + '\n');
  return result.verdict === 'verified' ? 0 : result.verdict === 'invalid' ? 1 : 3;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      process.stderr.write(`${(e as Error).stack ?? String(e)}\n`);
      process.exitCode = 2;
    },
  );
}
