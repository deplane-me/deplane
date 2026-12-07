import { pairingText, untilText } from './text.js';

const NOW = new Date('2026-12-05T12:00:00Z');
const created = {
  id: 'id',
  code: 'K7QM-3XPD-9T4B',
  link: 'deplane://pair?code=K7QM-3XPD-9T4B&url=https%3A%2F%2Fdeplane.example.com',
  ticket: null,
  url: 'https://deplane.example.com',
  expiresAt: new Date(NOW.getTime() + 10 * 60_000),
};

describe('a pairing link in a terminal', () => {
  it('is a QR code of the deep link, in block characters a terminal shows as a picture', () => {
    const { qr } = pairingText(created, NOW);
    const rows = qr.split('\n').filter((row) => row !== '');
    expect(rows.length).toBeGreaterThan(10);
    // Every row is the same width, and only block characters and spaces.
    expect(new Set(rows.map((row) => Array.from(row).length)).size).toBe(1);
    expect(qr).toMatch(/^[█▀▄ \n]+$/u);
  });

  it('gives the link and when it expires, and no code to type', () => {
    const { lines } = pairingText(created, NOW);
    const text = lines.join('\n');
    expect(text).toContain(`Link:    ${created.link}`);
    expect(text).toContain('Expires: 2026-12-05T12:10:00.000Z (in 10 minutes)');
    expect(text).toContain('open the link on the phone');
    expect(text).not.toContain('Code:');
    // The code is only inside the link.
    expect(text.split('K7QM-3XPD-9T4B')).toHaveLength(2);
  });

  it('says when, in minutes or hours', () => {
    expect(untilText(new Date(NOW.getTime() + 60 * 60_000), NOW)).toBe('in 1 hour');
    expect(untilText(new Date(NOW.getTime() + 60_000), NOW)).toBe('in 1 minute');
    expect(untilText(NOW, NOW)).toBe('now');
  });
});
