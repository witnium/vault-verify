// Builds web/dist/witnium-vault-verify.html: one self-contained page (script,
// styles, trust file and WebAssembly inline) that verifies Evidence Packs offline
// but for the Ethereum RPC. It bundles src/ (the npm package's own source) from
// the same commit, so one tag is one package and one page. Prints the page's
// SHA-256, which a release publishes beside it.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browserShims } from './shims-plugin.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const require = createRequire(join(root, 'package.json'));
export const OUT = join(here, 'dist/witnium-vault-verify.html');

/** The page's HTML, built in memory. */
export async function buildPage() {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const repo = /^git\+(https:\/\/github\.com\/[\w.-]+\/[\w.-]+)\.git$/.exec(pkg.repository?.url ?? '')?.[1];
  if (!repo) throw new Error(`package.json repository.url is not a GitHub git+https URL: ${pkg.repository?.url}`);
  const chain = JSON.parse(readFileSync(require.resolve('@witnium/chain-verify/package.json'), 'utf8'));
  const trustSha256 = createHash('sha256').update(readFileSync(require.resolve('@witnium/chain-verify/trust/witnium-trust.json'))).digest('hex');
  const commit = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim() !== '';
  const result = await build({
    entryPoints: [join(here, 'src/main.ts')],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    legalComments: 'inline',
    plugins: [browserShims],
    define: {
      BUILD: JSON.stringify({
        vaultVerify: pkg.version,
        chainVerify: chain.version,
        trustSha256,
        commit: dirty ? `${commit} (uncommitted changes)` : commit,
        release: `${repo}/releases/tag/v${pkg.version}`,
        sha256sums: `${repo}/releases/download/v${pkg.version}/SHA256SUMS`,
      }),
    },
    logLevel: 'warning',
  });
  const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const template = readFileSync(join(here, 'src/index.html'), 'utf8');
  for (const marker of ['/*BUNDLE*/', "'SCRIPT_HASH'"]) {
    if (template.split(marker).length !== 2) throw new Error(`src/index.html must hold exactly one ${marker}`);
  }
  // The CSP allows exactly this script, so nothing injected into the page could run.
  const scriptHash = createHash('sha256').update(js).digest('base64');
  const html = template.replace("'SCRIPT_HASH'", () => `'sha256-${scriptHash}'`).replace('/*BUNDLE*/', () => js);
  return { html, trustSha256, sha256: createHash('sha256').update(html).digest('hex') };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { html, sha256 } = await buildPage();
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, html);
  console.log(`${OUT}\n${(Buffer.byteLength(html) / 1024).toFixed(0)} KiB, SHA-256 ${sha256}`);
}
