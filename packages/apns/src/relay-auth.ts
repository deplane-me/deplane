import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';

// How a Deplane backend proves to the push relay which server it is
// (relay/README.md, "Server identity"; docs/PUSH-CONTRACT.md). Each server
// has its own Ed25519 key, made on first use and kept in its database; its
// public key is its identity at the relay. Every request to the relay is
// signed with it:
//
//   Deplane-Server:    the public key, base64url (43 characters)
//   Deplane-Timestamp: the time, whole seconds since 1970
//   Deplane-Signature: Ed25519 over signingText(), base64url (86 characters)
//
// The relay keeps nothing about servers: a handle names the public key it
// was issued for, and the relay checks that the request was signed by it.
// Shared here so the backend's signing and the relay's checking can't drift.

/** The headers, lower case as Node gives them. */
export const SERVER_HEADER = 'deplane-server';
export const TIMESTAMP_HEADER = 'deplane-timestamp';
export const SIGNATURE_HEADER = 'deplane-signature';

/** What a handle starts with: the relay's opaque stand-in for a device token (its format is the relay's own). */
export const HANDLE_PREFIX = 'dh1.';

/** Whether a stored token is a relay handle rather than a raw APNs token. */
export const isHandle = (token: string): boolean => token.startsWith(HANDLE_PREFIX);

/** A server's public key as it's sent: 32 bytes, base64url without padding. */
export const SERVER_KEY = /^[A-Za-z0-9_-]{43}$/u;

// PKCS #8's wrapping of a 32-byte Ed25519 seed, so Node can load the raw seed.
const PKCS8_ED25519 = Buffer.from('302e020100300506032b657004220420', 'hex');
// SPKI's wrapping of a 32-byte Ed25519 public key.
const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');

/** The SHA-256 of a body, base64url: what the signature covers in its place. */
const digestOf = (body: string | Buffer): string =>
  createHash('sha256').update(body).digest('base64url');

/** The text a request's signature is over: the method, path, time and the body's digest. */
export function signingText(
  method: string,
  path: string,
  timestamp: number,
  body: string | Buffer,
): string {
  return ['deplane-relay-v1', method.toUpperCase(), path, String(timestamp), digestOf(body)].join(
    '\n',
  );
}

/** A server's signing key from its 32-byte seed (hex), and its public key as sent. */
export function serverKeyOf(seedHex: string): {
  sign: (text: string) => string;
  publicKey: string;
} {
  const seed = Buffer.from(seedHex, 'hex');
  if (seed.length !== 32) {
    throw new Error('A server key is a 32-byte Ed25519 seed');
  }
  const privateKey = createPrivateKey({
    key: Buffer.concat([PKCS8_ED25519, seed]),
    format: 'der',
    type: 'pkcs8',
  });
  const spki = createPublicKey(privateKey).export({ format: 'der', type: 'spki' });
  return {
    publicKey: spki.subarray(SPKI_ED25519.length).toString('base64url'),
    sign: (text) => sign(null, Buffer.from(text, 'utf8'), privateKey).toString('base64url'),
  };
}

/** The three headers that sign one request to the relay. */
export function signedHeaders(
  seedHex: string,
  request: { method: string; path: string; body: string },
  nowSeconds: number,
): Record<string, string> {
  const key = serverKeyOf(seedHex);
  const timestamp = Math.floor(nowSeconds);
  return {
    [SERVER_HEADER]: key.publicKey,
    [TIMESTAMP_HEADER]: String(timestamp),
    [SIGNATURE_HEADER]: key.sign(
      signingText(request.method, request.path, timestamp, request.body),
    ),
  };
}

/** Whether `signature` is `publicKey`'s over `text`. False for anything malformed. */
export function verifySignature(publicKey: string, text: string, signature: string): boolean {
  if (!SERVER_KEY.test(publicKey) || !/^[A-Za-z0-9_-]{86}$/u.test(signature)) {
    return false;
  }
  try {
    const key = createPublicKey({
      key: Buffer.concat([SPKI_ED25519, Buffer.from(publicKey, 'base64url')]),
      format: 'der',
      type: 'spki',
    });
    return verify(null, Buffer.from(text, 'utf8'), key, Buffer.from(signature, 'base64url'));
  } catch {
    return false;
  }
}
