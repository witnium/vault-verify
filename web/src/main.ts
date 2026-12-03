/**
 * The verification page: the Evidence Pack and the file are read in the browser,
 * verified with @witnium/vault-verify and @witnium/chain-verify exactly as the command
 * line does, and explained in plain language. The only network access is the
 * Ethereum RPC endpoint the reader enters.
 */
import { JsonRpcEthereumClient, parseTrustConfig, type EthereumClient } from '@witnium/chain-verify';
import trustJson from '@witnium/chain-verify/trust/witnium-trust.json' with { type: 'json' };
import { parseVaultPack, readManifest, verifyVaultPack, PackFormatError } from '../../src/index.js';
import { ADDRESS } from '../../src/bind.js';
import { report, type Pins } from './report.js';
import { el, toDom } from './dom.js';
import { guarded, SUGGESTED_RPCS } from './endpoint.js';
import { createSHA256 } from 'hash-wasm';

declare const BUILD: { vaultVerify: string; chainVerify: string; trustSha256: string; commit: string; release: string; sha256sums: string };

/** What the page learned from the pack before verifying: shown so the reader can compare it with their records. */
type Named = { organizationId: string; registry: string; chainIds: number[] };

const CHAIN_NAMES: Record<number, string> = { 1: 'Ethereum mainnet', 11155111: 'Ethereum Sepolia (test network)' };

const state: {
  packText: string | null;
  packName: string | null;
  file: File | null;
  named: Named | null;
  /** Per field: copied from the pack with "Use these" and not edited since. */
  fromPack: { organization: boolean; registry: boolean };
  /** Each change of input starts a new run; a result from an older run is dropped. */
  run: number;
  /** Each pack selection; a read that finishes after a later selection is dropped. */
  packRead: number;
} = {
  packText: null,
  packName: null,
  file: null,
  named: null,
  fromPack: { organization: false, registry: false },
  run: 0,
  packRead: 0,
};

const $ = <T extends HTMLElement>(id: string) => {
  const e = document.getElementById(id);
  if (!e) throw new Error(`the page has no #${id}`);
  return e as T;
};

/** The pack's text, refusing bytes that are not UTF-8 (SPEC §1), as the command line does. */
async function utf8(file: File): Promise<string> {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
}

/** What the pack names, read without trusting it: for display and for the reader to compare. */
function inspect(packText: string): Named {
  const pack = parseVaultPack(packText);
  const manifest = readManifest(pack.manifest);
  const chain = JSON.parse(pack.chainPack) as { witness?: { contractAddress?: unknown }; inclusions?: { ethereumChainId?: unknown }[] };
  const registry = chain.witness?.contractAddress;
  if (typeof registry !== 'string' || !ADDRESS.test(registry)) throw new PackFormatError('the Chain pack names no registry address');
  // Endpoints are asked for only on chains the trust file pins: an anchor on any other chain is
  // the verifier's to refuse, and it needs no endpoint to do so.
  const named = new Set((chain.inclusions ?? []).map((i) => i.ethereumChainId));
  const chainIds = TRUSTED_CHAINS.filter((c) => named.has(c));
  return { organizationId: manifest.organizationId, registry, chainIds };
}

/** Every Ethereum chain the trust file pins anchor contracts on. */
const TRUSTED_CHAINS = [...new Set(parseTrustConfig(trustJson).anchors.map((a) => a.chainId))];

/**
 * An endpoint for each chain the pack's anchors are on (required), and for the
 * other trusted chains (optional: a ChainAnchorV3 supplement can refer to an
 * earlier anchor there, and the verifier then needs that chain too).
 */
