/**
 * The verification result in plain language: what was proven, how, and what it
 * rests on. Every value comes from the verifier's result or the reader's own
 * inputs; nothing is taken from the pack unverified.
 */
import { describeRef, type VerificationResult } from '@witnium/chain-verify';
import type { VaultVerificationResult } from '../../src/index.js';
import { h as el, type Child, type VNode } from './tree.js';
import { NOT_SHOWN, suggestedHost } from './endpoint.js';

export type Pins = { organizationId: string; registry: string; organizationFromPack: boolean; registryFromPack: boolean };
type Context = {
  pins: Pins;
  fileName: string;
  /** Computed by the page from the dropped file, independently of the verifier. */
  fileSha256: string;
  packName: string;
  endpoints: Map<number, string>;
  build: { vaultVerify: string; chainVerify: string; trustSha256: string; commit: string };
};
type Witness = NonNullable<VerificationResult['witness']>;
type Owner = NonNullable<VerificationResult['ownerCustody']>;

const utc = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'medium', timeZone: 'UTC' }) + ' UTC';
const iso = (s: string) => {
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'medium', timeZone: 'UTC' }) + ' UTC';
};
const hours = (seconds: number) => (seconds < 7200 ? `${Math.round(seconds / 60)} minutes` : `${(seconds / 3600).toFixed(1)} hours`);
const hex0x = (h: string) => (h.startsWith('0x') ? h : `0x${h}`);
const ETHERSCAN: Record<number, string> = { 1: 'https://etherscan.io', 11155111: 'https://sepolia.etherscan.io' };

const code = (s: string) => el('code', {}, s);
const row = (label: string, ...value: Child[]) => el('div', { class: 'row' }, el('dt', {}, label), el('dd', {}, ...value));
const facts = (...rows: VNode[]) => el('dl', {}, ...rows);
const step = (n: number, title: string, plain: string, ...body: Child[]) =>
  el('section', { class: 'step' }, el('h3', {}, el('span', { class: 'n' }, String(n)), el('span', { class: 'ok' }, '✓'), title), el('p', {}, plain), ...body);
const link = (href: string, text: string) => el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);

const CUSTODY: Record<Extract<Owner, { attestation: 'valid' }>['custody'], string> = {
  'vendor-managed': 'Witnium holds the registry’s owner key on the organization’s behalf (vendor-managed).',
  'customer-declared': 'The organization declared that it holds the registry’s owner key itself.',
};

function verdictBanner(r: VaultVerificationResult): VNode {
  const v = r.verdict;
  const title = v === 'verified' ? 'Verified' : v === 'invalid' ? 'Not verified' : 'Could not finish';
  const text =
    v === 'verified'
      ? 'Every check passed. The file, the manifest signed with it, its witness on Witnium Chain and the Ethereum anchor all agree.'
      : v === 'invalid'
        ? 'A check failed: the pack does not prove what it claims for this file and these pins.'
        : 'The verifier could not read what it needs from Ethereum (the endpoint refused or failed, or the anchor is not final yet). This is not a failure of the evidence: try again, or another endpoint.';
  return el('div', { class: `banner ${v}` }, el('h2', {}, title), el('p', {}, text), r.reason ? el('p', { class: 'reason' }, 'Reason: ', code(r.reason)) : null);
}

/** Every signer the verifier checked, each with how it became a signing key: which keys signed, not who held them. */
function signerRows(w: Witness): VNode[] {
  return w.signers.map((s, i) =>
    row(
      w.signers.length === 1 ? 'Signing key' : `Signing key ${i + 1} of ${w.signers.length}`,
      code(hex0x(s.pubKey)),
      s.authorization === 'constructor'
        ? ' (set when the registry was created)'
        : ` (added by an owner-signed operation in Witnium Chain block ${s.addedAt.block.toLocaleString('en')})`,
    ),
  );
}

