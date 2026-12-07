import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { databaseIn, packageVersion, runningAs } from './runtime.js';

describe('what the server runs as', () => {
  it('is its pod on Kubernetes', () => {
    expect(
      runningAs({ KUBERNETES_SERVICE_HOST: '10.96.0.1', POD_NAME: 'deplane-7c9d4b-x2k8q' }),
    ).toBe('Kubernetes · pod deplane-7c9d4b-x2k8q');
    expect(runningAs({ KUBERNETES_SERVICE_HOST: '10.96.0.1', HOSTNAME: 'deplane-1' })).toBe(
      'Kubernetes · pod deplane-1',
    );
  });

  it('is the system and host anywhere else', () => {
    expect(runningAs({}, 'darwin', 'home-mini')).toBe('macOS · home-mini');
    expect(runningAs({}, 'linux', 'build-box')).toBe('Linux · build-box');
    expect(runningAs({}, 'win32', 'box')).toBe('win32 · box');
  });
});

describe('the database in words', () => {
  const version = 'PostgreSQL 17.6 (Debian 17.6-1) on x86_64-pc-linux-gnu, compiled by gcc';

  it('is Postgres’s release and the host, never the user or password', () => {
    const url = 'postgres://deplane:secret@deplane-db-rw.deplane.svc:5432/deplane';
    expect(databaseIn(version, { pglite: false, url })).toBe(
      'PostgreSQL 17.6 · deplane-db-rw.deplane.svc',
    );
    expect(databaseIn(null, { pglite: false, url })).toBe('PostgreSQL · deplane-db-rw.deplane.svc');
    expect(databaseIn(version, { pglite: false, url: 'not a url' })).toBe('PostgreSQL 17.6');
  });

  it('is PGlite in this process, or none', () => {
    expect(databaseIn('PostgreSQL 17.4 on wasm', { pglite: true, url: 'x' })).toBe(
      'PGlite (PostgreSQL 17.4) in this process',
    );
    expect(databaseIn(null, { pglite: true, url: undefined })).toBe('PGlite in this process');
    expect(databaseIn(null, { pglite: false, url: undefined })).toBe('None (DATABASE_URL unset)');
  });
});

describe('the package version', () => {
  it('is package.json’s, or null', () => {
    const dir = mkdtempSync(join(tmpdir(), 'deplane-version-'));
    writeFileSync(join(dir, 'package.json'), '{"version":"0.1.0"}');
    writeFileSync(join(dir, 'other.json'), '{"name":"x"}');
    expect(packageVersion(join(dir, 'package.json'))).toBe('0.1.0');
    expect(packageVersion(join(dir, 'other.json'))).toBeNull();
    expect(packageVersion(join(dir, 'missing.json'))).toBeNull();
  });
});
