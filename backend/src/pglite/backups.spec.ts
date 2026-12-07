import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PGlite } from '@electric-sql/pglite';

import {
  backUp,
  backupDir,
  backupDue,
  backupName,
  backups,
  KEEP,
  rotate,
  scheduleBackups,
} from './backups.js';

const DAY = 24 * 60 * 60 * 1000;
const now = () => new Date('2026-11-29T08:00:00Z');

// A PGlite takes a second or more to start, more beside the other test files.
describe('PGlite backups', { timeout: 60_000 }, () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'deplane-backups-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  /** Empty files named as backups made on these days of November. */
  const made = (...days: number[]) => {
    days.forEach((day) => {
      writeFileSync(join(dir, backupName(new Date(Date.UTC(2026, 10, day, 8)))), '');
    });
  };

  it('go beside the data unless told where', () => {
    expect(backupDir({ PGLITE_DIR: '/data/pglite' })).toBe('/data/backups');
    expect(backupDir({ PGLITE_DIR: '/data/pglite', PGLITE_BACKUP_DIR: '/b' })).toBe('/b');
  });

  it('are named by when they were made, and read back in order', () => {
    expect(backupName(new Date('2026-11-29T08:01:02.345Z'))).toBe(
      'deplane-2026-11-29T08-01-02Z.tar.gz',
    );
    made(3, 1, 2);
    writeFileSync(join(dir, 'notes.txt'), '');
    writeFileSync(join(dir, `${backupName(new Date())}.partial`), '');
    expect(backups(dir).map(({ at }) => at.toISOString())).toEqual([
      '2026-11-01T08:00:00.000Z',
      '2026-11-02T08:00:00.000Z',
      '2026-11-03T08:00:00.000Z',
    ]);
    expect(backups(join(dir, 'none'))).toEqual([]);
  });

  it('keep the newest seven', () => {
    made(1, 2, 3, 4, 5, 6, 7, 8, 9);
    expect(rotate(dir).map((path) => path.slice(dir.length + 1))).toEqual([
      'deplane-2026-11-01T08-00-00Z.tar.gz',
      'deplane-2026-11-02T08-00-00Z.tar.gz',
    ]);
    expect(backups(dir)).toHaveLength(KEEP);
    expect(readdirSync(dir)).toHaveLength(KEEP);
    expect(rotate(dir)).toEqual([]);
  });

  it('count the ones named before the rename to Deplane, and rotate them out', () => {
    writeFileSync(join(dir, 'flights-2026-11-01T08-00-00Z.tar.gz'), '');
    made(2, 3, 4, 5, 6, 7, 8);
    expect(backupDue(dir, new Date(Date.UTC(2026, 10, 8, 9)))).toBe(false);
    expect(rotate(dir).map((path) => path.slice(dir.length + 1))).toEqual([
      'flights-2026-11-01T08-00-00Z.tar.gz',
    ]);
  });

  it('are due when the newest is a day old, or there is none', () => {
    expect(backupDue(dir, new Date())).toBe(true);
    made(28);
    const newest = Date.UTC(2026, 10, 28, 8);
    expect(backupDue(dir, new Date(newest + DAY - 1))).toBe(false);
    expect(backupDue(dir, new Date(newest + DAY))).toBe(true);
  });

  it('dump the database, which opens again from the tarball', async () => {
    const db = await PGlite.create();
    await db.exec(`create table kept (name text); insert into kept values ('UA 60')`);
    made(1, 2, 3, 4, 5, 6, 7);
    const { path, bytes } = await backUp(db, dir, new Date('2026-11-29T08:00:00Z'));
    await db.close();
    expect(path).toBe(join(dir, 'deplane-2026-11-29T08-00-00Z.tar.gz'));
    expect(bytes).toBeGreaterThan(0);
    // The oldest went to keep seven.
    expect(backups(dir)).toHaveLength(KEEP);
    const { readFileSync } = await import('node:fs');
    const restored = await PGlite.create({ loadDataDir: new Blob([readFileSync(path)]) });
    expect((await restored.query('select name from kept')).rows).toEqual([{ name: 'UA 60' }]);
    await restored.close();
  });

  it('are made at once when due, logged, and not again within the day', async () => {
    const db = await PGlite.create();
    const lines: string[] = [];
    const log = {
      log: (line: string) => lines.push(line),
      error: (line: string) => lines.push(line),
    };
    await scheduleBackups({ db, dir, log, now }).stop();
    expect(lines).toEqual([
      expect.stringMatching(
        /^Backed up the database to .*deplane-2026-11-29T08-00-00Z\.tar\.gz \(\d+\.\d MB\)$/u,
      ),
    ]);
    await scheduleBackups({ db, dir, log, now }).stop();
    expect(lines).toHaveLength(1);
    await db.close();
    // A failure is logged, not thrown.
    await scheduleBackups({ db, dir: join(dir, 'later'), log, now }).stop();
    expect(lines[1]).toMatch(/^The database's backup failed: /u);
  });
});
