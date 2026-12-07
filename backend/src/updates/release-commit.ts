import { z } from 'zod';

import { type Fetcher, HEADERS, REPO_API, refusalOf, TIMEOUT_MS } from './github.js';
import { parseVersion } from './versions.js';

// Whether a build of main is a release (update-check.ts): build.yml builds
// each merge to main before its release is tagged, so the release commit's
// own build reports X.Y.Z-dev beside `<run>-<sha>` (docs/releasing.md),
// though it's X.Y.Z. Its `<sha>` against the commit the release's tag
// points at says which. Only that exact commit counts: whether another
// commit comes before or after the tag would take more requests (GitHub's
// compare), so it isn't asked.

/** A tag's ref: the commit it points at, or (an annotated tag, as `npm run release` makes) its tag object. */
export const tagRefUrl = (tag: string): string => `${REPO_API}/git/ref/tags/${tag}`;

/** An annotated tag's object: the commit it points at. */
export const tagObjectUrl = (sha: string): string => `${REPO_API}/git/tags/${sha}`;

/** A git ref or tag object's answer: what it points at. */
const GitObject = z.object({ object: z.object({ type: z.string(), sha: z.string() }) });

/** A build of main, as build.yml tags its image (IMAGE): `<run>-<sha>`. */
const MAIN_BUILD = /^\d+-([0-9a-f]{7,40})$/u;

/** The commit a build of main was made from (IMAGE's `<sha>`, abbreviated); null for a release's build or one by hand. */
export function buildCommitOf(build: string): string | null {
  return MAIN_BUILD.exec(build.trim().toLowerCase())?.[1] ?? null;
}

/**
 * The release this build may be, whose tag's commit telling its standing
 * needs: X.Y.Z for a build of main (with a known commit) reporting
 * X.Y.Z-dev once X.Y.Z is out. That's either a build made before the
 * release was tagged (older) or a build of the very commit the tag points
 * at (the release itself). Only then is GitHub asked for a tag's commit.
 * Null for anything else: the versions say it all.
 */
export function releaseToCheck(current: string, build: string, versions: string[]): string | null {
  const ours = parseVersion(current);
  if (buildCommitOf(build) === null || ours === null || ours.pre.length === 0) {
    return null;
  }
  const core = `${String(ours.major)}.${String(ours.minor)}.${String(ours.patch)}`;
  return versions.includes(core) ? core : null;
}

/** Whether a build of main was made from `commit` (a full sha): its abbreviated sha is that commit's. */
export function isBuildOf(build: string, commit: string | null): boolean {
  const ours = buildCommitOf(build);
  return ours !== null && commit !== null && commit.toLowerCase().startsWith(ours);
}

/** GitHub answered, but not with what was asked for: its words. */
export class Refusal extends Error {}

/** A ref or tag object's answer from GitHub: what it points at. */
async function gitObjectAt(fetcher: Fetcher, url: string) {
  const response = await fetcher(url, {
    headers: HEADERS,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Refusal(refusalOf(response));
  }
  const parsed = GitObject.safeParse(await response.json());
  if (!parsed.success) {
    throw new Refusal('GitHub’s answer wasn’t a git object.');
  }
  return parsed.data.object;
}

/**
 * The commit `tag` points at (a full sha): the ref, then, for an annotated
 * tag (`npm run release` makes those), its tag object. One request for a
 * lightweight tag, two for an annotated one. Throws a Refusal, or fetch's
 * own error.
 */
export async function tagCommitOf(fetcher: Fetcher, tag: string): Promise<string> {
  let target = await gitObjectAt(fetcher, tagRefUrl(tag));
  if (target.type === 'tag') {
    target = await gitObjectAt(fetcher, tagObjectUrl(target.sha));
  }
  if (target.type !== 'commit') {
    throw new Refusal(`${tag} points at a ${target.type}, not a commit.`);
  }
  return target.sha.toLowerCase();
}
