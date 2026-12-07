import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runningServer, SERVER_FILE } from './announce.js';
import { backUp } from './backups.js';
import { DataDirInUse, LOCK_FILE } from './lock.js';
import { restore } from './restore.js';
import { PGDATA, serveDataDir } from './server.js';

// A PGlite takes a second or more to start, more beside the other test files.
describe('PGLITE_DIR', { timeout: 60_000 }, () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'deplane-pglite-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('is served, announced, and put back from a backup', async () => {
    const data = join(dir, 'pglite');
    const served = await serveDataDir(data, { announce: true });
    expect(await runningServer(data)).toBe(served.port);
    await served.db.exec(`create table kept (name text); insert into kept values ('before')`);
    const { path } = await backUp(served.db, join(dir, 'backups'));
    await served.db.exec(`update kept set name = 'after'`);
    // Not while it's open.
    await expect(restore(data, path)).rejects.toThrow(DataDirInUse);
    await served.close();
    expect(readdirSync(data)).toEqual([PGDATA]);
    expect(await runningServer(data)).toBeUndefined();

    const { aside } = await restore(data, path, new Date('2026-11-29T08:00:00Z'));
    expect(aside).toBe(join(data, `${PGDATA}.before-restore-2026-11-29T08-00-00.000Z`));
    const again = await serveDataDir(data);
    expect((await again.db.query('select name from kept')).rows).toEqual([{ name: 'before' }]);
    await again.close();
    expect(existsSync(join(data, LOCK_FILE))).toBe(false);
  });

  it('is left as it was when the backup is no good', async () => {
    const data = join(dir, 'pglite');
    writeFileSync(join(dir, 'bad.tar.gz'), 'not a tarball');
    await expect(restore(data, join(dir, 'bad.tar.gz'))).rejects.toThrow(
      /bad\.tar\.gz isn't a backup \(a \.tar\.gz of the data\): nothing changed$/u,
    );
    expect(existsSync(data)).toBe(false);
    expect(existsSync(join(data, LOCK_FILE))).toBe(false);
  });

  it("isn't served by a server.json whose process is gone or isn't the lock's", async () => {
    const data = join(dir, 'pglite');
    expect(await runningServer(data)).toBeUndefined();
    rmSync(data, { recursive: true, force: true });
    const served = await serveDataDir(data);
    try {
      // The lock is this process's; a server.json naming another isn't believed.
      writeFileSync(join(data, SERVER_FILE), JSON.stringify({ pid: 2 ** 30, port: served.port }));
      expect(await runningServer(data)).toBeUndefined();
      writeFileSync(join(data, SERVER_FILE), 'garbled');
      expect(await runningServer(data)).toBeUndefined();
      // Its process, but nothing on the port.
      writeFileSync(join(data, SERVER_FILE), JSON.stringify({ pid: process.pid, port: 1 }));
      expect(await runningServer(data)).toBeUndefined();
    } finally {
      await served.close();
    }
  });
});
