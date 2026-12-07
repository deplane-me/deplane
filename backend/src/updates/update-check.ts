import { z } from 'zod';

import { failureOf, type Fetcher, HEADERS, REPO_API, refusalOf, TIMEOUT_MS } from './github.js';
import { isBuildOf, Refusal, releaseToCheck, tagCommitOf } from './release-commit.js';
import { compareVersions, parseVersion, releasesBehind, standingOf } from './versions.js';

// Whether a newer release of the server is out (docs/server.md, "Upgrading"):
// GitHub's list of this repo's releases, read now and then by the server
// itself (updates.service.ts says when), never by a browser or the phone.
// The server only says so: it never updates itself.
//
// Not /releases/latest: the Mac app's releases (mac-0.1.0-202612062221) are
// the repo's latest, so its DMG link keeps working (docs/releasing.md). The
// server's are the tags vX.Y.Z, so it's the newest of those.

/** The server's releases on GitHub, newest first, with the Mac app's among them. */
export const RELEASES_URL = `${REPO_API}/releases?per_page=100`;

/** A server release's tag: vX.Y.Z, never with a suffix (docs/releasing.md, "Don't break"). */
const SERVER_TAG = /^v\d+\.\d+\.\d+$/u;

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

/** What a check found out, kept until the next one works. */
export interface CheckState {
  /** The newest release, from the last check that worked (null before one has, or with none out). */
  latest: LatestRelease | null;
  /** Every published server release's version (X.Y.Z), from the same check. */
  versions: string[];
  /**
   * The commit the release this build may be (releaseToCheck) is tagged on,
   * a full sha, once looked up; null when there's none to check, or until
   * the lookup has worked.
   */
  tagCommit: { version: string; commit: string } | null;
  /** When a check last worked. */
  checkedAt: Date | null;
  /** When a check was last tried, worked or not. */
  triedAt: Date | null;
  /** Why the last check didn't work, in words; null when it did. */
  error: string | null;
}

/** This server's own build, as the check needs it: its release and IMAGE. */
export interface OwnBuild {
  /** api-version.ts's releaseOf: "0.1.1" or "0.1.1-dev". */
  release: string;
  /** IMAGE: "0.1.1" for a release, `<run>-<sha>` for a build of main, else "unknown". */
  build: string;
}

/** A build nothing is known of: the versions alone tell its standing. */
const UNKNOWN_BUILD: OwnBuild = { release: 'unknown', build: 'unknown' };

/**
 * Asks GitHub for the server's releases and keeps what it said. A check that
 * fails keeps the last answer that worked, so a server offline for a while
 * (or a shared address over GitHub's 60 requests an hour) still says what it
 * last knew. Asks with the last answer's ETag, so an unchanged list is a
 * 304 and nothing to download. (Without a sign-in a 304 still counts
 * against the 60 an hour: tried on 2026-12-07, each one took one off
 * x-ratelimit-remaining. updates.service.ts's hourly check stays far under.)
 *
 * For a build of main that may be a release's own commit (releaseToCheck:
 * X.Y.Z-dev once X.Y.Z is out), it also asks which commit that release's
 * tag points at (release-commit.ts), once: a pushed tag is never moved
 * (docs/releasing.md), so the answer is kept for as long as the server runs.
 *
 * Nothing but the requests go: no id, address, version or anything else
 * about the server or its users (github.ts's headers).
 */
export class UpdateCheck {
  private etag: string | null = null;
  private current: CheckState = {
    latest: null,
    versions: [],
    tagCommit: null,
    checkedAt: null,
    triedAt: null,
    error: null,
  };

  constructor(
    private readonly fetcher: Fetcher,
    private readonly now: () => Date = () => new Date(),
    private readonly own: OwnBuild = UNKNOWN_BUILD,
  ) {}

  get state(): CheckState {
    return this.current;
  }

