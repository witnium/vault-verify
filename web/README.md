# Evidence Pack verifier page

One self-contained HTML file, `web/dist/witnium-vault-verify.html`, served at https://witnium.github.io/vault-verify/ and attached to every release, that verifies a Witnium Vault Evidence Pack (format 3) in the browser. Open it, drop in the pack and the file, enter your organization and registry from your own records and an Ethereum endpoint, and it runs the same checks as `npx @witnium/vault-verify`: the file's SHA-256, the manifest, the Witnium Chain evidence (`@witnium/chain-verify`) and the Ethereum anchor. The result is explained in plain language and can be printed or saved as PDF.

- **Nothing leaves the browser.** The file is only read. The page's Content-Security-Policy runs only its own script (pinned by its SHA-256) and allows no network access but HTTPS requests, which go only to the Ethereum endpoint you enter.
- **No endpoint secrets in the report.** An endpoint's address is named only if it is one of the suggested public endpoints; its errors are replaced by fixed text, and the one free-text value the verifier quotes from an answer (`leafFormat()`) is replaced unless it is the expected one. The verifier's result itself is shown as it is. What remains: numbers and hashes the endpoint answers (validated as such) appear in the report when they do not match, which is their point; an endpoint that encoded its own key as such a hash could put it there, unrecognizable. Use an endpoint you trust with your key, or a public one.
- **Works offline from disk.** Script, styles, the `@witnium/chain-verify` trust file and the WebAssembly hasher are all inline; save the file and open it.
- **Pins from your records.** The page shows the organization and registry the pack names, but the result is tied to them only when you enter them yourself; if you take them from the pack, the result says so.
- **Ethereum endpoint.** It must answer `eth_getLogs` over 10,000-block ranges (Chain packs 2.3). The page suggests public endpoints that do, but uses none unless you choose it.

## Build

```sh
npm ci && npm run build:page
```

The page bundles this repository's `src/` and the `@witnium/chain-verify` it depends on, from the same commit, so one tag is one npm package and one page. The build prints the page's SHA-256; the release publishes it in `SHA256SUMS`, and the page's footer links that release (a page cannot carry its own hash).

`@witnium/chain-verify` is written for Node. Two of its Node dependencies are replaced in this build only (`build.mjs`): `crypto.createHash('sha256')` by `@noble/hashes`, and its Ed25519 check by `@noble/curves` in strict RFC 8032 mode, as OpenSSL does. `tests/web-shims.test.ts` checks that both answer as the Node code does, including on a non-canonical signature. Any other Node module fails the build.
