import { readFileSync } from 'node:fs';

// The API version (docs/api-versioning.md): which apps this server can
// answer, so an app can say "update the app" or "update the server" in
// words instead of breaking. The one place the numbers live: serverInfo,
// POST /api/pair's `server`, GET /api/info and /health all read them here.

/**
 * The API this server speaks: an integer, bumped by one only when a change
 * would break an app that works with it today, such as a field removed or
 * renamed, a field's type or meaning changed, an argument made required, an
 * error code an app relies on no longer sent, or a header an app sends now
 * refused. Additive changes don't bump it: a new field, type, query or
 * mutation, a new optional argument, a new enum value an app treats as
 * unknown, a new error code. Those keep the contract (backend/test/fixtures/
 * contract.graphql) as it is, and the app copes by asking again without
 * the new fields.
 *
 * Bump it in the same change as what breaks, with docs/api-versioning.md's
 * history; api-version.spec.ts pins it, so a bump is deliberate.
 */
export const API_VERSION = 1;

/**
 * The oldest app API this server still answers. While it equals
 * API_VERSION, an app built for an older API is refused with APP_TOO_OLD
 * (once apps say their API in X-Deplane-App). When API_VERSION is bumped
 * and the server still answers the old shape alongside the new one (an old
 * field kept, deprecated), leave this where it was; raise it only when
 * that old shape is finally taken out. Never above API_VERSION.
 */
export const OLDEST_API_VERSION = 1;

/** What GET /api/info answers, and serverInfo and the pair response carry. */
export interface ApiVersionInfo {
  /** API_VERSION. */
  apiVersion: number;
  /** OLDEST_API_VERSION. */
  oldestApiVersion: number;
  /** The release people see (releaseOf): "0.1.0", or "0.1.1-dev" from main; `unknown` if it can't be read. */
  release: string;
}

/**
 * The release: RELEASE when the image has one (docs/releasing.md: X.Y.Z
 * from a release tag, X.Y.Z-dev from main), else backend/package.json's
 * version, read once: beside src/ in a checkout and dist/ in the image and
 * the Mac app's bundle, two folders up from this file either way. `unknown`
 * if it can't be read.
 */
export function releaseOf(
  path: URL | string = new URL('../../package.json', import.meta.url),
  given = process.env.RELEASE,
) {
  if (given !== undefined && given !== '') {
    return given;
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    return typeof parsed === 'object' &&
      parsed !== null &&
      'version' in parsed &&
      typeof parsed.version === 'string' &&
      parsed.version !== ''
      ? parsed.version
      : 'unknown';
  } catch {
    return 'unknown';
  }
}

const RELEASE = releaseOf();

/** This server's API versions and release. */
export function apiVersionInfo(): ApiVersionInfo {
  return { apiVersion: API_VERSION, oldestApiVersion: OLDEST_API_VERSION, release: RELEASE };
}

/** The header an app names itself in: `X-Deplane-App: 1.0.0 (202612060018); api=1`. */
export const APP_HEADER = 'x-deplane-app';

/** What an X-Deplane-App header says, as far as it can be read. */
export interface AppVersion {
  /** The app's version and build as sent, before the `;` ("1.0.0 (202612060018)"); null if none. */
  version: string | null;
  /** The API the app was built for (`api=1`); null if it didn't say, or not as a whole number. */
  api: number | null;
}

/** The longest header read: anything past it is ignored. */
const MAX_HEADER = 200;

/**
 * Reads X-Deplane-App leniently: `<version>[; api=<n>][; other=...]`, any
 * order after the version, any case and spacing in the keys. Never throws:
 * a header that's missing, garbled or too long reads as what can be read
 * of it, or null when nothing can (so a request without one is never
 * refused for it).
 */
export function parseAppHeader(header?: string | string[]): AppVersion | null {
  const value = Array.isArray(header) ? header[0] : header;
  if (value === undefined) {
    return null;
  }
  const [first = '', ...rest] = value.slice(0, MAX_HEADER).split(';');
  let api: number | null = null;
  for (const part of [first, ...rest]) {
    const match = /^\s*api\s*=\s*(\d{1,6})\s*$/iu.exec(part);
    if (match?.[1] !== undefined) {
      api = Number(match[1]);
    }
  }
  const version = /^\s*api\s*=/iu.test(first) ? '' : first.trim();
  if (version === '' && api === null) {
    return null;
  }
  return { version: version === '' ? null : version, api };
}

/** The message an app too old for this server shows as it is (APP_TOO_OLD). */
export const APP_TOO_OLD_MESSAGE =
  'This server needs a newer version of Deplane. Update the app from the App Store.';

/** Whether an app that sent this header is too old for this server: only when it said its API. */
export function isAppTooOld(app: AppVersion | null, oldest = OLDEST_API_VERSION): boolean {
  return app?.api !== null && app?.api !== undefined && app.api < oldest;
}
