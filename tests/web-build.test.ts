/**
 * The built page is one self-contained file: no external script, style or font,
 * a CSP that runs only its own inline script, one copy of @witnium/chain-verify,
 * and links to the release that publishes its SHA-256.
 */
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { buildPage } from '../web/build.mjs';
import { browserShims } from '../web/shims-plugin.mjs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { name: string; version: string };

describe('the built page', async () => {
  const { html, trustSha256 } = await buildPage();
  const script = /<script>([\s\S]*)<\/script>/.exec(html)![1]!;

  it('references nothing outside itself', () => {
    const parts = html.split(/<script>[\s\S]*<\/script>/);
    expect(parts).toHaveLength(2);
    const outside = parts.join('');
    // Booleans, not toMatch: a failure would otherwise print the whole page.
    expect(/<script\b/i.test(outside)).toBe(false);
    expect(/<link\b/i.test(outside)).toBe(false);
    expect(/@import/i.test(outside)).toBe(false);
    expect(/url\(/i.test(outside)).toBe(false);
    expect(/\s(src|href)\s*=/i.test(outside)).toBe(false);
  });

  it('pins its one inline script in the CSP and allows only https connections', () => {
    const hash = createHash('sha256').update(script).digest('base64');
    const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)![1]!;
    // 'unsafe-eval' for ajv's compiled schemas, 'wasm-unsafe-eval' for the WebAssembly SHA-256.
    expect(csp).toBe(
      `default-src 'none'; script-src 'sha256-${hash}' 'unsafe-eval' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; connect-src https:; img-src data:; base-uri 'none'; form-action 'none'`,
    );
  });

  it('carries the trust file @witnium/chain-verify publishes', () => {
    const path = createRequire(import.meta.url).resolve('@witnium/chain-verify/trust/witnium-trust.json');
    expect(trustSha256).toBe(createHash('sha256').update(readFileSync(path)).digest('hex'));
    // The digest @witnium/chain-verify's README publishes for 1.4.3.
    expect(trustSha256).toBe('72f4f037a900c3e765557f7f241aaf1dc40902f7485cea9ceea28d1f28081ecc');
  });

  it('bundles one copy of @witnium/chain-verify, so the endpoint wrapper’s errors are the verifier’s own class', () => {
    expect(script.split('"EthereumRpcError"').length - 1).toBe(1);
  });

  it('names this repository’s package and version and links its release and SHA256SUMS', () => {
    expect(pkg.name).toBe('@witnium/vault-verify');
    for (const s of [
      `"${pkg.version}"`,
      `"https://github.com/witnium/vault-verify/releases/tag/v${pkg.version}"`,
      `"https://github.com/witnium/vault-verify/releases/download/v${pkg.version}/SHA256SUMS"`,
    ])
      expect(script.includes(s)).toBe(true);
    expect(html.includes('@witnium/verify ')).toBe(false);
  });

  it('[hidden] always hides, whatever the element’s own display', () => {
    expect(/\[hidden\]\s*\{\s*display:\s*none\s*!important;?\s*\}/.test(html)).toBe(true);
  });
});

describe('the browser shims', () => {
  const entry = (code: string) => {
    const file = join(mkdtempSync(join(tmpdir(), 'vault-verify-web-')), 'entry.js');
    writeFileSync(file, code);
    return build({ entryPoints: [file], bundle: true, write: false, plugins: [browserShims], logLevel: 'silent' });
  };

  it('fail a build in which @witnium/chain-verify’s ed25519 module was never replaced', async () => {
    await expect(entry('export const x = 1;\n')).rejects.toThrow(/the ed25519 shim never applied/);
  });

  it('fail a build that would bundle the Node ed25519.js', async () => {
    const node = createRequire(import.meta.url).resolve('@witnium/chain-verify/dist/ed25519.js');
    await expect(entry(`export * from ${JSON.stringify(node)};\n`)).rejects.toThrow(/would be bundled: the ed25519 shim did not apply/);
  });

  it('fail a build that imports crypto from anywhere but @witnium/chain-verify’s dist/', async () => {
    await expect(entry("import { createHash } from 'crypto'; export { createHash };\n")).rejects.toThrow(/unexpected import of crypto/);
  });
});
