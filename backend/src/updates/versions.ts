// Versions as docs/releasing.md has them: a release is X.Y.Z, a build of main
// X.Y.Z-dev (the next version, not out yet), compared as semver does
// (https://semver.org, "Precedence"): a pre-release such as 0.2.1-dev comes
// before 0.2.1, and after 0.2.0.

/** A version read from its text: "0.2.1-dev" is 0, 2, 1 and ["dev"]. */
export interface Version {
  major: number;
  minor: number;
  patch: number;
  /** The pre-release's dot-separated parts ("dev", "rc.1"); empty for a release. */
  pre: string[];
}

const SEMVER =
  /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u;

/** "0.2.1-dev", "v0.2.0" or "1.0.0+build.5"; null for anything else ("unknown", "0.2", "95-81a4937"). */
export function parseVersion(text: string): Version | null {
  const match = SEMVER.exec(text.trim());
  if (match === null) {
    return null;
  }
  const [, major = '0', minor = '0', patch = '0', pre] = match;
  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    pre: pre === undefined ? [] : pre.split('.'),
  };
}

const NUMERIC = /^\d+$/u;

/** Two pre-release parts: numbers by value, below words, words in ASCII order. */
function comparePart(a: string, b: string): number {
  const aNumber = NUMERIC.test(a);
  const bNumber = NUMERIC.test(b);
  if (aNumber && bNumber) {
    return Math.sign(Number(a) - Number(b));
  }
  if (aNumber !== bNumber) {
    return aNumber ? -1 : 1;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Below 0 when `a` comes before `b`, 0 when they're the same release, above 0 after. */
export function compareVersions(a: Version, b: Version): number {
  const core = a.major - b.major || a.minor - b.minor || a.patch - b.patch;
  if (core !== 0) {
    return Math.sign(core);
  }
  // A pre-release comes before its release.
  if (a.pre.length === 0 || b.pre.length === 0) {
    return Math.sign(b.pre.length - a.pre.length);
  }
  for (let i = 0; i < Math.min(a.pre.length, b.pre.length); i += 1) {
    const order = comparePart(a.pre[i] ?? '', b.pre[i] ?? '');
    if (order !== 0) {
      return order;
    }
  }
  return Math.sign(a.pre.length - b.pre.length);
}

/** Where this server stands against the latest release. */
export type Standing = 'UP_TO_DATE' | 'AVAILABLE' | 'AHEAD';

/**
 * This server's release against the latest: the same (UP_TO_DATE), older
 * (AVAILABLE: 0.1.0, or main's 0.2.0-dev once 0.2.0 is out), or newer
 * (AHEAD: main's 0.2.1-dev after 0.2.0). Null when either can't be read as
 * a version ("unknown").
 */
export function standingOf(current: string, latest: string): Standing | null {
  const ours = parseVersion(current);
  const theirs = parseVersion(latest);
  if (ours === null || theirs === null) {
    return null;
  }
  const order = compareVersions(ours, theirs);
  return order === 0 ? 'UP_TO_DATE' : order < 0 ? 'AVAILABLE' : 'AHEAD';
}

/**
 * How many of `versions` (published releases) are newer than `current`:
 * releases behind, never merges. Null when `current` can't be read.
 */
export function releasesBehind(current: string, versions: string[]): number | null {
  const ours = parseVersion(current);
  if (ours === null) {
    return null;
  }
  return versions.filter((version) => {
    const theirs = parseVersion(version);
    return theirs !== null && compareVersions(theirs, ours) > 0;
  }).length;
}
