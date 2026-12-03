import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { createHash as browserHash } from '../web/src/shims/crypto.js';
import { ed25519Verify as browserVerify } from '../web/src/shims/ed25519.js';
import { ed25519 } from '@noble/curves/ed25519';
import { sha512 } from '@noble/hashes/sha512';

// The Node implementation the page replaces, from the pinned @witnium/chain-verify.
const { ed25519Verify: nodeVerify } = createRequire(import.meta.url)('@witnium/chain-verify/dist/ed25519.js') as {
  ed25519Verify: (m: Uint8Array, sig: string, pub: string) => boolean;
};

const L = (1n << 252n) + 27742317777372353535851937790883648493n;
const le = (n: bigint) => Buffer.from(n.toString(16).padStart(64, '0'), 'hex').reverse();

describe('the browser shims answer as the Node code they replace', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pub = publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('hex');
  const message = new TextEncoder().encode('witnium vault: the manifest commitment');
  const sig = sign(null, message, privateKey).toString('hex');
  const other = generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('hex');
  // The same signature with S + L: valid under ZIP-215, refused by RFC 8032 and OpenSSL.
  const s = BigInt('0x' + Buffer.from(sig.slice(64), 'hex').reverse().toString('hex'));
  const malleated = sig.slice(0, 64) + le(s + L).toString('hex');
  const flipped = (sig[0] === '0' ? '1' : '0') + sig.slice(1);

  it.each([
    ['a valid signature', message, sig, pub],
    ['a valid signature, 0x-prefixed', message, '0x' + sig, '0x' + pub],
    ['another message', new TextEncoder().encode('something else'), sig, pub],
    ['another key', message, sig, other],
    ['a flipped bit', message, flipped, pub],
    ['a non-canonical S', message, malleated, pub],
    ['a short signature', message, sig.slice(2), pub],
    ['a short key', message, sig, pub.slice(2)],
    ['non-hex', message, 'zz' + sig.slice(2), pub],
  ])('%s', (_why, m, signature, key) => {
    expect(browserVerify(m, signature, key)).toBe(nodeVerify(m, signature, key));
  });

  it('refuses a signature whose R carries a small-order component, as OpenSSL does', () => {
    // r·B + T with T of small order (4): the cofactored equation (noble's) holds, the cofactorless one (OpenSSL's) does not.
    const Point = ed25519.ExtendedPoint;
    const priv = new Uint8Array(32).fill(7);
    const { scalar: a, pointBytes: A } = ed25519.utils.getExtendedPublicKey(priv);
    const T = Point.fromHex('26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05');
    expect(T.multiplyUnsafe(8n).equals(Point.ZERO)).toBe(true);
    const m = new TextEncoder().encode('a torsion component in R');
    const R = Point.BASE.multiply(12345678901234567890n).add(T).toRawBytes();
    const k = BigInt('0x' + Buffer.from(sha512(new Uint8Array([...R, ...A, ...m]))).reverse().toString('hex')) % L;
    const torsion = Buffer.from(R).toString('hex') + le((12345678901234567890n + k * a) % L).toString('hex');
    const key = Buffer.from(A).toString('hex');
    expect(ed25519.verify(torsion, m, key, { zip215: false })).toBe(true);
    expect(nodeVerify(m, torsion, key)).toBe(false);
    expect(browserVerify(m, torsion, key)).toBe(false);
    // The same key's honest signature passes both.
    const honest = Buffer.from(ed25519.sign(m, priv)).toString('hex');
    expect([nodeVerify(m, honest, key), browserVerify(m, honest, key)]).toEqual([true, true]);
  });

  it('refuses a small-order public key, as @witnium/chain-verify does since 1.4.2 (OpenSSL alone accepts it)', () => {
    const identity = '01' + '00'.repeat(31);
    const degenerate = identity + '00'.repeat(32); // R = identity, S = 0: [0]B = O + [k]O for any message
    const m = new TextEncoder().encode('any message at all');
    expect(nodeVerify(m, degenerate, identity)).toBe(false);
    expect(browserVerify(m, degenerate, identity)).toBe(false);
  });

  it('refuses R = identity with a valid S under an ordinary key, as @witnium/chain-verify does since 1.4.2', () => {
    // From the chain-api verifier's tests: [S]B = [k]A = R + [k]A holds, so a cofactorless check alone accepts it.
    const seed = new Uint8Array(32).fill(9);
    const { scalar: a, pointBytes: A } = ed25519.utils.getExtendedPublicKey(seed);
    const R = Buffer.from('01' + '00'.repeat(31), 'hex');
    const m = new TextEncoder().encode('identity R');
    const k = BigInt('0x' + Buffer.from(sha512(new Uint8Array([...R, ...A, ...m]))).reverse().toString('hex')) % L;
    const sig = R.toString('hex') + le((k * a) % L).toString('hex');
    const key = Buffer.from(A).toString('hex');
    expect(nodeVerify(m, sig, key)).toBe(false); // 1.4.1 (OpenSSL alone) accepted it
    expect(browserVerify(m, sig, key)).toBe(false);
  });

  it('accepts the valid one (so the cases above are not all false)', () => {
    expect(browserVerify(message, sig, pub)).toBe(true);
  });

  it.each([['text', 'Witnium Vault åäö'], ['bytes', new Uint8Array([0, 1, 2, 255])]])('SHA-256 of %s', (_k, data) => {
    expect(browserHash('sha256').update(data).digest('hex')).toBe(createHash('sha256').update(data).digest('hex'));
  });

  it('refuses anything but sha256 with hex', () => {
    expect(() => browserHash('sha512')).toThrow();
    expect(() => browserHash('sha256').digest('base64')).toThrow();
  });
});
