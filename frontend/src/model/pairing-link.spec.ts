import { codeOf, onPhone, pairingLinkFor } from './pairing-link.ts';

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/142.0.0.0 Mobile/15E148 Safari/604.1';
const ANDROID =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36';
const MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Safari/605.1.15';

describe('pairing on the phone itself', () => {
  it('is on a phone for an iPhone or Android browser, or a phone-sized screen', () => {
    expect(onPhone({ userAgent: IPHONE_SAFARI, narrow: false })).toBe(true);
    expect(onPhone({ userAgent: IPHONE_CHROME, narrow: false })).toBe(true);
    expect(onPhone({ userAgent: ANDROID, narrow: false })).toBe(true);
    expect(onPhone({ userAgent: MAC, narrow: false })).toBe(false);
    expect(onPhone({ userAgent: MAC, narrow: true })).toBe(true);
  });

  it('finds the code in a pasted pairing link, or takes a bare code as it is', () => {
    expect(codeOf(' deplane://pair?code=K7QM-3XPD-9T4B&ticket=t&url=https%3A%2F%2Fx ')).toBe(
      'K7QM-3XPD-9T4B',
    );
    expect(codeOf('flights://pair?code=K7QM-3XPD-9T4B')).toBe('K7QM-3XPD-9T4B');
    expect(codeOf('deplane://pair?url=x')).toBe('');
    expect(codeOf(' K7QM-3XPD-9T4B ')).toBe('K7QM-3XPD-9T4B');
  });

  it('links a pasted link or code to the app, with this server’s address and no key', () => {
    expect(
      pairingLinkFor('deplane://pair?code=K7QM-3XPD-9T4B&ticket=t', 'https://deplane.example.com'),
    ).toBe('deplane://pair?code=K7QM-3XPD-9T4B&url=https%3A%2F%2Fdeplane.example.com');
    expect(pairingLinkFor(' K7QM-3XPD-9T4B ', 'https://deplane.example.com')).toBe(
      'deplane://pair?code=K7QM-3XPD-9T4B&url=https%3A%2F%2Fdeplane.example.com',
    );
    expect(pairingLinkFor('a&b', 'http://localhost:3375')).toBe(
      'deplane://pair?code=a%26b&url=http%3A%2F%2Flocalhost%3A3375',
    );
  });
});
