// What a release is, for scripts/release.ts (docs/releasing.md). The
// version is every package.json's `version` (the root's, each workspace's)
// and the Mac app's MARKETING_VERSION, always the same; a release is a tag
// vX.Y.Z on main, on the commit that set that version. Plain functions, with
// node's own modules only: build.yml runs them with nothing installed.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The Mac app's version, beside the package.json files. */
const MAC = 'platforms/macos/project.yml';
const MARKETING = /^(\s*MARKETING_VERSION: )'([^']*)'$/mu;
const PACKAGE_VERSION = /^(\s*"version": )"([^"]*)"/mu;

/** X.Y.Z, nothing else: no v, no pre-release, no build. */
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;

export type Semver = [number, number, number];

/** X.Y.Z's numbers, or undefined for anything else. */
export function parseVersion(version: string): Semver | undefined {
  const match = SEMVER.exec(version);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
}

/** Negative when a is older than b, positive when newer, 0 when the same. */
export function compareVersions(a: Semver, b: Semver): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function readJson(root: string, file: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(join(root, file), 'utf8'));
  if (!isRecord(parsed)) {
    throw new Error(`${file} isn't a JSON object`);
  }
  return parsed;
}

/** The package.json files that carry the version: the root's and each workspace's. */
export function packageFiles(root = ROOT): string[] {
  const { workspaces } = readJson(root, 'package.json');
  const paths = Array.isArray(workspaces)
    ? workspaces.filter((path): path is string => typeof path === 'string')
    : [];
  return ['package.json', ...paths.map((path) => `${path}/package.json`)];
}

/** Each file's version, by file: the package.json files and the Mac app's. */
export function versionsIn(root = ROOT): Record<string, string> {
  const versions: Record<string, string> = {};
  for (const file of packageFiles(root)) {
    versions[file] = PACKAGE_VERSION.exec(readFileSync(join(root, file), 'utf8'))?.[2] ?? '';
  }
  versions[MAC] = MARKETING.exec(readFileSync(join(root, MAC), 'utf8'))?.[2] ?? '';
  return versions;
}

/** The one version every file has; throws, naming the odd ones out, if they differ. */
export function agreedVersion(versions: Record<string, string>): string {
  const version = versions['package.json'] ?? '';
  const odd = Object.entries(versions).filter(([, each]) => each !== version);
  if (odd.length > 0) {
    const names = odd.map(([file, each]) => `${file}'s is ${each || 'missing'}`).join(', ');
    throw new Error(
      `package.json's version is ${version}, but ${names}: \`npm run release -- X.Y.Z\` sets them all`,
    );
  }
  if (!parseVersion(version)) {
    throw new Error(`package.json's version, ${version}, isn't X.Y.Z`);
  }
  return version;
}

function replaceIn(root: string, file: string, pattern: RegExp, value: string): void {
  const path = join(root, file);
  const text = readFileSync(path, 'utf8');
  if (!pattern.test(text)) {
    throw new Error(`${file} has no version to set`);
  }
  writeFileSync(path, text.replace(pattern, value));
}

/** Sets `version` in every file versionsIn reads, and package-lock.json's copies. */
export function setVersion(version: string, root = ROOT): void {
  const files = packageFiles(root);
  for (const file of files) {
    replaceIn(root, file, PACKAGE_VERSION, `$1"${version}"`);
  }
  replaceIn(root, MAC, MARKETING, `$1'${version}'`);
  const lock = readJson(root, 'package-lock.json');
  lock.version = version;
  const { packages } = lock;
  for (const file of files) {
    const entry = isRecord(packages)
      ? packages[file === 'package.json' ? '' : file.replace(/\/package\.json$/u, '')]
      : undefined;
    if (isRecord(entry)) {
      entry.version = version;
    }
  }
  writeFileSync(join(root, 'package-lock.json'), `${JSON.stringify(lock, null, 2)}\n`);
}

/** What a build.yml run publishes. */
export interface Plan {
  /** A release (a vX.Y.Z tag) or a build of main. */
  kind: 'release' | 'main';
  /** The version in package.json. */
  version: string;
  /**
   * What the server reports as `release` (RELEASE): X.Y.Z from a release;
   * from main, the next version with -dev: X.Y.Z-dev while vX.Y.Z isn't
   * tagged yet, X.Y.(Z+1)-dev once it is.
   */
  release: string;
  /** What it reports as `build` (IMAGE): the exact tag, X.Y.Z or <run>-<sha>. */
  build: string;
  /**
   * The image tags, exact one first: X.Y.Z, X.Y, X and latest from a
   * release; <run>-<sha> and edge from main.
   */
  tags: string[];
  /** The newest release before this one (vX.Y.Z), or '' for the first. */
  previous: string;
}

