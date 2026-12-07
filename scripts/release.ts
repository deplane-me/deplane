// Releases (docs/releasing.md); what one is, in scripts/release-plan.ts.
//
//   npm run release -- 0.2.0       sets 0.2.0 everywhere on a branch off main
//                                  and opens the pull request "CHANGED: Release 0.2.0"
//   npm run release -- tag 0.2.0   once that's merged: tags the commit on main
//                                  that set 0.2.0 as v0.2.0, and pushes the tag
//   node scripts/release.ts plan   build.yml: what this run publishes (its
//                                  image tags, IMAGE and RELEASE), to $GITHUB_OUTPUT
//   node scripts/release.ts notes  build.yml: the GitHub Release's notes, above
//                                  GitHub's list of the pull requests merged since

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  agreedVersion,
  compareVersions,
  parseVersion,
  plan,
  releaseNotes,
  setVersion,
  versionsIn,
} from './release-plan.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// git's own errors go in the thrown error's message, not straight to stderr.
const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: 'pipe' }).trim();

const run = (command: string, ...args: string[]): void => {
  execFileSync(command, args, { cwd: ROOT, stdio: 'inherit' });
};

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') {
    throw new Error(`${name} isn't set`);
  }
  return value;
}

/** `npm run release -- X.Y.Z`: the pull request that sets the version. */
function openRelease(version: string): void {
  const current = agreedVersion(versionsIn());
  const next = parseVersion(version);
  const now = parseVersion(current);
  if (!next || !now || compareVersions(next, now) <= 0) {
    throw new Error(`${version} isn't X.Y.Z newer than ${current}`);
  }
  if (git('status', '--porcelain') !== '') {
    throw new Error('Commit or stash your changes first: this switches branches');
  }
  const branch = `release-${version}`;
  run('git', 'fetch', 'origin', 'main');
  run('git', 'switch', '--create', branch, 'origin/main');
  setVersion(version);
  run('git', 'commit', '--all', '--message', `CHANGED: Release ${version}`);
  run('git', 'push', '--set-upstream', 'origin', branch);
  run(
    'gh',
    'pr',
    'create',
    '--title',
    `CHANGED: Release ${version}`,
    '--body',
    `Sets the version to ${version} in every package.json and the Mac app. Once it's merged, \`npm run release -- tag ${version}\` tags that commit v${version}, and build.yml publishes the release (docs/releasing.md).`,
  );
}

/** `npm run release -- tag X.Y.Z`: tags the merged release commit and pushes the tag. */
function tagRelease(version: string): void {
  if (!parseVersion(version)) {
    throw new Error(`${version} isn't X.Y.Z`);
  }
  run('git', 'fetch', '--tags', 'origin', 'main');
  if (git('tag', '--list', `v${version}`) !== '') {
    throw new Error(`v${version} is already tagged`);
  }
  // The release pull request's commit on main, or, for a version no pull
  // request set (the first, 0.1.0), main as it is.
  const commit =
    git(
      'log',
      '--format=%H',
      '-1',
      '--fixed-strings',
      `--grep=CHANGED: Release ${version} (#`,
      'origin/main',
    ) || git('rev-parse', 'origin/main');
  const set = /"version": "([^"]*)"/u.exec(git('show', `${commit}:package.json`))?.[1];
  if (set !== version) {
    throw new Error(
      `main's package.json says ${set ?? 'nothing'}, not ${version}: merge \`npm run release -- ${version}\`'s pull request first`,
    );
  }
  run('git', 'tag', '--annotate', `v${version}`, '--message', `Deplane Server ${version}`, commit);
  run('git', 'push', 'origin', `v${version}`);
  console.log(
    `Tagged ${commit.slice(0, 7)} v${version}. build.yml publishes it: gh run list --workflow build.yml --branch v${version}`,
  );
}

function isOnMain(sha: string): boolean {
  try {
    git('merge-base', '--is-ancestor', sha, 'origin/main');
    return true;
  } catch {
    return false;
  }
}

/** build.yml's plan step. */
function planStep(): void {
  const offset = Number(process.env.RUN_OFFSET ?? '0') || 0;
  const sha = required('GITHUB_SHA');
  const planned = plan({
    ref: required('GITHUB_REF'),
    sha,
    run: Number(required('GITHUB_RUN_NUMBER')) + offset,
    versions: versionsIn(),
    tags: git('tag', '--list').split('\n').filter(Boolean),
    onMain: isOnMain(sha),
  });
  const output = Object.entries({ ...planned, tags: planned.tags.join(' ') })
    .map(([key, value]) => `${key}=${value}\n`)
    .join('');
  appendFileSync(required('GITHUB_OUTPUT'), output);
  const what =
    planned.kind === 'release' ? `Release ${planned.version}` : `main, ${planned.release}`;
  appendFileSync(required('GITHUB_STEP_SUMMARY'), `${what}: tags ${planned.tags.join(', ')}\n`);
}

/** build.yml's release job: the notes, on stdout. */
function notesStep(): void {
  process.stdout.write(
    releaseNotes({
      version: required('VERSION'),
      repo: required('GITHUB_REPOSITORY'),
      previous: process.env.PREVIOUS ?? '',
      images: [
        { name: 'The server', image: required('APP_IMAGE'), digest: required('APP_DIGEST') },
        {
          name: 'The push relay',
          image: required('RELAY_IMAGE'),
          digest: required('RELAY_DIGEST'),
        },
      ],
    }),
  );
}

if (import.meta.main) {
  const [command = '', version = ''] = process.argv.slice(2);
  try {
    if (command === 'plan') {
      planStep();
    } else if (command === 'notes') {
      notesStep();
    } else if (command === 'tag') {
      tagRelease(version);
    } else if (parseVersion(command)) {
      openRelease(command);
    } else {
      throw new Error(
        'Usage: npm run release -- X.Y.Z | npm run release -- tag X.Y.Z (docs/releasing.md)',
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(process.env.GITHUB_ACTIONS === 'true' ? `::error::${message}` : message);
    process.exitCode = 1;
  }
}
