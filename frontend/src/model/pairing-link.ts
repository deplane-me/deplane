// Pairing on the phone itself: the web UI open in the iPhone's Safari or
// Chrome, where a tap on the pairing link (deplane://pair?…) opens the app,
// which pairs as if it had scanned the QR code.

/** A screen this narrow is a phone's, whatever its browser says it is. */
export const NARROW = '(max-width: 640px)';

/** Whether the page is on a phone: an iPhone, iPod or Android user agent, or a phone-sized screen. */
export function onPhone({ userAgent, narrow }: { userAgent: string; narrow: boolean }): boolean {
  return narrow || /\b(?:iPhone|iPod|Android)\b/u.test(userAgent);
}

/**
 * The one-time code in what was pasted on the Sign in page: a pairing link's
 * `code` (deplane://pair?code=…, or the older flights://), else the text
 * itself, trimmed, as a code typed.
 */
export function codeOf(given: string): string {
  const text = given.trim();
  if (/^(?:deplane|flights):\/\/pair\?/iu.test(text)) {
    return new URLSearchParams(text.slice(text.indexOf('?') + 1)).get('code')?.trim() ?? '';
  }
  return text;
}

/**
 * The pairing link for a code pasted on the Sign in page, to hand to the app
 * instead: the code and this server's address, as the backend makes one
 * (backend/src/pairing/code.ts's pairingLink; no ticket, which the app reads
 * from the server once it's paired). It holds no key.
 */
export function pairingLinkFor(given: string, origin: string): string {
  return `deplane://pair?code=${encodeURIComponent(codeOf(given))}&url=${encodeURIComponent(origin)}`;
}
