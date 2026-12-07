import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import { HANDLE_PREFIX } from '@deplane/apns';

// Handles (relay/README.md, "Handles"): the opaque stand-in for a device
// token that the app gives a server instead of the token itself. A handle is
// the token, its APNs environment, the app's bundle id, the one server it's
// for (that server's public key) and when it expires, sealed with
// AES-256-GCM under the relay's handle key (RELAY_HANDLE_KEY). So the relay
// keeps nothing, no table of handles, and still knows, from the handle alone,
// where a push goes and who may send it. Nobody without the key can read a
// handle or make one, and changing one byte makes it fail to open.
//
// Clients treat a handle as an opaque string (dh1. and base64url). The
// layout inside is the relay's to change: a new layout gets a new prefix.
//
//   version 1 | environment 1 | expires 4 (seconds, big-endian) | id 8 |
//   server 32 | bundle id length 1 | bundle id | token (the rest)

type Environment = 'production' | 'development';

export interface HandleContents {
  token: string;
  environment: Environment;
  /** The app's bundle id (an alert's topic; a Live Activity's is it plus .push-type.liveactivity). */
  bundleId: string;
  /** The server's public key, base64url: only a request signed by it may use the handle. */
  server: string;
  /** Seconds since 1970. */
  expiresAt: number;
  /** Random, 8 bytes as hex: names this handle (in logs, and in a revocation list later). */
  id: string;
}

const VERSION = 1;
const AAD = Buffer.from('deplane-handle-v1', 'utf8');
const IV_BYTES = 12;
const TAG_BYTES = 16;
const FIXED_BYTES = 1 + 1 + 4 + 8 + 32 + 1;

/** Seals a handle under `key` (32 bytes). */
export function seal(
  contents: Omit<HandleContents, 'id'>,
  key: Buffer,
): { handle: string; id: string } {
  const id = randomBytes(8);
  const bundle = Buffer.from(contents.bundleId, 'utf8');
  const fixed = Buffer.alloc(FIXED_BYTES);
  fixed.writeUInt8(VERSION, 0);
  fixed.writeUInt8(contents.environment === 'production' ? 1 : 0, 1);
  fixed.writeUInt32BE(contents.expiresAt, 2);
  id.copy(fixed, 6);
  Buffer.from(contents.server, 'base64url').copy(fixed, 14);
  fixed.writeUInt8(bundle.length, 46);
  const plain = Buffer.concat([fixed, bundle, Buffer.from(contents.token, 'hex')]);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(AAD);
  const sealed = Buffer.concat([iv, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  return { handle: `${HANDLE_PREFIX}${sealed.toString('base64url')}`, id: id.toString('hex') };
}

/** What a handle holds, if one of `keys` sealed it and it's whole; else null. */
export function open(handle: string, keys: readonly Buffer[]): HandleContents | null {
  if (!handle.startsWith(HANDLE_PREFIX) || !/^[A-Za-z0-9_-]+$/u.test(handle.slice(4))) {
    return null;
  }
  const sealed = Buffer.from(handle.slice(HANDLE_PREFIX.length), 'base64url');
  if (sealed.length < IV_BYTES + FIXED_BYTES + TAG_BYTES) {
    return null;
  }
  const iv = sealed.subarray(0, IV_BYTES);
  const tag = sealed.subarray(sealed.length - TAG_BYTES);
  const body = sealed.subarray(IV_BYTES, sealed.length - TAG_BYTES);
  for (const key of keys) {
    const plain = tryOpen(key, iv, body, tag);
    if (plain !== null) {
      return contentsOf(plain);
    }
  }
  return null;
}

function tryOpen(key: Buffer, iv: Buffer, body: Buffer, tag: Buffer): Buffer | null {
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(AAD);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]);
  } catch {
    return null;
  }
}

function contentsOf(plain: Buffer): HandleContents | null {
  if (plain.length < FIXED_BYTES || plain.readUInt8(0) !== VERSION) {
    return null;
  }
  const bundleLength = plain.readUInt8(46);
  const token = plain.subarray(FIXED_BYTES + bundleLength);
  if (token.length === 0) {
    return null;
  }
  return {
    environment: plain.readUInt8(1) === 1 ? 'production' : 'development',
    expiresAt: plain.readUInt32BE(2),
    id: plain.subarray(6, 14).toString('hex'),
    server: plain.subarray(14, 46).toString('base64url'),
    bundleId: plain.subarray(FIXED_BYTES, FIXED_BYTES + bundleLength).toString('utf8'),
    token: token.toString('hex'),
  };
}
