# @witnium/vault-verify

Verifies a Witnium Vault Evidence Pack (format 3) against the file it covers, without Witnium.

A pack holds the version's manifest and the Witnium Chain verification pack, both exactly as issued. This verifier checks Witnium Vault's layer (the file and its manifest) and hands the Chain pack to [`@witnium/chain-verify`](https://www.npmjs.com/package/@witnium/chain-verify), which checks the witness, its signer, its Besu block and its Ethereum anchor. It then binds the two, so a genuine Chain pack for another witness never passes beside a self-consistent file. The only network access is the Ethereum RPC endpoint you choose.

From 1.2.1 on, every version is published to npm only by this repository's release workflow, with [npm provenance](https://docs.npmjs.com/generating-provenance-statements): `npm audit signatures` confirms that the tarball you installed was built from this repository at its release tag. (1.2.0, the first version, was published by hand.)

## In the browser

**https://witnium.github.io/vault-verify/** is the same verifier as one self-contained page: drop in the pack and the file, and your browser does the math. It is served by GitHub from this repository's release, byte for byte; for a check that relies on neither GitHub nor Witnium, download `witnium-vault-verify.html` from the [latest release](https://github.com/witnium/vault-verify/releases/latest), compare it with the release's `SHA256SUMS` (`shasum -a 256 -c SHA256SUMS`) and open it from disk. See [`web/README.md`](web/README.md).

## Try it on the example

[`tests/fixtures/example/`](tests/fixtures/example/) holds a real Evidence Pack, issued by Witnium Vault in production for a file anyone can make. In a clone of this repository:

```sh
npm ci
printf 'Witnium Vault' > witnium-vault-example.txt
shasum -a 256 witnium-vault-example.txt   # e331f3211d2caa52a0b0790de2fcbb9e3b485eb46717123ff567cebf207aefe5
```

Verify it with the organization and registry in [`pins.json`](tests/fixtures/example/pins.json) (here they come from this repository; for your own evidence they come from your own records):

```sh
npx @witnium/vault-verify \
  --pack tests/fixtures/example/witnium-vault-example.evidence.json --file witnium-vault-example.txt \
  --organization 85a041d8-3519-444e-b3dd-fade6ce59d51 --registry 0xf5369f18517c393b86eefdb02605d49e8e899c81 \
  --trust node_modules/@witnium/chain-verify/trust/witnium-trust.json \
  --ethereum-rpc 1=https://mainnet.gateway.tenderly.co
```

Change one byte of the file and the verdict is invalid. The tests run the same pack offline, with the Ethereum answers recorded in `ethereum-answers.json` (`scripts/record-example.mjs` records them again).

## Command line

```sh
npx @witnium/vault-verify \
  --pack version.evidence.json --file contract.pdf \
  --organization <your organization id> --registry <your organization's registry, 0x…> \
  --trust node_modules/@witnium/chain-verify/trust/witnium-trust.json \
  --ethereum-rpc 1=https://mainnet.gateway.tenderly.co
```

Take the organization and registry from your own records, never from the pack. The Ethereum endpoint must answer `eth_getLogs` over 10,000-block ranges: for Chain packs 2.3 (witnesses anchored hourly, since 2026-12-02) `@witnium/chain-verify` reads the anchor contracts' events with it. Many public endpoints refuse that or rate-limit it; a provider of your own is the reliable choice. Exit codes: 0 verified, 1 invalid, 3 inconclusive (for example an anchor not yet final, or the RPC unavailable), 2 usage. `--json` prints the full result.

The command line shows the endpoint's own error messages, which are the useful diagnostics, and an endpoint can repeat its URL in them, key included. Check the output before you share it. The browser page, whose report is made to be printed and passed on, names the endpoint only if it is a suggested public one and replaces its error messages with fixed text.

## Library

```ts
import { verifyVaultPack } from '@witnium/vault-verify';
import { JsonRpcEthereumClient, parseTrustConfig } from '@witnium/chain-verify';

const result = await verifyVaultPack(packText, () => fileChunks, {
  trust: { organizationId, registry },
  chain: { trust: parseTrustConfig(trustJson), ethereum: new Map([[1, new JsonRpcEthereumClient(rpcUrl)]]) },
});
// result.verdict: 'verified' | 'invalid' | 'inconclusive'; result.version: what the manifest states.
```

`SPEC.md` defines the format, every rule the verifier applies, and what a verified pack does and does not prove.
