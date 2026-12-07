import type { CreatedPairing } from './pairing.service.js';
import type { PairingStatus } from './pairing.store.js';
import { servePairing } from './serve.js';

// `cli pair --serve`'s page (PAIRING-CONTRACT.md, "CLI"): where it answers,
// what it says and how it ends. Through the CLI against a real database:
// test/pairing.e2e-spec.ts.

const NOW = new Date('2026-11-29T12:00:00Z');

const pairing: CreatedPairing = {
  id: 'pairing-1',
  code: 'K7QM-3XPD-9T4B',
  link: 'deplane://pair?code=K7QM-3XPD-9T4B',
  ticket: null,
  url: null,
  expiresAt: new Date(NOW.getTime() + 10 * 60_000),
};

const waiting: PairingStatus = {
  id: 'pairing-1',
  expiresAt: pairing.expiresAt,
  redeemedAt: null,
  deviceName: null,
};

type Status = () => Promise<PairingStatus | null>;

const stillWaiting = () => vi.fn<Status>(() => Promise.resolve(waiting));

function serve(host: string, status: Status = stillWaiting(), now = () => NOW) {
  return servePairing({ pairing, host, port: 0, status, now, pollMs: 10, graceMs: 300 });
}

describe('the pairing page', () => {
  it('is at / on loopback, plain HTML that’s never cached, with the link and its QR code', async () => {
    const serving = await serve('127.0.0.1');
    try {
      expect(serving.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/u);
      const response = await fetch(serving.url);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('content-security-policy')).toContain("default-src 'none'");
      const html = await response.text();
      // The link (the code only inside it) and its QR code.
      expect(html).not.toContain('class="code"');
      expect(html).toContain('<svg');
      expect(html).toContain('Expires in 10:00');
      expect(html).toContain('<a href="deplane://pair?code=K7QM-3XPD-9T4B">Open in Deplane</a>');
      expect(html).toContain('http-equiv="refresh"');
      expect(html).not.toMatch(/<script|src="http/u);
      expect((await fetch(new URL('/other', serving.url))).status).toBe(404);
      expect((await fetch(serving.url, { method: 'POST' })).status).toBe(404);
    } finally {
      serving.stop();
    }
    await expect(serving.done).resolves.toBe('stopped');
  });

  it('off loopback, is only at its 128-bit token: every other path is a 404', async () => {
    const serving = await servePairing({
      pairing,
      host: '0.0.0.0',
      port: 0,
      status: () => Promise.resolve(waiting),
      now: () => NOW,
      pollMs: 10,
    });
    try {
      const page = new URL(serving.url);
      expect(page.pathname).toMatch(/^\/[0-9a-f]{32}$/u);
      const local = (path: string) => fetch(`http://127.0.0.1:${page.port}${path}`);
      expect((await local(page.pathname)).status).toBe(200);
      const notFound = await local('/');
      expect(notFound.status).toBe(404);
      expect(notFound.headers.get('cache-control')).toBe('no-store');
      expect((await local(`${page.pathname}/x`)).status).toBe(404);
      expect((await local(page.pathname.slice(0, -1))).status).toBe(404);
    } finally {
      serving.stop();
    }
  });

  it('says who paired once the code is redeemed, then exits', async () => {
    const status = stillWaiting();
    const serving = await serve('127.0.0.1', status);
    status.mockResolvedValue({ ...waiting, redeemedAt: NOW, deviceName: 'Dale’s <iPhone>' });
    await vi.waitFor(() => {
      expect(serving.pairedWith()).toBe('Dale’s <iPhone>');
    });
    const html = await (await fetch(serving.url)).text();
    expect(html).toContain('Paired with Dale’s &lt;iPhone&gt;.');
    expect(html).not.toContain('http-equiv="refresh"');
    await expect(serving.done).resolves.toBe('redeemed');
    await expect(fetch(serving.url)).rejects.toThrow('fetch failed');
  });

  it('exits when the code expires', async () => {
    let now = NOW;
    const serving = await serve('127.0.0.1', stillWaiting(), () => now);
    now = pairing.expiresAt;
    await expect(serving.done).resolves.toBe('expired');
  });
});
