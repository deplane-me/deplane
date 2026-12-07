import { FlightsError } from '../errors.js';
import {
  mayTouch,
  othersDevice,
  type Owner,
  ownerAfter,
  plainOwner,
  retiredBy,
  takesOver,
} from './input.js';

const A = 'key-a';
const B = 'key-b';

/** A's device, as B sees it: A working, another user's, not this phone's earlier pairing, unless said. */
const ownedByA = (facts: Partial<Owner> = {}): Owner => ({
  apiKeyId: A,
  live: true,
  sameUser: false,
  earlierPairing: false,
  ...facts,
});

describe('whose device it is', () => {
  it('lets its own key write it, and keeps it that key’s', () => {
    expect(ownerAfter(plainOwner(A), A)).toBe(A);
    expect(takesOver(plainOwner(A), A)).toBe(false);
  });

  it('gives a device with no owner to the first key that writes it', () => {
    expect(ownerAfter(plainOwner(null), B)).toBe(B);
    expect(takesOver(plainOwner(null), B)).toBe(false);
  });

  it('refuses another user’s working key with FORBIDDEN', () => {
    expect(mayTouch(ownedByA(), B)).toBe(false);
    expect(() => ownerAfter(ownedByA(), B)).toThrow(
      new FlightsError('FORBIDDEN', 'This device is registered by another key.'),
    );
    expect(othersDevice().code).toBe('FORBIDDEN');
    // Even when the keys look like one phone's pairings: they're two people's.
    expect(() => ownerAfter(ownedByA({ earlierPairing: true }), B)).toThrow(FlightsError);
    expect(retiredBy(ownedByA({ earlierPairing: true }), B)).toBeNull();
  });

  it('lets the same user’s other key take it over (the phone paired again)', () => {
    const owner = ownedByA({ sameUser: true });
    expect(mayTouch(owner, B)).toBe(true);
    expect(ownerAfter(owner, B)).toBe(B);
    expect(takesOver(owner, B)).toBe(true);
    // Not this phone's earlier pairing (the Mac app's key, a script's, a phone with other devices): kept.
    expect(retiredBy(owner, B)).toBeNull();
  });

  it('retires the same user’s key when it was this phone’s earlier pairing', () => {
    expect(retiredBy(ownedByA({ sameUser: true, earlierPairing: true }), B)).toBe(A);
  });

  it('lets a key claim a device whose key was revoked or expired, retiring nothing', () => {
    const revoked = ownedByA({ live: false });
    expect(ownerAfter(revoked, B)).toBe(B);
    expect(takesOver(revoked, B)).toBe(false);
    expect(retiredBy({ ...revoked, sameUser: true, earlierPairing: true }, B)).toBeNull();
  });

  it('lets a request with no key (open access, the admin today) through, claiming nothing', () => {
    expect(mayTouch(ownedByA(), null)).toBe(true);
    expect(ownerAfter(ownedByA(), null)).toBe(A);
    expect(ownerAfter(plainOwner(null), null)).toBeNull();
    expect(takesOver(ownedByA({ sameUser: true }), null)).toBe(false);
    expect(retiredBy(ownedByA({ sameUser: true, earlierPairing: true }), null)).toBeNull();
  });
});
