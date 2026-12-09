import { eq, sql } from 'drizzle-orm';

import { apiKeys } from '../core/api-keys/api-keys.table.js';
import type { Database } from '../core/database/index.js';
import { isSandbox } from '../data-source.js';
import { badInput, forbidden } from '../errors.js';
import { type devices, keyHasOtherDevices } from '../sourced/gate.js';

// What the app sends about its device, checked: BAD_INPUT, saying what's
// wrong, for anything that isn't what a phone gives.

const DEVICE_ID = /^[A-Za-z0-9-]{1,64}$/u;
const TOKEN = /^[0-9a-fA-F]{8,512}$/u;

export function deviceIdOf(id: string): string {
  if (!DEVICE_ID.test(id)) {
    throw badInput('A device id is letters, digits and dashes (a UUID), at most 64.');
  }
  return id;
}

/** A relay handle (relay/README.md, "Handles"): dh1. and base64url, kept as it is. */
const HANDLE = /^dh1\.[A-Za-z0-9_-]{80,600}$/u;

/**
 * A token as the app gives it: a relay handle, as it is, or a raw hex token,
 * lower case (docs/PUSH-CONTRACT.md); null stays null.
 */
export function tokenOf(token: string | null, what: string): string | null {
  if (token === null) {
    return null;
  }
  if (HANDLE.test(token)) {
    return token;
  }
  if (!TOKEN.test(token)) {
    throw badInput(`The ${what} must be a relay handle, or hex as the phone gives it.`);
  }
  return token.toLowerCase();
}

/**
 * The app a device's tokens are for, as it registered it: one of `topics`
 * (APNS_TOPIC and APNS_TOPICS, push/mode.ts), else BAD_INPUT; null stays
 * null (APNS_TOPIC, or what it was).
 */
export function topicOf(topic: string | null, topics: readonly string[]): string | null {
  if (topic === null || topics.includes(topic)) {
    return topic;
  }
  throw badInput(
    `This server doesn’t push to ${topic.slice(0, 200)}: it pushes to ${topics.join(', ')}.`,
  );
}

/** A registration's notify and topic, each only when given: null or left out keeps what was stored. */
export const keptUnlessGiven = (input: { notify: boolean | null; topic?: string | null }) => ({
  ...(input.notify === null ? {} : { notify: input.notify }),
  ...(input.topic === null || input.topic === undefined ? {} : { topic: input.topic }),
});

/** A device's name as shown: trimmed, at most 100 characters, null when empty. */
export const nameOf = (name: string | null): string | null =>
  name === null ? null : name.trim().slice(0, 100) || null;

// Whose device it is (docs/api.md, "Devices and their keys"): the API key
// that registered it. Another user's working key is refused. Another key of
// the same user (the phone paired again, which gave it a new key) takes the
// device over, as does any key when the owner's no longer works (revoked or
// expired), or the device has no owner. A request with no key (open access,
// the web UI) is the server's admin today: let through, and it claims nothing.

/** A device's owner, as `caller` sees it: its key's id, null for none, and that key's standing. */
export interface Owner {
  apiKeyId: string | null;
  /** Whether that key still works (unrevoked, unexpired). */
  live: boolean;
  /** Whether that key is the caller's user's too (a key with no user is the owner's). */
  sameUser: boolean;
  /**
   * Whether that key is this phone's earlier pairing: both it and the
   * caller's key are phones' (named as a pairing names a phone's key, `phone`
   * or `phone: …`), it was made before the caller's, and it has no other
   * device. Only asked of the same user's working key.
   */
  earlierPairing: boolean;
}

/** An owner with nothing else to know: no key, or the caller's own. */
export const plainOwner = (apiKeyId: string | null): Owner => ({
  apiKeyId,
  live: true,
  sameUser: true,
  earlierPairing: false,
});

/** Whether `caller` (a key's id, null with no key) may see or act on a device `owner` has. */
export const mayTouch = (owner: Owner, caller: string | null): boolean =>
  caller === null ||
  owner.apiKeyId === null ||
  owner.apiKeyId === caller ||
  !owner.live ||
  owner.sameUser;

/**
 * Whether a write by `caller` takes the device over from another working key
 * of the same user (the phone paired again): the device becomes the
 * caller's, and the trail says so.
 */
export const takesOver = (owner: Owner, caller: string | null): boolean =>
  caller !== null &&
  owner.apiKeyId !== null &&
  owner.apiKeyId !== caller &&
  owner.live &&
  owner.sameUser;

/**
 * The key a takeover retires (revokes), or null: the owner's, when it's this
 * phone's earlier pairing (Owner.earlierPairing), so a phone paired again
 * doesn't leave its old keys working. Any other key of the user (the Mac
 * app's, a script's, a browser's, a phone with other devices) is left as it is.
 */
export const retiredBy = (owner: Owner, caller: string | null): string | null =>
  takesOver(owner, caller) && owner.earlierPairing ? owner.apiKeyId : null;

