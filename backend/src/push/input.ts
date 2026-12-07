import { isSandbox } from '../data-source.js';
import { badInput, forbidden } from '../errors.js';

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

/** A device's name as shown: trimmed, at most 100 characters, null when empty. */
export const nameOf = (name: string | null): string | null =>
  name === null ? null : name.trim().slice(0, 100) || null;

// Whose device it is (docs/api.md, "Devices and their keys"): the API key
// that registered it. Another key is refused, unless the owner's key no
// longer works (revoked or expired), when it's claimed like an unowned one.
// A request with no key (open access, the web UI) is the server's admin
// today: let through, and it claims nothing.

/** A device's owner: its key's id, null for none, and whether that key still works. */
export interface Owner {
  apiKeyId: string | null;
  live: boolean;
}

/** Whether `caller` (a key's id, null with no key) may see or act on a device `owner` has. */
export const mayTouch = (owner: Owner, caller: string | null): boolean =>
  caller === null || owner.apiKeyId === null || owner.apiKeyId === caller || !owner.live;

/** FORBIDDEN, for a device another key registered. */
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
