import { readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { resolve } from 'node:path';

// What the server is running as and on, in words, for Settings' Server
// section (server.resolver.ts): plain functions over what they're given
// (runtime.spec.ts).

/** "Kubernetes · pod deplane-7c9d4b-x2k8q", "macOS · home-mini", "Linux · build-box". */
export function runningAs(
  env: Record<string, string | undefined>,
  platform: string = process.platform,
  host: string = hostname(),
): string {
  if (env['KUBERNETES_SERVICE_HOST'] !== undefined) {
    const pod = env['POD_NAME'] ?? env['HOSTNAME'] ?? host;
    return `Kubernetes · pod ${pod}`;
  }
  const system = platform === 'darwin' ? 'macOS' : platform === 'linux' ? 'Linux' : platform;
  return `${system} · ${host}`;
}

/**
 * The database in words: "PostgreSQL 17.6 · deplane-db-rw" (the server's
 * version and DATABASE_URL's host, never its user or password), "PGlite
 * (PostgreSQL 17.4) in this process".
 */
export function databaseIn(
  version: string | null,
  options: { pglite: boolean; url: string | undefined },
): string {
  const release = /PostgreSQL \d+(?:\.\d+)?/u.exec(version ?? '')?.[0] ?? null;
  if (options.pglite) {
    return release === null ? 'PGlite in this process' : `PGlite (${release}) in this process`;
  }
  if (options.url === undefined) {
    return 'None (DATABASE_URL unset)';
  }
  let host: string | null;
  try {
    host = new URL(options.url).hostname || null;
  } catch {
    host = null;
  }
  return [release ?? 'PostgreSQL', host].filter((part) => part !== null).join(' · ');
}

/** The backend's package version, from the package.json it runs beside; null when it can't be read. */
export function packageVersion(path = resolve('package.json')): string | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    return typeof parsed === 'object' &&
      parsed !== null &&
      'version' in parsed &&
      typeof parsed.version === 'string'
      ? parsed.version
      : null;
  } catch {
    return null;
  }
}