function showRpcFields(required: number[]) {
  const box = $('rpcs');
  box.replaceChildren();
  for (const id of [...required, ...TRUSTED_CHAINS.filter((c) => !required.includes(c))]) {
    const optional = !required.includes(id);
    const input = el('input', { type: 'url', id: `rpc-${id}`, placeholder: 'https://…', autocomplete: 'off', spellcheck: 'false' });
    input.addEventListener('input', changed);
    const suggestions = (SUGGESTED_RPCS[id] ?? []).map((url) => {
      const b = el('button', { type: 'button', class: 'chip' }, url.replace(/^https:\/\//, ''));
      b.addEventListener('click', () => {
        input.value = url;
        changed();
      });
      return b;
    });
    box.append(
      el('label', { for: `rpc-${id}` }, `${CHAIN_NAMES[id] ?? `Ethereum chain ${id}`} RPC endpoint`, optional ? el('span', { class: 'hint' }, ' (optional: only if the result asks for it)') : ''),
      input,
      suggestions.length ? el('div', { class: 'chips' }, el('span', { class: 'hint' }, 'Public endpoints that work:'), ...suggestions) : '',
    );
  }
}

function rpcs(): Map<number, string> | null {
  const required = state.named?.chainIds ?? [];
  const out = new Map<number, string>();
  for (const id of [...required, ...TRUSTED_CHAINS.filter((c) => !required.includes(c))]) {
    const v = $<HTMLInputElement>(`rpc-${id}`).value.trim();
    if (v === '' && !required.includes(id)) continue;
    try {
      const u = new URL(v);
      if (u.protocol !== 'https:' || u.username || u.password) return null;
      out.set(id, u.href);
    } catch {
      return null;
    }
  }
  return out;
}

function pins(): Pins | null {
  const organizationId = $<HTMLInputElement>('organization').value.trim();
  const registry = $<HTMLInputElement>('registry').value.trim();
  if (!organizationId || !ADDRESS.test(registry)) return null;
  return { organizationId, registry, organizationFromPack: state.fromPack.organization, registryFromPack: state.fromPack.registry };
}

/** Any change of input: a shown or pending result no longer describes what is on the page. */
function changed() {
  state.run++;
  $('result').replaceChildren();
  $('actions').hidden = true;
  $('verify').textContent = 'Verify';
  refresh();
}

function refresh() {
  $<HTMLButtonElement>('verify').disabled = !(state.packText && state.file && pins() && rpcs());
}

async function takePack(f: File) {
  const status = $('pack-status');
  const read = ++state.packRead;
  state.packText = state.named = null;
  // A pin taken from the previous pack is that pack's word, not this one's or the reader's.
  for (const id of ['organization', 'registry'] as const) {
    if (state.fromPack[id]) {
      $<HTMLInputElement>(id).value = '';
      state.fromPack[id] = false;
    }
  }
  $('pins').hidden = true;
  changed();
  status.textContent = `Reading ${f.name}…`;
  try {
    const text = await utf8(f);
    if (read !== state.packRead) return;
    state.named = inspect(text);
    state.packText = text;
    state.packName = f.name;
    status.replaceChildren(el('strong', {}, f.name), ` · ${f.size.toLocaleString('en')} bytes · Evidence Pack format 3`);
    $('named-org').textContent = state.named.organizationId;
    $('named-registry').textContent = state.named.registry;
    $('pins').hidden = false;
    showRpcFields(state.named.chainIds);
  } catch (e) {
    if (read !== state.packRead) return;
    status.replaceChildren(el('span', { class: 'bad' }, `${f.name}: not a readable Evidence Pack (${(e as Error).message})`));
  }
  changed();
}

function takeFile(f: File) {
  state.file = f;
  $('file-status').replaceChildren(el('strong', {}, f.name), ` · ${f.size.toLocaleString('en')} bytes`);
  changed();
}

function dropZone(zoneId: string, inputId: string, take: (f: File) => void) {
  const zone = $(zoneId);
  const input = $<HTMLInputElement>(inputId);
  zone.addEventListener('click', () => input.click());
  zone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') input.click();
  });
  input.addEventListener('change', () => input.files?.[0] && take(input.files[0]));
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    zone.classList.add('over');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('over');
    const f = e.dataTransfer?.files[0];
    if (f) take(f);
  });
}

