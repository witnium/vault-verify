// The esbuild plugin that makes @witnium/chain-verify run in a browser. build.mjs
// uses it for the page; the tests run the page's code through the same shims.
//
// The page bundles the @witnium/chain-verify this repository's root depends on,
// the same copy src/ (the npm package) runs against, so the page's endpoint
// wrapper and the verifier share one EthereumRpcError class. The checks below
// compare importers against the real path of that copy's dist/ exactly.
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '..', 'package.json'));
const chainDist = join(dirname(realpathSync(require.resolve('@witnium/chain-verify/package.json'))), 'dist');
const nodeEd25519 = join(chainDist, 'ed25519.js');
const fromChainDist = (importer) => dirname(importer) === chainDist;

/**
 * The only Node APIs @witnium/chain-verify uses: `crypto` (createHash in its bundle,
 * replaced by src/shims/crypto.ts) and dist/ed25519.js (replaced whole by
 * src/shims/ed25519.ts). Anything else that asks for a Node module fails the
 * build, and so does a build in which the Node ed25519.js would be bundled or
 * the shim never applied. (As in witnium/chain-verify's web/shims-plugin.mjs.)
 */
export const browserShims = {
  name: 'browser-shims',
  setup(b) {
    let ed25519Shimmed = false;
    b.onStart(() => {
      ed25519Shimmed = false;
    });
    b.onResolve({ filter: /^(node:)?crypto$/ }, (args) => {
      if (!fromChainDist(args.importer)) throw new Error(`unexpected import of crypto from ${args.importer}`);
      return { path: join(here, 'src/shims/crypto.ts') };
    });
    b.onResolve({ filter: /^\.\/ed25519(\.js)?$/ }, (args) => {
      if (!fromChainDist(args.importer)) return undefined;
      ed25519Shimmed = true;
      return { path: join(here, 'src/shims/ed25519.ts') };
    });
    b.onLoad({ filter: /ed25519\.js$/ }, (args) => {
      if (args.path === nodeEd25519) throw new Error(`${nodeEd25519} (Node crypto) would be bundled: the ed25519 shim did not apply`);
      return undefined;
    });
    b.onEnd((result) => {
      if (result.errors.length === 0 && !ed25519Shimmed) throw new Error(`the ed25519 shim never applied: nothing imported ./ed25519 from ${chainDist}`);
    });
  },
};
