// .github/scripts/publish-image.sh, build.yml's Tag step, run against a
// made-up registry: stand-ins for docker (buildx imagetools) and cosign that
// keep tags and images in files. Which tags it moves is what self-hosters
// (latest, X.Y) and image automation (<run>-<sha>) get.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../.github/scripts/publish-image.sh', import.meta.url));
const IMAGE = 'ghcr.io/deplane-me/deplane';

// docker buildx imagetools inspect|create, from $REGISTRY: tags/<tag> holds
// a digest, images/<digest> its config's environment, one VAR=value a line.
const DOCKER = `#!/usr/bin/env bash
set -euo pipefail
shift 2
command=$1
shift
if [ "$command" = create ]; then
  echo "\${3#*@}" > "$REGISTRY/tags/\${2##*:}"
  echo "\${2##*:}" >> "$REGISTRY/created"
  exit 0
fi
ref=$1
if [[ $ref == *@* ]]; then
  digest=\${ref#*@}
else
  [ -f "$REGISTRY/tags/\${ref##*:}" ] || exit 1
  digest=$(cat "$REGISTRY/tags/\${ref##*:}")
fi
if [ "$2" = --raw ]; then
  echo '{"manifests":[{"digest":"sha256:amd","platform":{"os":"linux","architecture":"amd64"}},{"digest":"sha256:arm","platform":{"os":"linux","architecture":"arm64"}}]}'
elif [[ $3 == *Manifest* ]]; then
  echo "{\\"digest\\":\\"$digest\\"}"
else
  jq -Rn --arg digest "$digest" '{"linux/amd64":{config:{Env:[inputs]}}}' < "$REGISTRY/images/$digest"
fi
`;

const COSIGN = `#!/usr/bin/env bash
echo "$*" >> "$REGISTRY/verified"
`;

interface Registry {
  /** Each tag already there: its IMAGE and RELEASE. */
  tags?: Record<string, { image: string; release?: string }>;
}

function publish(ref: string, tags: string[], registry: Registry = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'publish-'));
  try {
    for (const sub of ['bin', 'tags', 'images']) {
      mkdirSync(join(dir, sub));
    }
    writeFileSync(join(dir, 'bin/docker'), DOCKER, { mode: 0o755 });
    writeFileSync(join(dir, 'bin/cosign'), COSIGN, { mode: 0o755 });
    writeFileSync(join(dir, 'created'), '');
    writeFileSync(join(dir, 'verified'), '');
    // The new image, sha256:new, built as its exact tag; and those tagged before.
    const built = tags[0] ?? '';
    writeFileSync(
      join(dir, 'images/sha256:new'),
      `IMAGE=${built}\n${/^\d+\.\d+\.\d+$/u.test(built) ? `RELEASE=${built}\n` : 'RELEASE=0.2.0-dev\n'}`,
    );
    for (const [tag, image] of Object.entries(registry.tags ?? {})) {
      const digest = `sha256:${tag}`;
      writeFileSync(join(dir, 'tags', tag), digest);
      writeFileSync(
        join(dir, 'images', digest),
        `IMAGE=${image.image}\n${image.release === undefined ? '' : `RELEASE=${image.release}\n`}`,
      );
    }
    let failed = '';
    try {
      execFileSync('bash', [SCRIPT, IMAGE, 'sha256:new', ...tags], {
        encoding: 'utf8',
        stdio: 'pipe',
        env: {
          ...process.env,
          PATH: `${join(dir, 'bin')}:${process.env.PATH ?? ''}`,
          REGISTRY: dir,
          GITHUB_REF: ref,
          GITHUB_SERVER_URL: 'https://github.com',
          GITHUB_REPOSITORY: 'deplane-me/deplane',
          GITHUB_STEP_SUMMARY: join(dir, 'summary'),
        },
      });
    } catch (error) {
      // execFileSync's error carries the script's output.
      failed = error instanceof Error && 'stdout' in error ? String(error.stdout) : String(error);
    }
    return {
      failed,
      created: readFileSync(join(dir, 'created'), 'utf8').split('\n').filter(Boolean),
      verified: readFileSync(join(dir, 'verified'), 'utf8'),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const MAIN = 'refs/heads/main';

describe('publish-image.sh', () => {
  it('from main: tags <run>-<sha> and edge, and leaves latest to releases', () => {
    const got = publish(MAIN, ['95-81a4937', 'edge'], {
      tags: { edge: { image: '94-1234567' }, latest: { image: '0.1.0', release: '0.1.0' } },
    });
    expect(got.failed).toBe('');
    expect(got.created).toEqual(['95-81a4937', 'edge']);
    expect(got.verified).toContain(
      '--certificate-identity https://github.com/deplane-me/deplane/.github/workflows/build.yml@refs/heads/main',
    );
  });

  it('leaves edge to a newer run that finished first', () => {
    const got = publish(MAIN, ['93-81a4937', 'edge'], {
      tags: { edge: { image: '94-1234567' } },
    });
    expect(got.created).toEqual(['93-81a4937']);
  });

  it('from a release: X.Y.Z, X.Y, X and latest, replacing a latest that followed main', () => {
    const got = publish('refs/tags/v0.2.0', ['0.2.0', '0.2', '0', 'latest'], {
      tags: { latest: { image: '94-1234567' } },
    });
    expect(got.failed).toBe('');
    expect(got.created).toEqual(['0.2.0', '0.2', '0', 'latest']);
    expect(got.verified).toContain('build.yml@refs/tags/v0.2.0');
  });

  it('gives an older line’s patch its X.Y only, not X or latest', () => {
    const got = publish('refs/tags/v0.1.5', ['0.1.5', '0.1', '0', 'latest'], {
      tags: {
        '0.1': { image: '0.1.4', release: '0.1.4' },
        '0': { image: '0.2.0', release: '0.2.0' },
        latest: { image: '0.2.0', release: '0.2.0' },
      },
    });
    expect(got.created).toEqual(['0.1.5', '0.1']);
  });

  it('compares versions as numbers', () => {
    const got = publish('refs/tags/v0.10.0', ['0.10.0', '0.10', '0', 'latest'], {
      tags: { latest: { image: '0.9.0', release: '0.9.0' } },
    });
    expect(got.created).toContain('latest');
  });

  it('publishes nothing from another branch', () => {
    const got = publish('refs/heads/feature', ['96-81a4937', 'edge']);
    expect(got.failed).toContain('publishes main and vX.Y.Z tags only');
    expect(got.created).toEqual([]);
  });
});
