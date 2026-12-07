import { useSyncExternalStore } from 'react';

// This browser's way in (frontend/DESIGN.md, "Signing in"). With the backend's
// OPEN_ACCESS off, its default, every request needs an API key: the browser
// keeps its own in localStorage and sends it on every request (GraphQL,
// GET /api/events) as `Authorization: Bearer <key>`. It gets one by trading a
// pairing code at POST /api/pair (api/sign-in.ts), or by having one pasted.
// A 401 for what this browser sent (no key, or one that stopped working)
// shows the Sign in page instead of the app (routes/__root.tsx). With
// OPEN_ACCESS on, no key is needed and none is asked for.

const STORAGE = 'deplane.apiKey';

/** Where this browser stands: its key (null for none), and whether the server refused what it sent. */
export interface Auth {
  key: string | null;
  needsSignIn: boolean;
}

const read = (): string | null => {
  try {
    return localStorage.getItem(STORAGE);
  } catch {
    // Storage off: no key kept.
    return null;
  }
};

const write = (key: string | null): void => {
  try {
    if (key === null) {
      localStorage.removeItem(STORAGE);
    } else {
      localStorage.setItem(STORAGE, key);
    }
  } catch {
    // Storage off: the key lasts this page.
  }
};

let state: Auth = { key: read(), needsSignIn: false };
const listeners = new Set<() => void>();

function set(next: Auth): void {
  state = next;
  for (const listener of listeners) {
    listener();
  }
}

/** The key this browser sends now; null for none. */
export const storedKey = (): string | null => state.key;

/** The header that carries `key`: none without one. */
export const authorization = (key: string | null): Record<string, string> =>
  key === null ? {} : { Authorization: `Bearer ${key}` };

/**
 * The server answered 401 to a request that sent `sent`: the key it had (now
 * forgotten), or none. A late answer to a key that's since changed (signed in
 * again meanwhile) is ignored.
 */
export function refused(sent: string | null): void {
  if (sent !== state.key || state.needsSignIn) {
    return;
  }
  write(null);
  set({ key: null, needsSignIn: true });
}

/** Keeps `key` for this browser and lets the app in. */
export function signIn(key: string): void {
  write(key);
  set({ key, needsSignIn: false });
}

/** Forgets this browser's key. The next 401 asks for a sign-in again (none comes with OPEN_ACCESS on). */
export function signOut(): void {
  write(null);
  set({ key: null, needsSignIn: false });
}

/** Reads the key from storage again: for tests, which change it between renders. */
export function reloadAuth(): void {
  set({ key: read(), needsSignIn: false });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** This browser's sign-in, kept current. */
export const useAuth = (): Auth => useSyncExternalStore(subscribe, () => state);
