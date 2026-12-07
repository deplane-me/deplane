import type { Tone } from '@/components/board/tone.ts';

// Settings › Server's Version and Updates rows: which build this is, linked
// to where it came from on GitHub, and whether a newer release is out
// (serverInfo.updates: the server asks GitHub, never the browser).
// docs/releasing.md has what `release` and `build` are.

const REPO_URL = 'https://github.com/deplane-me/deplane';

/** docs/server.md, "Upgrading": each platform's steps. */
export const UPGRADING_URL = `${REPO_URL}/blob/main/docs/server.md#upgrading`;

/** A part of the Version row: its words, and where they link (null: nowhere). */
export interface VersionPart {
  text: string;
  href: string | null;
}

const RELEASE = /^\d+\.\d+\.\d+$/u;
/** A build of main: `<run>-<sha>`, as build.yml tags its image. */
const MAIN_BUILD = /^\d+-([0-9a-f]{7,40})$/u;

/** A release's page: …/releases/tag/vX.Y.Z. */
export const releaseUrl = (version: string): string => `${REPO_URL}/releases/tag/v${version}`;

/**
 * The Version row: a release's X.Y.Z, linked to its release (build and
 * release are the same then); a build of main's X.Y.Z-dev and its
 * `<run>-<sha>`, linked to the commit; anything else (a build by hand,
 * `unknown`) as it is, linked nowhere.
 */
export function versionParts(release: string, build: string): VersionPart[] {
  if (build === release && RELEASE.test(release)) {
    return [{ text: release, href: releaseUrl(release) }];
  }
  const sha = MAIN_BUILD.exec(build)?.[1];
  if (sha !== undefined) {
    return [
      { text: release, href: null },
      { text: build, href: `${REPO_URL}/commit/${sha}` },
    ];
  }
  return build === release
    ? [{ text: release, href: null }]
    : [
        { text: release, href: null },
        { text: `build ${build}`, href: null },
      ];
}

/** What the Updates row says, and in what tone. */
export interface UpdatesText {
  text: string;
  tone: Tone;
}

/**
 * The Updates row's words: "Up to date", "2 releases behind — 0.3.0
 * available" (counted in releases, never merges), "Ahead of latest release"
 * (a build of main), "Couldn’t check" (GitHub offline or rate-limited,
 * before any answer), "Checking…", "Off". An unknown status (a newer
 * server's) reads as "Couldn’t check".
 */
export function updatesText(
  status: string,
  latest: string | null,
  behind: number | null = null,
): UpdatesText {
  switch (status) {
    case 'OFF':
      return { text: 'Off', tone: 'neutral' };
    case 'CHECKING':
      return { text: 'Checking…', tone: 'neutral' };
    case 'UP_TO_DATE':
      return { text: 'Up to date', tone: 'ok' };
    case 'AVAILABLE': {
      const available = `${latest ?? 'A newer release'} available`;
      const count =
        behind === null || behind < 1
          ? ''
          : `${String(behind)} ${behind === 1 ? 'release' : 'releases'} behind — `;
      return { text: `${count}${available}`, tone: 'late' };
    }
    case 'AHEAD':
      return { text: 'Ahead of latest release', tone: 'air' };
    default:
      return { text: 'Couldn’t check', tone: 'neutral' };
  }
}

/** A step of an upgrade: words, or a command to copy. */
export type UpgradeStep = { words: string } | { command: string };

/** How to take a release, on the server's platform (docs/server.md, "Upgrading"). */
export function upgradeSteps(platform: string, version: string): UpgradeStep[] {
  switch (platform) {
    case 'docker':
      return [
        { words: 'From the folder with compose.yaml:' },
        { command: 'docker compose pull && docker compose up -d' },
      ];
    case 'kubernetes':
      return [
        { words: 'On latest, restart it to pull the new image:' },
        { command: 'kubectl -n deplane rollout restart deploy/deplane' },
        { words: `On a pinned tag, change it to ${version} and apply.` },
      ];
    case 'macos':
      return [
        {
          words:
            'Deplane Server updates itself: Check for Updates… in its menu, or let it install the update.',
        },
      ];
    default:
      return [{ words: 'Update what it runs from, then restart it.' }];
  }
}
