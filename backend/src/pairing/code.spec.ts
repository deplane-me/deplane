import {
  deviceNameOf,
  groupCode,
  hashCode,
  newCode,
  normaliseCode,
  pairedKeyName,
  pairingLink,
} from './code.js';
import { FailureWindow } from './failures.js';
import { untilText } from './text.js';

// The pairing code's rules (PAIRING-CONTRACT.md, "Pairing codes"): made,
// shown, read back and stored. Redeeming one, over HTTP and Iroh:
// test/pairing.e2e-spec.ts and test/iroh.e2e-spec.ts.

describe('pairing codes', () => {
  it('are 12 characters of Crockford base32, shown in three groups', () => {
    const codes = Array.from({ length: 200 }, () => newCode());
    for (const code of codes) {
      expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{12}$/u);
    }
    expect(new Set(codes).size).toBe(codes.length);
    expect(groupCode('K7QM3XPD9T4B')).toBe('K7QM-3XPD-9T4B');
  });

  it('take a random byte’s low 5 bits per character', () => {
    const bytes = Uint8Array.from([0, 1, 31, 32, 33, 255, 18, 19, 20, 21, 22, 23]);
    expect(newCode(bytes)).toBe('01Z01ZJKMNPQ');
  });

  it('are read back in any case, with dashes and spaces, I and L as 1 and O as 0', () => {
    expect(normaliseCode('K7QM-3XPD-9T4B')).toBe('K7QM3XPD9T4B');
    expect(normaliseCode(' k7qm 3xpd-9t4b ')).toBe('K7QM3XPD9T4B');
    expect(normaliseCode('IL0O-0000-0000')).toBe('1100' + '0'.repeat(8));
  });

  it('refuse what can’t be a code', () => {
    expect(normaliseCode('K7QM-3XPD-9T4')).toBeNull();
    expect(normaliseCode('K7QM-3XPD-9T4BB')).toBeNull();
    expect(normaliseCode('K7QM-3XPD-9T4U')).toBeNull();
    expect(normaliseCode('K7QM-3XPD-9T4!')).toBeNull();
    expect(normaliseCode('')).toBeNull();
    expect(normaliseCode('-'.repeat(65))).toBeNull();
    expect(normaliseCode(42)).toBeNull();
    expect(normaliseCode(null)).toBeNull();
  });

  it('are stored as the SHA-256 of the normalised code, whatever form was typed', () => {
    const stored = hashCode('K7QM3XPD9T4B');
    expect(stored).toMatch(/^[0-9a-f]{64}$/u);
    expect(hashCode(String(normaliseCode('k7qm-3xpd-9t4b')))).toBe(stored);
    expect(stored).not.toContain('K7QM');
  });
});

describe('the pairing link', () => {
  it('holds the code, the ticket and the address, percent-encoded, and no key', () => {
    expect(
      pairingLink({
        code: 'K7QM-3XPD-9T4B',
        ticket: 'endpointabc',
        url: 'https://deplane.example.com/a?b=c&d',
      }),
    ).toBe(
      'deplane://pair?code=K7QM-3XPD-9T4B&ticket=endpointabc&url=https%3A%2F%2Fdeplane.example.com%2Fa%3Fb%3Dc%26d',
    );
  });

  it('leaves out the ticket and the address when there are none', () => {
    expect(pairingLink({ code: 'K7QM-3XPD-9T4B', ticket: null, url: null })).toBe(
      'deplane://pair?code=K7QM-3XPD-9T4B',
    );
    expect(
      pairingLink({ code: 'K7QM-3XPD-9T4B', ticket: null, url: 'https://deplane.example.com' }),
    ).toBe('deplane://pair?code=K7QM-3XPD-9T4B&url=https%3A%2F%2Fdeplane.example.com');
  });
});

describe('a paired phone’s key name', () => {
  it('is the phone’s name, trimmed to 60 characters, or just phone', () => {
    expect(pairedKeyName(deviceNameOf('  Dale’s iPhone '))).toBe('phone: Dale’s iPhone');
    expect(deviceNameOf('x'.repeat(80))).toHaveLength(60);
    expect(pairedKeyName(deviceNameOf('   '))).toBe('phone');
    expect(pairedKeyName(deviceNameOf(null))).toBe('phone');
    expect(pairedKeyName(deviceNameOf(7))).toBe('phone');
  });

  it('has no control characters in it, which Postgres may refuse (a NUL) and a log shows badly', () => {
    expect(deviceNameOf('Ana’s\u0000iPhone\r\n')).toBe('Ana’s iPhone');
    expect(deviceNameOf('\u0000\u001B')).toBeNull();
    expect(deviceNameOf('👩‍✈️ phone')).toBe('👩‍✈️ phone');
  });

  it('is a browser’s when the web UI signs in with the code', () => {
    expect(pairedKeyName('Web browser (Firefox)', 'browser')).toBe(
      'browser: Web browser (Firefox)',
    );
    expect(pairedKeyName(null, 'browser')).toBe('browser');
  });
});

describe('failed redeems', () => {
  it('are limited to 10 a minute, each forgotten a minute after it', () => {
    const window = new FailureWindow(10, 60_000);
    for (let at = 0; at < 10; at += 1) {
      expect(window.limited(at * 1000)).toBe(false);
      window.record(at * 1000);
    }
    expect(window.limited(10_000)).toBe(true);
    expect(window.limited(59_999)).toBe(true);
    // The first is a minute old: room for one.
    expect(window.limited(60_000)).toBe(false);
    window.record(60_000);
    expect(window.limited(60_500)).toBe(true);
    expect(window.limited(130_000)).toBe(false);
  });
});

describe('when a code expires, in words', () => {
  const now = new Date('2026-11-29T12:00:00Z');
  const at = (ms: number) => new Date(now.getTime() + ms);

  it('says minutes, hours, or now', () => {
    expect(untilText(at(10 * 60_000), now)).toBe('in 10 minutes');
    expect(untilText(at(30_000), now)).toBe('in 1 minute');
    expect(untilText(at(60 * 60_000), now)).toBe('in 1 hour');
    expect(untilText(at(120 * 60_000), now)).toBe('in 2 hours');
    expect(untilText(now, now)).toBe('now');
  });
});
