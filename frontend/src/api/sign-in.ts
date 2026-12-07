import { z } from 'zod/mini';

import { graphql } from '@/gql';
import { codeOf } from '@/model/pairing-link.ts';
import { browserDeviceName, pairRefusedText } from '@/model/sign-in.ts';

import { isUnauthorized, request } from './graphql.ts';

// The Sign in page's two ways to a key (api/auth.ts keeps it): a pairing
// code traded at POST /api/pair, which needs no key (backend/src/pairing/
// pairing.controller.ts), as `client: browser`, so the key is named
// `browser: Web browser (…)` and isn't counted as a phone; or a key pasted,
// tried on a query first (viewer, which a member's key may ask too).

/** A sign-in that didn't work, with the sentence to show. */
class SignInError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SignInError';
  }
}

/** What POST /api/pair answers: the key, or why not. */
const Answer = z.object({ apiKey: z.optional(z.string()), error: z.optional(z.string()) });

/**
 * Trades a pairing link (or the code in one) for this browser's own key, or
 * throws a SignInError saying why not.
 */
export async function redeemCode(given: string): Promise<string> {
  const response = await globalThis.fetch(`${globalThis.location.origin}/api/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code: codeOf(given),
      deviceName: browserDeviceName(globalThis.navigator.userAgent),
      client: 'browser',
    }),
  });
  const answer = Answer.safeParse(await response.json().catch(() => ({})));
  const apiKey = answer.data?.apiKey;
  if (!response.ok || apiKey === undefined) {
    throw new SignInError(pairRefusedText(response.status, answer.data?.error));
  }
  return apiKey;
}

const KEY_CHECK = graphql(`
  query KeyCheck {
    viewer {
      userId
    }
  }
`);

/** Answers the key if the server takes it, or throws a SignInError. */
export async function checkKey(key: string): Promise<string> {
  const trimmed = key.trim();
  try {
    await request(KEY_CHECK, { key: trimmed });
    return trimmed;
  } catch (error) {
    throw new SignInError(
      isUnauthorized(error)
        ? 'That key wasn’t accepted: it’s mistyped, revoked, or lacks the flights scope.'
        : error instanceof Error
          ? error.message
          : String(error),
    );
  }
}
