import { EthereumRpcError, JsonRpcEthereumClient, verifyPack, type EthereumClient } from '@witnium/chain-verify';
import { describe, expect, it } from 'vitest';
import { endpointLabel, guarded, NOT_SHOWN, UNRECOGNIZED } from '../web/src/endpoint.js';
import { parseVaultPack } from '../src/index.js';
import { chainTrust, examplePack, replay } from './example.js';

const KEY = 'SECRET-SECRET-SECRET'; // stands for a provider key echoed back
const URL_ = `https://rpc.example/v3/${KEY}?apikey=${KEY}`;
const failing = (message: string, Err: new (m: string) => Error = EthereumRpcError) =>
  ({ chainId: async () => { throw new Err(message); } }) as unknown as EthereumClient;

/** The example's Chain pack, the trust file and the recorded Ethereum answers. */
function real() {
  return { pack: JSON.parse(parseVaultPack(examplePack()).chainPack) as unknown, recorded: replay(), trust: chainTrust() };
}

describe('the page’s Ethereum endpoint boundary', () => {
  it.each([
    ['the key alone', `eth_chainId: invalid API key ${KEY}`],
    ['a path fragment', `eth_chainId: project /v3/${KEY} over quota`],
    ['a query fragment', `eth_chainId: fetch failed for ?apikey=${KEY}`],
    ['the full URL', `eth_chainId: request to ${URL_} failed`],
    ['a 429 body', `eth_chainId: the answer is not JSON: Too many requests for ${KEY}`],
  ])('withholds %s', async (_why, message) => {
    const e = await guarded(() => failing(message), 1, URL_).chainId().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(EthereumRpcError);
    expect((e as Error).message).toBe(`chain 1, chainId: ${NOT_SHOWN} failed, or gave an answer the verifier cannot use`);
  });

  it('withholds an error that is not the client’s', async () => {
    const e = await guarded(() => failing(`TypeError: fetch ${URL_}`, TypeError), 1, URL_).chainId().catch((x: unknown) => x);
    expect((e as Error).message).not.toContain(KEY);
  });

  it('keeps an HTTP status, and nothing else', async () => {
    const e = await guarded(() => failing('eth_chainId: HTTP 429'), 1, URL_).chainId().catch((x: unknown) => x);
    expect((e as Error).message).toBe(`chain 1, chainId: ${NOT_SHOWN} answered HTTP 429`);
  });

  it('withholds the constructor’s error, which quotes the URL', () => {
    const bad = `ftp://rpc.example/${KEY}`;
    expect(() => guarded((u) => new JsonRpcEthereumClient(u), 1, bad)).toThrow(`chain 1, connect: ${NOT_SHOWN} failed`);
    expect(() => guarded((u) => new JsonRpcEthereumClient(u), 1, `not a url ${KEY}`)).toThrow(`chain 1, connect: ${NOT_SHOWN} failed`);
  });

  it.each([
    ['a suggested public endpoint', 'https://mainnet.gateway.tenderly.co', 'the endpoint mainnet.gateway.tenderly.co'],
    ['a suggested one with a key in its path', `https://mainnet.gateway.tenderly.co/${KEY}`, 'the endpoint mainnet.gateway.tenderly.co'],
    ['an account in the subdomain', `https://${KEY.toLowerCase()}.quiknode.pro/x/`, NOT_SHOWN],
    ['a look-alike host', 'https://mainnet.gateway.tenderly.co.evil.example', NOT_SHOWN],
    ['plain http to a suggested host', 'http://mainnet.gateway.tenderly.co', NOT_SHOWN],
  ])('names %s', (_why, url, label) => {
    expect(endpointLabel(url)).toBe(label);
  });

  it('names a suggested endpoint by its host in errors', async () => {
    const e = await guarded(() => failing('eth_chainId: HTTP 429'), 1, 'https://rpc.mevblocker.io').chainId().catch((x: unknown) => x);
    expect((e as Error).message).toBe('chain 1, chainId: the endpoint rpc.mevblocker.io answered HTTP 429');
  });

  it('replaces a leafFormat() answer other than the one the verifier accepts', async () => {
    const client = (format: string) => ({ leafFormat: async () => format }) as unknown as EthereumClient;
    expect(await guarded(() => client(`see ${URL_}`), 1, URL_).leafFormat('0x00')).toBe(UNRECOGNIZED);
    expect(await guarded(() => client('witnium-anchor-v2'), 1, URL_).leafFormat('0x00')).toBe('witnium-anchor-v2');
  });

  it('a hostile leafFormat() fails the real pack at the same step, quoting nothing the endpoint wrote', async () => {
    const { pack, recorded, trust } = real();
    const hostile = new Proxy(recorded, {
      get: (t, method, r) => (method === 'leafFormat' ? async () => `witnium-anchor-v2 ${URL_}` : Reflect.get(t, method, r)),
    });
    const r = await verifyPack(pack, { trust, ethereum: new Map([[1, guarded(() => hostile, 1, URL_)]]) });
    expect(r.verdict).toBe('invalid');
    expect(r.reason).toContain(`leafFormat() is "${UNRECOGNIZED}"`);
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it('leaves the verifier’s result exactly as it is', async () => {
    const { pack, recorded, trust } = real();
    const plain = await verifyPack(pack, { trust, ethereum: new Map([[1, recorded]]) });
    const viaPage = await verifyPack(pack, { trust, ethereum: new Map([[1, guarded(() => recorded, 1, URL_)]]) });
    expect(viaPage).toEqual(plain);
    expect(plain.verdict).toBe('verified');
  });
});
