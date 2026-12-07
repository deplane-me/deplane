import { z } from 'zod';

import { compareVersions, parseVersion, standingOf } from './versions.js';

// Whether a newer release of the server is out (docs/server.md, "Upgrading"):
// GitHub's list of this repo's releases, read now and then by the server
// itself (updates.service.ts says when), never by a browser or the phone.
// The server only says so: it never updates itself.
//
// Not /releases/latest: the Mac app's releases (mac-0.1.0-202612062221) are
// the repo's latest, so its DMG link keeps working (docs/releasing.md). The
// server's are the tags vX.Y.Z, so it's the newest of those.

/** The server's releases on GitHub, newest first, with the Mac app's among them. */
export const RELEASES_URL = 'https://api.github.com/repos/deplane-me/deplane/releases?per_page=100';

/** A server release's tag: vX.Y.Z, never with a suffix (docs/releasing.md, "Don't break"). */
const SERVER_TAG = /^v\d+\.\d+\.\d+$/u;

const TIMEOUT_MS = 10_000;

const Releases = z.array(
  z.object({
    tag_name: z.string(),
    html_url: z.string(),
    draft: z.boolean().optional(),
    prerelease: z.boolean().optional(),
    published_at: z.string().nullish(),
  }),
);

/** The newest server release on GitHub. */
interface LatestRelease {
  /** X.Y.Z, without the tag's v. */
  version: string;
  /** Its page on GitHub, with what changed. */
  url: string;
  publishedAt: Date | null;
}

/** The published server releases (vX.Y.Z) in GitHub's answer: the newest, and every version. */
function releasesOf(releases: z.infer<typeof Releases>): {
  latest: LatestRelease | null;
  versions: string[];
} {
  let latest: LatestRelease | null = null;
  const versions: string[] = [];
  for (const release of releases) {
    if (release.draft === true || release.prerelease === true) {
      continue;
    }
    if (!SERVER_TAG.test(release.tag_name)) {
      continue;
    }
    const version = release.tag_name.slice(1);
    const parsed = parseVersion(version);
    if (parsed === null) {
      continue;
    }
    versions.push(version);
    const best = latest === null ? null : parseVersion(latest.version);
    if (best === null || compareVersions(parsed, best) > 0) {
      const at = release.published_at ?? null;
      latest = { version, url: release.html_url, publishedAt: at === null ? null : new Date(at) };
    }
  }
  return { latest, versions };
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

/** `fetch`, or a test's stand-in. */
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** What a check found out, kept until the next one works. */
export interface CheckState {
  /** The newest release, from the last check that worked (null before one has, or with none out). */
  latest: LatestRelease | null;
  /** Every published server release's version (X.Y.Z), from the same check. */
  versions: string[];
  /** When a check last worked. */
  checkedAt: Date | null;
  /** When a check was last tried, worked or not. */
  triedAt: Date | null;
  /** Why the last check didn't work, in words; null when it did. */
  error: string | null;
}

/** Why a request failed, in words: its cause's (ENOTFOUND …) when it has one. */
function failureOf(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'TimeoutError') {
      return 'GitHub didn’t answer in time.';
    }
    return `GitHub couldn’t be reached: ${error.cause instanceof Error ? error.cause.message : error.message}.`;
  }
  return `GitHub couldn’t be reached: ${String(error)}.`;
}

