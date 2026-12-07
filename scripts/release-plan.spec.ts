import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  agreedVersion,
  packageFiles,
  plan,
  type PlanInput,
  previousRelease,
  releaseNotes,
  setVersion,
  versionsIn,
} from './release-plan.ts';

// docs/releasing.md: one version everywhere, a release is a vX.Y.Z tag on
// main whose version matches, and what each build publishes.

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SHA = '81a4937c0ffee0000000000000000000000000000';

const versions = (version: string) =>
  Object.fromEntries(
    [...packageFiles(), 'platforms/macos/project.yml'].map((file) => [file, version]),
  );

const input = (over: Partial<PlanInput>): PlanInput => ({
  ref: 'refs/heads/main',
  sha: SHA,
  run: 94,
  versions: versions('0.1.0'),
  tags: [],
  onMain: true,
  ...over,
});

describe('the version', () => {
  it('is the same in every package.json and the Mac app', () => {
    const here = versionsIn();
    expect(Object.keys(here)).toEqual(
      expect.arrayContaining([
        'package.json',
        'backend/package.json',
        'frontend/package.json',
        'relay/package.json',
        'platforms/macos/project.yml',
      ]),
    );
    expect(agreedVersion(here)).toMatch(/^\d+\.\d+\.\d+$/u);
  });

  it('names the files that differ', () => {
    expect(() => agreedVersion({ ...versions('0.2.0'), 'relay/package.json': '0.1.0' })).toThrow(
      "package.json's version is 0.2.0, but relay/package.json's is 0.1.0",
    );
    expect(() => agreedVersion(versions('0.2'))).toThrow("isn't X.Y.Z");
  });

  it('is set everywhere at once, the lockfile too', () => {
    const copy = mkdtempSync(join(tmpdir(), 'release-'));
    try {
      for (const file of [...packageFiles(), 'package-lock.json', 'platforms/macos/project.yml']) {
        cpSync(join(ROOT, file), join(copy, file));
      }
      setVersion('7.8.9', copy);
      expect(agreedVersion(versionsIn(copy))).toBe('7.8.9');
      const lock: unknown = JSON.parse(readFileSync(join(copy, 'package-lock.json'), 'utf8'));
      expect(lock).toMatchObject({
        version: '7.8.9',
        packages: {
          '': { version: '7.8.9' },
          backend: { version: '7.8.9' },
          frontend: { version: '7.8.9' },
          relay: { version: '7.8.9' },
          'packages/apns': { version: '7.8.9' },
        },
      });
      // Only the version: the rest of each file as it was.
      expect(readFileSync(join(copy, 'package.json'), 'utf8')).toBe(
        readFileSync(join(ROOT, 'package.json'), 'utf8').replace(
          /"version": "[^"]*"/u,
          '"version": "7.8.9"',
        ),
      );
      expect(readFileSync(join(copy, 'platforms/macos/project.yml'), 'utf8')).toContain(
        "MARKETING_VERSION: '7.8.9'",
      );
    } finally {
      rmSync(copy, { recursive: true, force: true });
    }
  });
});

describe('what build.yml publishes', () => {
  it('from main: <run>-<sha> for image automation and edge, never latest', () => {
    expect(plan(input({}))).toEqual({
      kind: 'main',
      version: '0.1.0',
      release: '0.1.0-dev',
      build: '94-81a4937',
      tags: ['94-81a4937', 'edge'],
      previous: '',
    });
  });

  it('from main after a release: the next patch, -dev', () => {
    expect(plan(input({ tags: ['v0.1.0', 'mac-0.1.0-1'] })).release).toBe('0.1.1-dev');
  });

  it('from a tag: X.Y.Z, X.Y, X and latest, reporting a plain X.Y.Z', () => {
    expect(
      plan(
        input({
          ref: 'refs/tags/v1.4.2',
          versions: versions('1.4.2'),
          tags: ['v1.3.0', 'v1.4.1', 'v1.4.2', 'v2.0.0', 'mac-1.4.2-7'],
        }),
      ),
    ).toEqual({
      kind: 'release',
      version: '1.4.2',
      release: '1.4.2',
      build: '1.4.2',
      tags: ['1.4.2', '1.4', '1', 'latest'],
      previous: 'v1.4.1',
    });
  });

  it('refuses a tag that isn’t package.json’s version', () => {
    expect(() => plan(input({ ref: 'refs/tags/v0.2.0' }))).toThrow(
      "The tag is v0.2.0, but package.json's version is 0.1.0",
    );
  });

  it('refuses a tag that isn’t vX.Y.Z, or isn’t on main', () => {
    for (const tag of ['v0.1', '0.1.0', 'v0.1.0-rc.1', 'mac-0.1.0-1']) {
      expect(() => plan(input({ ref: `refs/tags/${tag}` }))).toThrow("isn't a release tag");
    }
    expect(() => plan(input({ ref: 'refs/tags/v0.1.0', onMain: false }))).toThrow("isn't on main");
  });

  it('refuses any other branch', () => {
    expect(() => plan(input({ ref: 'refs/heads/feature' }))).toThrow(
      'publishes main and vX.Y.Z tags only',
    );
  });

  it('finds the release before, ignoring the Mac app’s tags', () => {
    expect(previousRelease(['v0.9.0', 'v0.10.0', 'mac-0.11.0-3'], [0, 11, 0])).toBe('v0.10.0');
    expect(previousRelease(['mac-0.1.0-1'], [0, 1, 0])).toBe('');
  });
});

describe('the GitHub Release’s notes', () => {
  const images = [
    { name: 'The server', image: 'ghcr.io/deplane-me/deplane', digest: 'sha256:aaa' },
    { name: 'The push relay', image: 'ghcr.io/deplane-me/deplane-relay', digest: 'sha256:bbb' },
  ];

  it('give each image’s tags and digest, the upgrade steps and what changed', () => {
    const notes = releaseNotes({
      version: '0.2.0',
      repo: 'deplane-me/deplane',
      previous: 'v0.1.0',
      images,
    });
    expect(notes).toContain('`ghcr.io/deplane-me/deplane:0.2.0`');
    expect(notes).toContain('`ghcr.io/deplane-me/deplane@sha256:aaa`');
    expect(notes).toContain('`ghcr.io/deplane-me/deplane-relay@sha256:bbb`');
    expect(notes).toContain('`0.2.0`, `0.2`, `0` and `latest`');
    expect(notes).toContain(
      'https://github.com/deplane-me/deplane/blob/v0.2.0/docs/server.md#upgrading',
    );
    expect(notes).toContain('https://github.com/deplane-me/deplane/compare/v0.1.0...v0.2.0');
    expect(notes).toContain('Before 1.0');
  });

  it('say nothing of 0.x from 1.0 on, and call the first the first', () => {
    const notes = releaseNotes({
      version: '1.0.0',
      repo: 'deplane-me/deplane',
      previous: '',
      images,
    });
    expect(notes).not.toContain('Before 1.0');
    expect(notes).toContain('The first release.');
  });
});
