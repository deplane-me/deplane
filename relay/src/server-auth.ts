import type { IncomingHttpHeaders } from 'node:http';

import {
  SERVER_HEADER,
  SIGNATURE_HEADER,
  signingText,
  TIMESTAMP_HEADER,
  verifySignature,
} from '@deplane/apns';

// Which server sent a request (relay/README.md, "Server identity"): none
// (no Deplane-Server header), or the server whose key signed it. The relay
// keeps no list of servers: a server is its Ed25519 public key, and a handle
// names the key it's for, so checking the signature is all it takes. A
// signature is good for five minutes either side of the relay's clock, and
// once: one seen again in that time is refused (in memory, so a restart
// forgets them, as it forgets the rate limits).

/** How far a request's time may be from the relay's, in seconds. */
const SKEW_SECONDS = 300;

export type Signed =
  | { kind: 'unsigned' }
  | { kind: 'signed'; server: string }
  | { kind: 'refused'; detail: string };

const one = (headers: IncomingHttpHeaders, name: string): string | undefined => {
  const value = headers[name];
  return typeof value === 'string' ? value.trim() : undefined;
};

/** Signatures seen in the last 2 × SKEW_SECONDS, so each is good once. */
export class SeenSignatures {
  private readonly seen = new Map<string, number>();

  constructor(private readonly maxKeys = 200_000) {}

  /** Records `signature` at `nowMs`: false if it was already seen and not yet forgotten. */
  first(signature: string, nowMs: number): boolean {
    for (const [each, at] of this.seen) {
      if (at > nowMs - 2 * SKEW_SECONDS * 1000 && this.seen.size <= this.maxKeys) {
        break;
      }
      this.seen.delete(each);
    }
    if (this.seen.has(signature)) {
      return false;
    }
    this.seen.set(signature, nowMs);
    return true;
  }
}

/** The request's signer, from its headers and its raw body. */
export function signerOf(
  request: { method: string; path: string; headers: IncomingHttpHeaders; body: Buffer },
  nowMs: number,
  seen: SeenSignatures,
): Signed {
  const server = one(request.headers, SERVER_HEADER);
  const timestamp = one(request.headers, TIMESTAMP_HEADER);
  const signature = one(request.headers, SIGNATURE_HEADER);
  if (server === undefined && timestamp === undefined && signature === undefined) {
    return { kind: 'unsigned' };
  }
  if (server === undefined || timestamp === undefined || signature === undefined) {
    return {
      kind: 'refused',
      detail: 'Send all three of Deplane-Server, Deplane-Timestamp and Deplane-Signature',
    };
  }
  const at = /^\d{1,12}$/u.test(timestamp) ? Number(timestamp) : Number.NaN;
  if (!Number.isFinite(at) || Math.abs(at - nowMs / 1000) > SKEW_SECONDS) {
    return {
      kind: 'refused',
      detail: 'Deplane-Timestamp must be the time now, in whole seconds since 1970 (±5 minutes)',
    };
  }
  const text = signingText(request.method, request.path, at, request.body);
  if (!verifySignature(server, text, signature)) {
    return {
      kind: 'refused',
      detail: 'Deplane-Signature is not Deplane-Server’s over this request',
    };
  }
  if (!seen.first(signature, nowMs)) {
    return { kind: 'refused', detail: 'This request was already sent: sign each one afresh' };
  }
  return { kind: 'signed', server };
}
