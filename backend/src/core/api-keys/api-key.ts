import { createHash, randomBytes } from 'node:crypto';

// Recognisable in a config file or a leaked log, and by secret scanners.
const PREFIX = 'sk_';

/** A new key: sk_ and 256 random bits, base64url. Shown once, never stored. */
export function generateKey(): string {
  return `${PREFIX}${randomBytes(32).toString('base64url')}`;
}

/** What the table keeps instead of the key. */
export function hashKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

/** Enough of the key to tell it apart from others in a list. */
export function displayPrefix(key: string): string {
  return key.slice(0, PREFIX.length + 6);
}