/** The dropped file's SHA-256, computed here for the reader to compare: shown whatever the verdict. */
async function sha256(file: File): Promise<string> {
  const h = await createSHA256();
  h.init();
  for await (const c of chunks(file)()) h.update(c);
  return h.digest('hex');
}

/** The file's bytes in chunks, read only when the verifier asks (after every other check). */
function chunks(file: File) {
  return async function* () {
    const reader = file.stream().getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  };
}

async function verify() {
  // Everything this run reports on is fixed here; later changes start a new run.
  const pins_ = pins();
  const endpoints = rpcs();
  const { packText, packName, file } = state;
  if (!packText || !packName || !file || !pins_ || !endpoints) return;
  const run = ++state.run;
  const button = $<HTMLButtonElement>('verify');
  button.disabled = true;
  button.textContent = 'Verifying…';
  const out = $('result');
  $('actions').hidden = true;
  out.replaceChildren(el('p', { class: 'hint' }, 'Checking the file, the manifest, Witnium Chain’s blocks and the Ethereum anchor. This reads Ethereum through your endpoint and can take a minute.'));
  try {
    const ethereum = new Map<number, EthereumClient>();
    for (const [id, url] of endpoints) ethereum.set(id, guarded((u) => new JsonRpcEthereumClient(u), id, url));
    // The verifier reads the file last, and only if every other check passed. The page hashes
    // the same bytes as they pass, so a large file is read once; only when the verifier stopped
    // before the file does the page read it itself, for the report.
    const seen = await createSHA256();
    seen.init();
    let read = false;
    const r = await verifyVaultPack(
      packText,
      async function* () {
        for await (const c of chunks(file)()) {
          seen.update(c);
          yield c;
        }
        read = true;
      },
      {
        trust: { organizationId: pins_.organizationId, registry: pins_.registry },
        chain: { trust: parseTrustConfig(trustJson), ethereum },
      },
    );
    const fileSha256 = read ? seen.digest('hex') : await sha256(file);
    if (run !== state.run) return;
    out.replaceChildren(toDom(report(r, { pins: pins_, fileName: file.name, fileSha256, packName, endpoints, build: BUILD })));
    $('actions').hidden = false;
  } catch (e) {
    if (run !== state.run) return;
    out.replaceChildren(el('p', { class: 'bad' }, `The verifier stopped: ${(e as Error).message}`));
  }
  button.textContent = 'Verify';
  refresh();
  out.scrollIntoView({ behavior: 'smooth' });
}

dropZone('pack-zone', 'pack-input', (f) => void takePack(f));
dropZone('file-zone', 'file-input', takeFile);
for (const id of ['organization', 'registry'] as const) {
  $(id).addEventListener('input', () => {
    state.fromPack[id] = false;
    changed();
  });
}
$('use-named').addEventListener('click', () => {
  if (!state.named) return;
  $<HTMLInputElement>('organization').value = state.named.organizationId;
  $<HTMLInputElement>('registry').value = state.named.registry;
  state.fromPack = { organization: true, registry: true };
  changed();
});
$('verify').addEventListener('click', () => void verify());
$('print').addEventListener('click', () => window.print());
// The page cannot show its own SHA-256 (it would change the page); the release beside it does.
$('build').replaceChildren(
  `@witnium/vault-verify ${BUILD.vaultVerify} · @witnium/chain-verify ${BUILD.chainVerify} · trust file SHA-256 ${BUILD.trustSha256.slice(0, 16)}… · source ${BUILD.commit} · `,
  el('a', { href: BUILD.release, rel: 'noopener' }, 'this release'),
  ' and its ',
  el('a', { href: BUILD.sha256sums, rel: 'noopener' }, 'SHA256SUMS'),
  ': compare this file’s SHA-256 with it.',
);
