import { displayPrefix, generateKey, hashKey } from './api-key.js';

describe('API keys', () => {
  it('are sk_ and 43 base64url characters (256 bits)', () => {
    expect(generateKey()).toMatch(/^sk_[\w-]{43}$/u);
  });

  it('are different every time', () => {
    expect(generateKey()).not.toBe(generateKey());
  });

  it('hash to a SHA-256, the same for the same key', () => {
    const key = generateKey();
    expect(hashKey(key)).toMatch(/^[\da-f]{64}$/u);
    expect(hashKey(key)).toBe(hashKey(key));
    expect(hashKey(key)).not.toBe(hashKey(generateKey()));
  });

  it('show only their first characters', () => {
    expect(displayPrefix('sk_abcdefghijklmnop')).toBe('sk_abcdef');
  });
});