  /**
   * One check (with another fetch than the one given at first, for a test).
   * Never throws: a failure is kept as `error`, with the last answer that worked.
   */
  async check(fetcher = this.fetcher): Promise<CheckState> {
    if (await this.releases(fetcher, this.now())) {
      await this.tagCommit(fetcher);
    }
    return this.current;
  }

  /** Asks for the releases; whether that worked. */
  private async releases(fetcher: Fetcher, at: Date): Promise<boolean> {
    try {
      const response = await fetcher(RELEASES_URL, {
        headers: { ...HEADERS, ...(this.etag === null ? {} : { 'If-None-Match': this.etag }) },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 304) {
        this.current = { ...this.current, checkedAt: at, triedAt: at, error: null };
        return true;
      }
      if (!response.ok) {
        this.current = { ...this.current, triedAt: at, error: refusalOf(response) };
        return false;
      }
      const parsed = Releases.safeParse(await response.json());
      if (!parsed.success) {
        this.current = {
          ...this.current,
          triedAt: at,
          error: 'GitHub’s answer wasn’t a list of releases.',
        };
        return false;
      }
      this.etag = response.headers.get('etag');
      this.current = {
        ...releasesOf(parsed.data),
        tagCommit: this.current.tagCommit,
        checkedAt: at,
        triedAt: at,
        error: null,
      };
      return true;
    } catch (error) {
      this.current = { ...this.current, triedAt: at, error: failureOf(error) };
      return false;
    }
  }

  /** The commit of the release this build may be, when there's one: kept from before, or asked for now. */
  private async tagCommit(fetcher: Fetcher): Promise<void> {
    const version = releaseToCheck(this.own.release, this.own.build, this.current.versions);
    if (version === null) {
      this.current = { ...this.current, tagCommit: null };
      return;
    }
    if (this.current.tagCommit?.version === version) {
      return;
    }
    try {
      const commit = await tagCommitOf(fetcher, `v${version}`);
      this.current = { ...this.current, tagCommit: { version, commit } };
    } catch (error) {
      const why = error instanceof Refusal ? error.message : failureOf(error);
      this.current = {
        ...this.current,
        tagCommit: null,
        error: `Couldn’t find the commit v${version} was released from: ${why}`,
      };
    }
  }
}

/**
 * Whether this server is up to date, as the API says it (ServerUpdates):
 * OFF (UPDATE_CHECK=off), CHECKING (no check has finished yet),
 * UP_TO_DATE (the latest release, or a build of main from its tag's very
 * commit), AVAILABLE (a newer release is out), AHEAD (newer than the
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

/**
 * This server's release against what the checks found (null: the check is
 * off). A build of main made from the very commit a release's tag points
 * at is that release (UP_TO_DATE while it's the latest), though it reports
 * X.Y.Z-dev: it was built before the tag existed. `build` is IMAGE.
 */
export function updatesOf(current: string, state: CheckState | null, build = 'unknown'): Updates {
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
  // A build of main that may be a release (X.Y.Z-dev, X.Y.Z out) is that
  // release when made from its tag's commit, and X.Y.Z-dev (before it) otherwise.
  const toCheck = releaseToCheck(current, build, versions);
  let ours = current;
  if (toCheck !== null) {
    if (state.tagCommit?.version !== toCheck) {
      return {
        ...answer,
        status: 'UNKNOWN',
        problem: error ?? `Couldn’t tell whether this build (${build}) is ${toCheck}’s commit.`,
      };
    }
    if (isBuildOf(build, state.tagCommit.commit)) {
      ours = toCheck;
    }
  }
  const standing = standingOf(ours, latest.version);
  if (standing === null) {
    return {
      ...answer,
      status: 'UNKNOWN',
      problem:
        error ?? `This server’s release (${current}) can’t be compared with ${latest.version}.`,
    };
  }
  return { ...answer, status: standing, releasesBehind: releasesBehind(ours, versions) ?? 0 };
}
