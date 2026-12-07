import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DataDirInUse, isAlive, LOCK_FILE, lockDataDir, lockPid } from './lock.js';

describe('the data directory lock', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'deplane-lock-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('is taken with the pid, and let go of', () => {
    const lock = lockDataDir(dir, 4242, () => true);
    expect(readFileSync(join(dir, LOCK_FILE), 'utf8')).toBe('4242\n');
    expect(lockPid(dir)).toBe(4242);
    lock.release();
    expect(lockPid(dir)).toBeUndefined();
  });

  it('makes the directory', () => {
    const inside = join(dir, 'a', 'b');
    lockDataDir(inside).release();
    expect(lockPid(inside)).toBeUndefined();
  });

  it('is refused while a live process holds it', () => {
    const held = lockDataDir(dir, 4242, () => true);
    expect(() => lockDataDir(dir, 5151, (pid) => pid === 4242)).toThrow(DataDirInUse);
    expect(() => lockDataDir(dir, 5151, (pid) => pid === 4242)).toThrow(/in use by process 4242/u);
    held.release();
    lockDataDir(dir, 5151, () => true).release();
  });

  it('is refused to this process while it holds it, its pid or not', () => {
    const held = lockDataDir(dir);
    expect(() => lockDataDir(dir)).toThrow(DataDirInUse);
    held.release();
    // Released twice: the second does nothing.
    const again = lockDataDir(dir);
    held.release();
    expect(lockPid(dir)).toBe(process.pid);
    again.release();
  });

  it("clears a stale lock: its process gone, or this one's own pid (a container restarted)", () => {
    writeFileSync(join(dir, LOCK_FILE), '4242\n');
    const taken = lockDataDir(dir, 5151, () => false);
    expect(lockPid(dir)).toBe(5151);
    taken.release();
    writeFileSync(join(dir, LOCK_FILE), '1\n');
    lockDataDir(dir, 1, () => true).release();
    // A lock file cut short (the power lost while it was written).
    writeFileSync(join(dir, LOCK_FILE), '');
    lockDataDir(dir, 5151, () => true).release();
  });

  it("doesn't remove a lock that's since become another's", () => {
    const lock = lockDataDir(dir, 4242, () => true);
    writeFileSync(join(dir, LOCK_FILE), '5151\n');
    lock.release();
    expect(lockPid(dir)).toBe(5151);
  });

  it('knows a live process from a gone one', () => {
    expect(isAlive(process.pid)).toBe(true);
    // Past any system's largest pid.
    expect(isAlive(2 ** 30)).toBe(false);
  });
});
