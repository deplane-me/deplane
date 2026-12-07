// The Sign in page's words (components/sign-in.tsx): what this browser calls
// itself when it trades a pairing code for a key, and what a refusal means.

/** The browser's name from its user agent, roughly: Edge, Firefox, Chrome or Safari; null when it isn't one of those. */
export function browserName(userAgent: string): string | null {
  if (/\bEdg\//u.test(userAgent)) {
    return 'Edge';
  }
  if (/\bFirefox\//u.test(userAgent)) {
    return 'Firefox';
  }
  if (/\bChrom(?:e|ium)\//u.test(userAgent)) {
    return 'Chrome';
  }
  if (/\bSafari\//u.test(userAgent)) {
    return 'Safari';
  }
  return null;
}

/** The device name sent with a pairing code, which names the key: "Web browser (Firefox)". */
export function browserDeviceName(userAgent: string): string {
  const name = browserName(userAgent);
  return name === null ? 'Web browser' : `Web browser (${name})`;
}

/** Why a pairing code was refused, as POST /api/pair says it (its `error`, else the HTTP status). */
export function pairRefusedText(status: number, error: unknown): string {
  if (error === 'RATE_LIMITED' || status === 429) {
    return 'Too many wrong codes in the last minute. Wait a minute, then try again.';
  }
  if (error === 'INVALID_CODE' || status === 400) {
    return 'That code didn’t work: it’s mistyped, expired or already used. Make a new one.';
  }
  return `The server answered ${String(status)}. Try again.`;
}
