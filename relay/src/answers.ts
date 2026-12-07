import type { Refusal } from './requests.js';

// What the relay answers (relay/README.md, "The API"): always JSON, in the
// backend's ApnsOutcome shape, so its outbox retries and drops as it would
// talking to Apple. `gone` tells the backend to drop the token or handle;
// `retry` to try again later.

export type Failure = {
  ok: false;
  status: number | null;
  reason: string;
  gone: boolean;
  retry: boolean;
  detail?: string;
};

export type Answer =
  | { ok: true; status: 200; apnsId: string }
  | { ok: true; status: 200; handle: string; expiresAt: string }
  | Failure;

export const refused = (status: number, reason: string, retry = false, gone = false): Failure => ({
  ok: false,
  status,
  reason,
  gone,
  retry,
});

export const withDetail = (failure: Failure, detail: string): Failure => ({ ...failure, detail });

export const fromRefusal = (refusal: Refusal): Failure => ({
  ...refused(refusal.status, refusal.reason),
  ...(refusal.detail === undefined ? {} : { detail: refusal.detail }),
});

export const NOT_FOUND = refused(404, 'NotFound');
export const RATE_LIMITED = refused(429, 'RateLimited', true);
export const NOT_JSON = fromRefusal({
  status: 400,
  reason: 'BadRequest',
  detail: 'Send JSON (application/json)',
});
// A handle or raw token that can never work from this server: `gone`, so
// the backend drops it (as it drops a token Apple says is gone) and waits
// for the app to register again.
export const RAW_REFUSED = withDetail(
  refused(403, 'RawTokensRefused', false, true),
  'This relay takes handles, not device tokens (POST /v1/handles)',
);
export const BAD_HANDLE = withDetail(
  refused(400, 'BadHandle', false, true),
  'Not a handle this relay issued, or it was changed',
);
export const EXPIRED = withDetail(
  refused(410, 'HandleExpired', false, true),
  'The handle has expired: the app gets a new one when it next registers',
);
export const WRONG_SERVER = withDetail(
  refused(403, 'WrongServer', false, true),
  'The handle was issued for another server',
);
export const UNSIGNED = withDetail(
  refused(401, 'SignatureRequired'),
  'A push to a handle must be signed by the server it was issued for (Deplane-Signature)',
);
