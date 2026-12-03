/**
 * The client the verifier gets for an Ethereum endpoint. Anything it throws, the
 * client's own errors and any other (a fetch failure can name the URL), and the
 * constructor's error too, is replaced at this boundary by fixed text naming the
 * chain, the method, the endpoint's label and at most an HTTP status. A provider's error
 * message can echo the URL's path or query, which may hold an API key, and the
 * report gets printed. The verifier's result is then shown as it is, never edited:
 * pack-derived text and signed fields stay exactly what the verifier returned.
 *
 * A successful answer can carry endpoint-written text too: leafFormat() is the one
 * free-text value the verifier quotes (`leafFormat() is "<value>"`). The only value
 * it accepts passes unchanged; any other becomes a fixed one, so the verifier
 * refuses at the same step with the same verdict and quotes nothing the endpoint
 * wrote. Every other method answers numbers or hex the client validates.
 * (The design of the Witnium Chain page, chainapi #108.)
 */
import { EthereumRpcError, type EthereumClient } from '@witnium/chain-verify';

/** Public endpoints known to answer eth_getLogs over 10,000-block ranges (2026-12-02). Offered, never used unasked. */
export const SUGGESTED_RPCS: Record<number, string[]> = {
  1: ['https://mainnet.gateway.tenderly.co', 'https://rpc.mevblocker.io'],
  11155111: ['https://ethereum-sepolia-rpc.publicnode.com'],
};
const PUBLIC_ORIGINS = new Set(Object.values(SUGGESTED_RPCS).flat().map((u) => new URL(u).origin));
export const NOT_SHOWN = 'the endpoint you entered (address not shown)';

/**
 * How the page names an endpoint in the report and in errors. Even the host can
 * identify an account (some providers put it in the subdomain), so it is shown
 * only for the suggested public endpoints. (Agreed with the Witnium Chain page.)
 */
export function endpointLabel(url: string): string {
  const host = suggestedHost(url);
  return host === null ? NOT_SHOWN : `the endpoint ${host}`;
}

/** The host of a suggested public endpoint; null for any other. */
export function suggestedHost(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  return PUBLIC_ORIGINS.has(parsed.origin) ? parsed.host : null;
}

const LEAF_FORMAT = 'witnium-anchor-v2';
export const UNRECOGNIZED = 'unrecognized-by-page';

function failure(chainId: number, method: string, label: string, e: unknown): EthereumRpcError {
  const status = e instanceof EthereumRpcError ? /: HTTP (\d{3})$/.exec(e.message) : null;
  return new EthereumRpcError(
    `chain ${chainId}, ${method}: ${label} ${status ? `answered HTTP ${status[1]}` : 'failed, or gave an answer the verifier cannot use'}`,
  );
}

export function guarded(connect: (url: string) => EthereumClient, chainId: number, url: string): EthereumClient {
  const label = endpointLabel(url);
  let client: EthereumClient;
  try {
    client = connect(url);
  } catch (e) {
    throw failure(chainId, 'connect', label, e);
  }
  return new Proxy(client, {
    get(target, prop, receiver) {
      const value: unknown = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function') return value;
      return async (...args: unknown[]) => {
        try {
          const answer = (await (value as (...a: unknown[]) => Promise<unknown>).apply(target, args)) as unknown;
          if (prop === 'leafFormat') return answer === LEAF_FORMAT ? answer : UNRECOGNIZED;
          return answer;
        } catch (e) {
          throw failure(chainId, String(prop), label, e);
        }
      };
    },
  });
}