/** What a refusal from GitHub means, in words. */
function refusalOf(response: Response): string {
  const limited =
    response.status === 429 ||
    (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0');
  return limited
    ? 'GitHub’s rate limit for this address is used up (60 requests an hour without a sign-in); it will be tried again later.'
    : `GitHub answered ${response.status}.`;
}

/**
 * Asks GitHub for the server's releases and keeps what it said. A check that
 * fails keeps the last answer that worked, so a server offline for a while
 * (or a shared address over GitHub's 60 requests an hour) still says what it
 * last knew. Asks with the last answer's ETag, so an unchanged list is a
 * 304, which GitHub doesn't count against the limit.
 *
 * Nothing but the request goes: no id, address, version or anything else
 * about the server or its users (GitHub sees the request, as any website
 * does). The User-Agent is a fixed "deplane-server", which GitHub requires.
 */
export class UpdateCheck {
  private etag: string | null = null;
  private current: CheckState = {
    latest: null,
    versions: [],
    checkedAt: null,
    triedAt: null,
    error: null,
  };

  constructor(
    private readonly fetcher: Fetcher,
    private readonly now: () => Date = () => new Date(),
  ) {}

  get state(): CheckState {
    return this.current;
  }

  /**
   * One check (with another fetch than the one given at first, for a test).
   * Never throws: a failure is kept as `error`, with the last answer that worked.
   */
  async check(fetcher = this.fetcher): Promise<CheckState> {
    const at = this.now();
    try {
      const response = await fetcher(RELEASES_URL, {
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'deplane-server',
          ...(this.etag === null ? {} : { 'If-None-Match': this.etag }),
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 304) {
        this.current = { ...this.current, checkedAt: at, triedAt: at, error: null };
        return this.current;
      }
      if (!response.ok) {
        this.current = { ...this.current, triedAt: at, error: refusalOf(response) };
        return this.current;
      }
      const parsed = Releases.safeParse(await response.json());
      if (!parsed.success) {
        this.current = {
          ...this.current,
          triedAt: at,
          error: 'GitHub’s answer wasn’t a list of releases.',
        };
        return this.current;
      }
      this.etag = response.headers.get('etag');
      this.current = { ...releasesOf(parsed.data), checkedAt: at, triedAt: at, error: null };
    } catch (error) {
      this.current = { ...this.current, triedAt: at, error: failureOf(error) };
    }
    return this.current;
  }
}

/**
 * Whether this server is up to date, as the API says it (ServerUpdates):
 * OFF (UPDATE_CHECK=off), CHECKING (no check has finished yet),
 * UP_TO_DATE, AVAILABLE (a newer release is out), AHEAD (newer than the
 * latest release: a build of main) or UNKNOWN (no check has worked yet, no
 * release is out, or this server's release can't be read).
 */
type UpdateStatus = 'OFF' | 'CHECKING' | 'UP_TO_DATE' | 'AVAILABLE' | 'AHEAD' | 'UNKNOWN';

/** What the API answers about updates. */
export interface Updates {
  status: UpdateStatus;
  /** This server's release (api-version.ts's releaseOf). */
  current: string;
  latest: LatestRelease | null;
  /**
   * How many releases (vX.Y.Z, never merges to main) are newer than this
   * server's: 0 up to date or ahead, 2 when two have come out since. Null
   * when not known (OFF, CHECKING, UNKNOWN).
   */
  releasesBehind: number | null;
  checkedAt: Date | null;
  /** Why the status is UNKNOWN, or why the last check failed while an older answer stands. */
  problem: string | null;
}

/** This server's release against what the checks found (null: the check is off). */
export function updatesOf(current: string, state: CheckState | null): Updates {
  if (state === null) {
    return {
      status: 'OFF',
      current,
      latest: null,
      releasesBehind: null,
      checkedAt: null,
      problem: null,
    };
  }
  const { latest, versions, checkedAt, triedAt, error } = state;
  const answer = { current, latest, releasesBehind: null, checkedAt, problem: error };
  if (checkedAt === null) {
    return { ...answer, status: triedAt === null ? 'CHECKING' : 'UNKNOWN' };
  }
  if (latest === null) {
    return { ...answer, status: 'UNKNOWN', problem: error ?? 'No release is out yet.' };
  }
  const standing = standingOf(current, latest.version);
  if (standing === null) {
    return {
      ...answer,
      status: 'UNKNOWN',
      problem:
        error ?? `This server’s release (${current}) can’t be compared with ${latest.version}.`,
    };
  }
  return { ...answer, status: standing, releasesBehind: releasesBehind(current, versions) ?? 0 };
}
