// What this process's PGlite (start.ts) is: the DATABASE_URL it set, which
// env.ts lets through with DATABASE=pglite, and how to close it, which the
// app does last when it stops (app.module.ts). Kept apart from PGlite itself,
// so env.ts and the app module don't load it.

let url: string | undefined;
let closer: (() => Promise<void>) | undefined;

/** The DATABASE_URL this process's PGlite set, if it has one. */
export function servedUrl(): string | undefined {
  return url;
}

/** Records the PGlite this process started (or connected to) and how to close it. */
export function serve(at: string | undefined, close: () => Promise<void>): void {
  url = at;
  closer = close;
}

/** Closes this process's PGlite, if it has one: once, however often it's called. */
export async function closeServed(): Promise<void> {
  const close = closer;
  closer = undefined;
  await close?.();
}