/** FORBIDDEN, for a device another user's key registered. */
export const othersDevice = () => forbidden('This device is registered by another key.');

/**
 * On a Preview Server a device in a sandbox (`preview:<device>`, its own: a
 * sandbox may only name its own device) is that sandbox's: a write about it
 * from any other data source (the shared preview, another sandbox) is
 * FORBIDDEN, whatever key it has or hasn't. Elsewhere there are no sandboxes.
 */
export function keptInSandbox(row: { dataSource: string } | undefined, dataSource: string): void {
  if (row !== undefined && isSandbox(row.dataSource) && row.dataSource !== dataSource) {
    throw forbidden(
      'This device is in its own sandbox on this Preview Server: only its own requests (X-Deplane-Device) can change it.',
    );
  }
}

/** The owner a write by `caller` leaves on a device (it claims an unowned one), or FORBIDDEN. */
export function ownerAfter(owner: Owner, caller: string | null): string | null {
  if (!mayTouch(owner, caller)) {
    throw othersDevice();
  }
  return caller ?? owner.apiKeyId;
}

// The same rules read from the database: the owner's key as the caller sees
// it, and what a write leaves (a claim, a takeover, an earlier pairing's key
// retired).

type DeviceRow = typeof devices.$inferSelect;
type Tx = Parameters<Parameters<Database['db']['transaction']>[0]>[0];

/** What a write leaves as a device's owner, and the takeover it was, if any (takesOver). */
export interface Claim {
  apiKeyId: string | null;
  takeover: {
    from: string;
    to: string;
    /** The earlier pairing's key, revoked with it (retiredBy). */
    retired: { keyId: string; name: string } | null;
  } | null;
}

/** What ownerOf asks of the owner's key, beside the caller's. */
interface KeyFacts extends Record<string, unknown> {
  live: boolean;
  /** Null only on a server with no owner (its migrations not run). */
  same_user: boolean | null;
  phones: boolean;
}

/**
 * A device's owner as `caller` sees it (Owner): whether its key still works
 * (unrevoked, unexpired, as authenticating it asks), whether it's the
 * caller's user's (a key with no api_key_users row is the owner's,
 * users/users.table.ts), and whether it's this phone's earlier pairing (both
 * keys named as pairing names a phone's, pairing/phones.ts; it made first; no
 * other device). Asked only when it matters: another key's device.
 */
export async function ownerOf(
  db: Pick<Tx, 'execute' | 'select'>,
  row: DeviceRow | undefined,
  caller: string | null,
): Promise<Owner> {
  const apiKeyId = row?.apiKeyId ?? null;
  if (row === undefined || apiKeyId === null || caller === null || apiKeyId === caller) {
    return plainOwner(apiKeyId);
  }
  const result = await db.execute<KeyFacts>(sql`
    select
      (k.revoked_at is null and (k.expires_at is null or k.expires_at > now())) as live,
      coalesce(
        (select u.user_id from api_key_users u where u.api_key_id = k.id),
        (select o.id from users o where o.role = 'owner'))
      = coalesce(
        (select u.user_id from api_key_users u where u.api_key_id = c.id),
        (select o.id from users o where o.role = 'owner')) as same_user,
      (btrim(k.name) ~ '^phone(:|$)' and btrim(c.name) ~ '^phone(:|$)'
        and k.created_at < c.created_at) as phones
    from api_keys k, api_keys c
    where k.id = ${apiKeyId} and c.id = ${caller}`);
  const [facts] = result.rows;
  if (facts === undefined) {
    // No such key (or caller): nobody's to keep.
    return { apiKeyId, live: false, sameUser: false, earlierPairing: false };
  }
  const sameUser = facts.same_user === true;
  const earlierPairing =
    facts.live && sameUser && facts.phones && !(await keyHasOtherDevices(db, apiKeyId, row.id));
  return { apiKeyId, live: facts.live, sameUser, earlierPairing };
}

/**
 * The owner a write by `caller` leaves on the device, in the write's
 * transaction (ownerAfter): FORBIDDEN for another user's working key. A
 * takeover from the same user's other key is noted, for the trail, and when
 * that key is this phone's earlier pairing it's revoked here, in the same
 * transaction (retiredBy).
 */
export async function claim(
  tx: Tx,
  row: DeviceRow | undefined,
  caller: string | null,
): Promise<Claim> {
  const owner = await ownerOf(tx, row, caller);
  const apiKeyId = ownerAfter(owner, caller);
  if (!takesOver(owner, caller) || owner.apiKeyId === null || caller === null) {
    return { apiKeyId, takeover: null };
  }
  const retiring = retiredBy(owner, caller);
  const [retired] =
    retiring === null
      ? []
      : await tx
          .update(apiKeys)
          .set({ revokedAt: sql`coalesce(${apiKeys.revokedAt}, now())` })
          .where(eq(apiKeys.id, retiring))
          .returning({ keyId: apiKeys.id, name: apiKeys.name });
  return { apiKeyId, takeover: { from: owner.apiKeyId, to: caller, retired: retired ?? null } };
}