function identityRows(r: VerificationResult): VNode[] {
  if (!r.identity || !r.identity.included) return [row('Who the signer acted for', 'Not included in this pack.')];
  return r.identity.signers.map((id) =>
    row(
      'Who the signer acted for',
      id.attestation === 'none'
        ? `No attestation for key ${hex0x(id.pubKey)}.`
        : id.purpose === 'witnium-vault'
          ? `Witnium attests that Witnium Vault signed on behalf of user ${id.userId} of organization ${id.orgId}. This names the person Witnium Vault acted for; it is not that person’s own signature.`
          : `Witnium attests that the key belongs to user ${id.userId} of organization ${id.orgId}.`,
    ),
  );
}

export function report(r: VaultVerificationResult, ctx: Context): VNode {
  const out = el('article', { class: 'report' }, verdictBanner(r));
  const c = r.chain;
  const v = r.version;
  if (r.verdict === 'verified' && c && v && c.witness && c.provenUpperBound) {
    const w = c.witness;
    const bound = c.provenUpperBound;
    out.children.push(
      el(
        'p',
        { class: 'headline' },
        'This file existed, exactly as it is, no later than ',
        el('strong', {}, utc(bound.ethereumTime)),
        '.',
      ),
      el(
        'p',
        { class: 'sub' },
        `That time comes from Ethereum, not from Witnium: it is the time of the Ethereum block that recorded the anchor containing this file’s witness. The signed manifest describes it as version ${v.versionId}, stored ${iso(v.createdAt)}.`,
      ),
      step(
        1,
        'The file is the one that was witnessed',
        'The verifier computed the file’s SHA-256 fingerprint here, in your browser, and it equals the fingerprint the witness signed. Changing a single bit of the file would change the fingerprint completely.',
        facts(row('File', ctx.fileName), row('SHA-256', code(v.sha256)), row('Size', `${v.size.toLocaleString('en')} bytes`)),
      ),
      step(
        2,
        'What the signed manifest states',
        'The manifest is the record signed together with the file: its own SHA-256 is part of what the witness signed, so not a character of it can change. These are its statements. The proof is that they were signed by the key in step 3, not who wrote them; they are as good as that key’s authority.',
        facts(
          row('Organization', code(v.organizationId)),
          row('Vault', code(v.vaultId)),
          row('File', code(v.fileId)),
          row('Version', code(v.versionId)),
          row('Stored', iso(v.createdAt), ' by user ', code(v.createdBy)),
          row(
            'Previous version',
            v.previous === 'unknown'
              ? 'Not stated (an older manifest format).'
              : v.previous
                ? el('span', {}, code(v.previous.versionId), '. Verify that version’s own Evidence Pack to rely on it; its manifest must have SHA-256 ', code(v.previous.manifestSha256), '.')
                : 'None: this is the file’s first version.',
          ),
        ),
      ),
      step(
        3,
        'The witness on Witnium Chain',
        'A key authorized on the organization’s registry signed the file’s fingerprint and the manifest’s fingerprint, and Witnium Chain recorded the signature in a block. The verifier checked the block headers, the validators’ seals and the transaction itself.',
        facts(
          row('Witness', code(hex0x(w.witnessId))),
          row('Registry', code(w.contractAddress), ` (version ${w.registryVersion}, ${w.registry.contractId})`),
          row('Witnium Chain block', `${w.besuBlockNumber.toLocaleString('en')}, at ${utc(w.besuBlockTime)}`),
          ...signerRows(w),
          ...identityRows(c),
          row('Owner key', c.ownerCustody?.attestation === 'valid' ? CUSTODY[c.ownerCustody.custody] : 'Not attested in this pack.'),
        ),
        el(
          'p',
          { class: 'note' },
          'The block time above is asserted by Witnium Chain’s validators. Ethereum corroborates it, see step 4; the proven “no later than” time is the Ethereum one.',
        ),
      ),
      step(
        4,
        'The Ethereum anchor',
        'Witnium Chain regularly writes a single fingerprint of all its recent witnesses (a Merkle root) to a contract on Ethereum. The verifier read that contract through your Ethereum endpoint and checked that this witness is inside the anchored root.',
        ...c.inclusions.map((i) =>
          facts(
            row('Anchor', describeRef(i.anchor)),
            row(
              'Contract',
              ETHERSCAN[i.ethereumChainId] ? link(`${ETHERSCAN[i.ethereumChainId]}/address/${i.anchorContract}`, i.anchorContract) : code(i.anchorContract),
              ` on chain ${i.ethereumChainId}`,
            ),
            row('Recorded on Ethereum', utc(i.ethereumTime), i.lateAnchor ? el('strong', { class: 'bad' }, ' (late anchor)') : ''),
            row('Corroboration', `Ethereum confirms the Witnium Chain block time to within ${hours(i.corroborationWindowSeconds)}.`),
            row(
              'Validators',
              i.validatorSet.status === 'authenticated'
                ? `The validator set that sealed the block is authenticated through Ethereum as of ${utc(i.validatorSet.asOfEthereumTime)}.`
                : el('span', { class: 'bad' }, `Not authenticated: ${i.validatorSet.reason}`),
            ),
            ...i.notes.map((n) => row('Note', n)),
          ),
        ),
      ),
      step(
        5,
        'Bound to your organization',
        !ctx.pins.organizationFromPack && !ctx.pins.registryFromPack
          ? 'You entered the organization and registry yourself, so the evidence is tied to them: the manifest names this organization and the witness is on this registry.'
          : 'At least one of these was taken from the pack itself (marked below). The pack is consistent with it, but that alone does not show it is the right one: compare it with your own records.',
        facts(
          row('Organization', code(ctx.pins.organizationId), ctx.pins.organizationFromPack ? el('strong', { class: 'bad' }, ' (taken from the pack)') : ' (entered by you)'),
          row('Registry', code(ctx.pins.registry), ctx.pins.registryFromPack ? el('strong', { class: 'bad' }, ' (taken from the pack)') : ' (entered by you)'),
        ),
      ),
      el(
        'section',
        { class: 'rests' },
        el('h3', {}, 'What this result rests on'),
        el('p', {}, 'No proof is free of assumptions. The verifier lists exactly what this one still relies on:'),
        el('ul', {}, ...c.residualTrust.map((t) => el('li', {}, t))),
        el(
          'p',
          {},
          'It does not prove that the previous version named in the manifest is genuine (that takes its own pack), or anything about files that were never stored.',
        ),
      ),
    );
  }
  if (r.verdict !== 'verified' && c?.verdict === 'verified' && c.witness) {
    out.children.push(
      el(
        'section',
        { class: 'step' },
        el('h3', {}, 'What did check out'),
        el(
          'p',
          {},
          'The Witnium Chain layer of the pack verified: a witness on Witnium Chain, anchored on Ethereum. The check that failed is how it binds to this file, this manifest or these pins (the reason above), so the pack is not evidence for this file. The Chain result rests on:',
        ),
        el('ul', {}, ...c.residualTrust.map((t) => el('li', {}, t))),
        facts(
          row('Your file’s SHA-256', code(ctx.fileSha256)),
          row(
            'SHA-256 the witness signed',
            code(c.witness.dataId),
            ctx.fileSha256 === c.witness.dataId ? ' (the same)' : el('strong', { class: 'bad' }, ' (different: this is not the file the pack is for)'),
          ),
        ),
      ),
    );
  }
  out.children.push(
    el(
      'section',
      { class: 'how' },
      el('h3', {}, 'How this was checked'),
      facts(
        row('Evidence Pack', ctx.packName),
        row('File', ctx.fileName, ' · SHA-256 ', code(ctx.fileSha256)),
        // A provider URL can hold an API key, even in its host, and this report gets printed.
        row('Ethereum endpoint', ...[...ctx.endpoints].flatMap(([id, url]) => [suggestedHost(url) ?? NOT_SHOWN, ` (chain ${id}) `])),
        row('Verifier', `@witnium/vault-verify ${ctx.build.vaultVerify}, @witnium/chain-verify ${ctx.build.chainVerify}, run in this browser`),
        row('Trust file SHA-256', code(ctx.build.trustSha256)),
        row('Checked', new Date().toISOString()),
      ),
      el('p', { class: 'note' }, 'The same check runs on the command line: npx @witnium/vault-verify --pack … --file … (see its README).'),
      el('details', {}, el('summary', {}, 'Full verifier result (JSON)'), el('pre', {}, JSON.stringify(r, null, 2))),
    ),
  );
  return out;
}