export interface PlanInput {
  /** GITHUB_REF: refs/heads/main or refs/tags/vX.Y.Z. */
  ref: string;
  sha: string;
  /** The run number plus IMAGE_RUN_OFFSET. */
  run: number;
  /** versionsIn's. */
  versions: Record<string, string>;
  /** Every tag in the repo. */
  tags: string[];
  /** Whether the commit is on main. */
  onMain: boolean;
}

/** The newest vX.Y.Z tag older than `version`, or ''. */
export function previousRelease(tags: string[], version: Semver): string {
  let best: [string, Semver] | undefined;
  for (const tag of tags) {
    const each = tag.startsWith('v') ? parseVersion(tag.slice(1)) : undefined;
    if (
      each &&
      compareVersions(each, version) < 0 &&
      (!best || compareVersions(each, best[1]) > 0)
    ) {
      best = [tag, each];
    }
  }
  return best?.[0] ?? '';
}

/** What a run of build.yml publishes; throws, saying why, for one that mustn't publish. */
export function plan(input: PlanInput): Plan {
  const version = agreedVersion(input.versions);
  const [x, y, z] = parseVersion(version) ?? [0, 0, 0];
  if (input.ref.startsWith('refs/tags/')) {
    const tagged = input.ref.slice('refs/tags/'.length);
    if (!tagged.startsWith('v') || !parseVersion(tagged.slice(1))) {
      throw new Error(`${tagged} isn't a release tag: those are vX.Y.Z (docs/releasing.md)`);
    }
    if (tagged !== `v${version}`) {
      throw new Error(
        `The tag is ${tagged}, but package.json's version is ${version}: a release tags the commit that set its version (\`npm run release -- tag ${tagged.slice(1)}\`)`,
      );
    }
    if (!input.onMain) {
      throw new Error(
        `${tagged} is on ${input.sha}, which isn't on main: a release is a commit on main`,
      );
    }
    return {
      kind: 'release',
      version,
      release: version,
      build: version,
      tags: [version, `${String(x)}.${String(y)}`, String(x), 'latest'],
      previous: previousRelease(input.tags, [x, y, z]),
    };
  }
  if (input.ref === 'refs/heads/main') {
    const build = `${String(input.run)}-${input.sha.slice(0, 7)}`;
    const next = input.tags.includes(`v${version}`)
      ? `${String(x)}.${String(y)}.${String(z + 1)}`
      : version;
    return {
      kind: 'main',
      version,
      release: `${next}-dev`,
      build,
      tags: [build, 'edge'],
      previous: '',
    };
  }
  throw new Error(`build.yml publishes main and vX.Y.Z tags only, not ${input.ref}`);
}

export interface NotesInput {
  version: string;
  /** owner/repo. */
  repo: string;
  previous: string;
  images: { name: string; image: string; digest: string }[];
}

/** The GitHub Release's own notes; GitHub's list of merged pull requests goes after them. */
export function releaseNotes(input: NotesInput): string {
  const [x, y] = parseVersion(input.version) ?? [0, 0];
  const minor = `${String(x)}.${String(y)}`;
  const docs = `https://github.com/${input.repo}/blob/v${input.version}/docs`;
  const lines = [
    `Deplane Server ${input.version}.`,
    '',
    ...(x === 0
      ? [
          'Before 1.0, a minor version (0.x) may change how a server is set up or what it answers: read its notes before you upgrade to it. A patch (0.x.y) only fixes things.',
          '',
        ]
      : []),
    '## Images',
    '',
    `Signed (keyless, by this repo's \`build.yml\`), for linux/amd64 and linux/arm64. Tagged \`${input.version}\`, \`${minor}\`, \`${String(x)}\` and \`latest\`:`,
    '',
    ...input.images.map(
      (each) =>
        `- ${each.name}: \`${each.image}:${input.version}\`, \`${each.image}@${each.digest}\``,
    ),
    '',
    '## Upgrading',
    '',
    `Docker, Kubernetes and the Mac app: [docs/server.md, "Upgrading"](${docs}/server.md#upgrading). Which tag to run: [docs/releasing.md](${docs}/releasing.md#which-tag-to-run).`,
    '',
    input.previous === ''
      ? 'The first release.'
      : `What changed since ${input.previous}, below: https://github.com/${input.repo}/compare/${input.previous}...v${input.version}`,
    '',
  ];
  return lines.join('\n');
}
