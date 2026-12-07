import { renderUnicodeCompact } from 'uqr';

import type { CreatedPairing } from './pairing.service.js';

/** "in 9 minutes", "in 1 hour", "now". */
export function untilText(expiresAt: Date, now: Date): string {
  const minutes = Math.ceil((expiresAt.getTime() - now.getTime()) / 60_000);
  if (minutes <= 0) {
    return 'now';
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `in ${hours} hour${hours === 1 ? '' : 's'}`;
  }
  return `in ${minutes} minute${minutes === 1 ? '' : 's'}`;
}

/**
 * A pairing link for a terminal: as a QR code (block characters, so
 * `docker logs` and `kubectl logs` show it as a picture), then the link and
 * when it expires. The one-time code is inside the link, not shown apart:
 * pairing is a scan, or a tap on the link on the phone, never typing.
 */
export function pairingText(pairing: CreatedPairing, now: Date): { qr: string; lines: string[] } {
  return {
    qr: renderUnicodeCompact(pairing.link),
    lines: [
      'Pair a phone: scan the QR code with the phone’s Camera or the Deplane app (Settings › Data › Scan pairing code), or open the link on the phone.',
      `  Link:    ${pairing.link}`,
      `  Expires: ${pairing.expiresAt.toISOString()} (${untilText(pairing.expiresAt, now)})`,
      'It works once. It holds no key: the phone gets its own when it pairs.',
      'Or sign in to the web UI by pasting the link, then pair the phone from its Phones page.',
    ],
  };
}
