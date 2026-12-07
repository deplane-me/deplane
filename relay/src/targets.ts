import {
  BAD_HANDLE,
  EXPIRED,
  type Failure,
  RAW_REFUSED,
  refused,
  UNSIGNED,
  withDetail,
  WRONG_SERVER,
} from './answers.js';
import { type HandleContents, open } from './handles.js';
import type { Push, Target } from './requests.js';
import type { Signed } from './server-auth.js';

// Who a push or test goes to, as a device token (relay/README.md,
// "Handles"): a raw token only with ALLOW_RAW_TOKENS; a handle only from
// the server it was issued for, while it lasts, in its own environment.

/** A target resolved: the token, and the handle's contents if it came by handle. */
export interface Resolved {
  token: string;
  environment: Push['environment'];
  handle: HandleContents | null;
}

export function resolveTarget(
  target: Target,
  signed: Signed,
  settings: { allowRawTokens: boolean; handleKeys: readonly Buffer[]; nowMs: number },
): Resolved | Failure {
  if (target.kind === 'token') {
    return settings.allowRawTokens
      ? { token: target.token, environment: target.environment, handle: null }
      : RAW_REFUSED;
  }
  if (signed.kind !== 'signed') {
    return UNSIGNED;
  }
  const contents = open(target.handle, settings.handleKeys);
  if (contents === null) {
    return BAD_HANDLE;
  }
  if (contents.server !== signed.server) {
    return WRONG_SERVER;
  }
  if (contents.expiresAt * 1000 <= settings.nowMs) {
    return EXPIRED;
  }
  if (target.environment !== undefined && target.environment !== contents.environment) {
    return withDetail(
      refused(400, 'BadRequest'),
      'environment is not the handle’s: leave it out with a handle',
    );
  }
  return { token: contents.token, environment: contents.environment, handle: contents };
}
