import type { Endpoint } from '@number0/iroh';

// Iroh (@number0/iroh, napi: a prebuilt native module per platform, from its
// optional dependencies), loaded only when something needs it: with IROH=off,
// as in tests and CI, the app never loads it, so a machine without the
// binary for its platform still runs everything else. The image has
// linux-x64-gnu's (the Dockerfile's iroh-native stage).

type Iroh = typeof import('@number0/iroh');

let loaded: Promise<Iroh> | undefined;

/** The module, loaded the first time it's asked for. */
export function iroh(): Promise<Iroh> {
  loaded ??= import('@number0/iroh');
  return loaded;
}

/**
 * The ALPN the phone asks for (IROH-CONTRACT.md, "Wire protocol"): one raw
 * HTTP/1.1 request per bidirectional stream.
 */
export const ALPN = [...Buffer.from('flights/http/1')];

/**
 * The pairing ticket for an endpoint id: the id alone, no relay or
 * addresses, so it's short (`endpoint…`) and the same across restarts and
 * moves. The phone finds the addresses by n0's DNS discovery.
 */
export async function ticketFor(endpointId: string): Promise<string> {
  const { EndpointAddr, EndpointId, EndpointTicket } = await iroh();
  return EndpointTicket.fromAddr(new EndpointAddr(EndpointId.fromString(endpointId))).toString();
}

/** The endpoint id (hex) a secret key has. */
export async function endpointIdOf(secretKey: number[]): Promise<string> {
  const { SecretKey } = await iroh();
  return SecretKey.fromBytes(secretKey).public().toString();
}

/**
 * Binds the backend's endpoint. Production's: n0's preset (its public relays
 * and DNS discovery, IROH-CONTRACT.md's known gap), on every interface. The
 * e2e tests override it (Nest's overrideProvider) with one that binds to
 * 127.0.0.1 with no relay or discovery, so they need no network.
 */
export class IrohBinder {
  async bind(secretKey: number[], alpns: number[][]): Promise<Endpoint> {
    const { Endpoint } = await iroh();
    return Endpoint.bind({ secretKey, alpns });
  }

  /** Waits until the endpoint can be reached through a relay; production only. */
  async online(endpoint: Endpoint): Promise<void> {
    await endpoint.online();
  }
}
