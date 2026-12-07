import { browserDeviceName, browserName, pairRefusedText } from './sign-in.ts';

describe('signing in', () => {
  it('names the browser from its user agent', () => {
    const chrome =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    expect(browserName(chrome)).toBe('Chrome');
    expect(browserName(`${chrome} Edg/131.0.0.0`)).toBe('Edge');
    expect(
      browserName('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0'),
    ).toBe('Firefox');
    expect(
      browserName(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Safari');
    expect(browserName('curl/8.5.0')).toBeNull();
  });

  it('calls the browser’s key after it', () => {
    expect(browserDeviceName('Mozilla/5.0 Gecko/20100101 Firefox/133.0')).toBe(
      'Web browser (Firefox)',
    );
    expect(browserDeviceName('jsdom')).toBe('Web browser');
  });

  it('says why a code was refused', () => {
    expect(pairRefusedText(400, 'INVALID_CODE')).toMatch(/^That code didn’t work/u);
    expect(pairRefusedText(429, 'RATE_LIMITED')).toMatch(/^Too many wrong codes/u);
    expect(pairRefusedText(429, null)).toMatch(/^Too many wrong codes/u);
    expect(pairRefusedText(503, null)).toBe('The server answered 503. Try again.');
  });
});
