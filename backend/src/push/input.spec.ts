import { FlightsError } from '../errors.js';
import { mayTouch, othersDevice, ownerAfter } from './input.js';

const A = 'key-a';
const B = 'key-b';

describe('whose device it is', () => {
  it('lets its own key write it, and keeps it that key’s', () => {
    expect(ownerAfter({ apiKeyId: A, live: true }, A)).toBe(A);
  });

  it('gives a device with no owner to the first key that writes it', () => {
    expect(ownerAfter({ apiKeyId: null, live: true }, B)).toBe(B);
  });

  it('refuses another working key with FORBIDDEN', () => {
    expect(mayTouch({ apiKeyId: A, live: true }, B)).toBe(false);
    expect(() => ownerAfter({ apiKeyId: A, live: true }, B)).toThrow(
      new FlightsError('FORBIDDEN', 'This device is registered by another key.'),
    );
    expect(othersDevice().code).toBe('FORBIDDEN');
  });

  it('lets a key claim a device whose key was revoked or expired', () => {
    expect(ownerAfter({ apiKeyId: A, live: false }, B)).toBe(B);
  });

  it('lets a request with no key (open access, the admin today) through, claiming nothing', () => {
    expect(mayTouch({ apiKeyId: A, live: true }, null)).toBe(true);
    expect(ownerAfter({ apiKeyId: A, live: true }, null)).toBe(A);
    expect(ownerAfter({ apiKeyId: null, live: true }, null)).toBeNull();
  });
});
