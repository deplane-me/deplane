import { createHash, randomBytes } from 'node:crypto';

// Pairing codes (PAIRING-CONTRACT.md, "Pairing codes"): 12 characters of
// Crockford base32, shown grouped as K7QM-3XPD-9T4B. Only the code's SHA-256
// is stored; the code itself is shown once, where it was asked for.

/** Crockford's base32: no I, L, O or U. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LENGTH = 12;
/** A whole code, ungrouped: ALPHABET's characters, 12 of them. */
const CODE = /^[0-9A-HJKMNP-TV-Z]{12}$/u;

/**
 * A new code, ungrouped. Each character is a random byte's low 5 bits: 256
 * is a multiple of 32, so every character is equally likely (60 bits).
 */
export function newCode(bytes: Uint8Array = randomBytes(LENGTH)): string {
  return [...bytes.subarray(0, LENGTH)].map((byte) => ALPHABET.charAt(byte & 31)).join('');
}

/** K7QM3XPD9T4B as K7QM-3XPD-9T4B. */
export const groupCode = (code: string): string =>
  [code.slice(0, 4), code.slice(4, 8), code.slice(8)].join('-');

/**
 * What someone typed or a link carried, as the code it stands for, or null
 * if it can't be one: any case, dashes and spaces ignored, and, as Crockford
 * reads them, I and L as 1 and O as 0.
 */
export function normaliseCode(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 64) {
    return null;
  }
  const code = input
    .toUpperCase()
    .replaceAll(/[\s-]/gu, '')
    .replaceAll(/[IL]/gu, '1')
    .replaceAll('O', '0');
  return CODE.test(code) ? code : null;
}

/** What the table keeps instead of the code: its SHA-256, hex. */
export const hashCode = (code: string): string => createHash('sha256').update(code).digest('hex');

/**
 * The pairing link: the app's `deplane://` scheme with the grouped code, and
 * the Iroh ticket and the https address when there are, each
 * percent-encoded. It holds no key: the phone trades the code for one. (The
 * app answers `flights://` as well, but so does the Flights app it replaced,
 * which may still be on the phone and would open the link instead.)
 */
export function pairingLink(parts: {
  code: string;
  ticket: string | null;
  url: string | null;
  /** An invite (invites/): the redeem makes a new member, not the owner's phone. */
  invite?: boolean;
  /** A flight share's flight (its id): the new member, or an existing user, follows it. */
  flight?: string;
}): string {
  return `deplane://pair?${pairingQuery(parts)}`;
}

/** The pairing link's query (pairingLink): also what deplane.me/join carries after its `#`. */
export function pairingQuery(parts: {
  code: string;
  ticket: string | null;
  url: string | null;
  invite?: boolean;
  flight?: string;
}): string {
  const query = [
    ['code', parts.code],
    ['invite', parts.invite === true ? '1' : null],
    ['flight', parts.flight ?? null],
    ['ticket', parts.ticket],
    ['url', parts.url],
  ].flatMap(([name, value]) =>
    value === null || value === undefined ? [] : [`${name}=${encodeURIComponent(value)}`],
  );
  return query.join('&');
}

/** The public page an invite's share URL opens (deplane-me/website's join.html). */
const JOIN_PAGE = 'https://deplane.me/join';

/**
 * An invite's share URL: deplane.me/join with the link's query after `#`, so
 * no server, deplane.me's included, ever sees it (a browser never sends the
 * fragment). `display` adds what the page shows (a shared flight's number,
 * route, date, sharer), none of it needed by the app.
 */
export function shareUrl(query: string, display: Record<string, string | null> = {}): string {
  const extra = Object.entries(display).flatMap(([name, value]) =>
    value === null || value === '' ? [] : [`${name}=${encodeURIComponent(value)}`],
  );
  return `${JOIN_PAGE}#${[query, ...extra].join('&')}`;
}

const MAX_DEVICE_NAME = 60;

/** The phone's name as it gave it, without control characters (Postgres refuses a NUL), trimmed and cut to 60; null for none. */
export function deviceNameOf(input: unknown): string | null {
  if (typeof input !== 'string') {
    return null;
  }
  const name = input
    .replaceAll(/\p{Cc}/gu, ' ')
    .trim()
    .slice(0, MAX_DEVICE_NAME)
    .trim();
  return name === '' ? null : name;
}

/** Who redeems a code: the phone app, or a browser signing in to the web UI. */
export type PairClient = 'phone' | 'browser';

/** The key a redeemed code makes: `phone: Dale's iPhone`, `browser: Web browser (Firefox)`, or just `phone`. */
export const pairedKeyName = (deviceName: string | null, client: PairClient = 'phone'): string =>
  deviceName === null ? client : `${client}: ${deviceName}`;
