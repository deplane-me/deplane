import { describe, expect, it } from 'vitest';

import {
  isHandle,
  SERVER_HEADER,
  SERVER_KEY,
  serverKeyOf,
  SIGNATURE_HEADER,
  signedHeaders,
  signingText,
  TIMESTAMP_HEADER,
  verifySignature,
} from './relay-auth.js';

const SEED = '11'.repeat(32);
const OTHER = '22'.repeat(32);

describe('a server signing to the relay', () => {
  it('has a public key of 43 base64url characters, the same for the same seed', () => {
    const key = serverKeyOf(SEED);
    expect(key.publicKey).toMatch(SERVER_KEY);
    expect(serverKeyOf(SEED).publicKey).toBe(key.publicKey);
    expect(serverKeyOf(OTHER).publicKey).not.toBe(key.publicKey);
  });

  it('refuses a seed that is not 32 bytes', () => {
    expect(() => serverKeyOf('abcd')).toThrow(/32-byte/u);
  });

  it('signs the method, path, time and body, which the relay checks against the key', () => {
    const body = '{"handle":"dh1.x"}';
    const headers = signedHeaders(
      SEED,
      { method: 'post', path: '/v1/push', body },
      1_800_000_000.7,
    );
    expect(headers[TIMESTAMP_HEADER]).toBe('1800000000');
    const text = signingText('POST', '/v1/push', 1_800_000_000, body);
    expect(text).toBe(
      'deplane-relay-v1\nPOST\n/v1/push\n1800000000\nchmfnWTLA0-n0lykyF8VeUyCBbNYaUFYP8NKDkYrAPA',
    );
    const { [SERVER_HEADER]: key, [SIGNATURE_HEADER]: signature } = headers;
    expect(verifySignature(key, text, signature)).toBe(true);
    // Another body, path, time or key: no.
    expect(
      verifySignature(key, signingText('POST', '/v1/push', 1_800_000_000, '{}'), signature),
    ).toBe(false);
    expect(
      verifySignature(key, signingText('POST', '/v1/test', 1_800_000_000, body), signature),
    ).toBe(false);
    expect(
      verifySignature(key, signingText('POST', '/v1/push', 1_800_000_001, body), signature),
    ).toBe(false);
    expect(verifySignature(serverKeyOf(OTHER).publicKey, text, signature)).toBe(false);
  });

  it('says no to anything malformed rather than throwing', () => {
    expect(verifySignature('short', 'text', 'x'.repeat(86))).toBe(false);
    expect(verifySignature(serverKeyOf(SEED).publicKey, 'text', 'not a signature')).toBe(false);
  });

  it('tells a handle from a raw token', () => {
    expect(isHandle('dh1.abc')).toBe(true);
    expect(isHandle('ab'.repeat(32))).toBe(false);
  });
});
