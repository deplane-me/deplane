// build.yml's contract: what a deploying cluster's image automation and
// signature checks rely on in the images it publishes. deploy.spec.ts has
// platforms/kubernetes/'s, ci.spec.ts ci.yml's.
import { z } from 'zod';

import { parse, read, runs, Step } from './manifests.js';

const Job = z.object({
  if: z.string().default(''),
  needs: z.union([z.string(), z.array(z.string())]).default([]),
  'runs-on': z.string(),
  permissions: z.record(z.string(), z.string()).default({}),
  steps: z.array(
    Step.extend({
      name: z.string().default(''),
      with: z.record(z.string(), z.unknown()).default({}),
      env: z.record(z.string(), z.unknown()).default({}),
    }),
  ),
});

const Build = z.object({
  name: z.string(),
  on: z.object({
    push: z.object({
      branches: z.array(z.string()),
      tags: z.array(z.string()),
      'paths-ignore': z.array(z.string()),
    }),
  }),
  jobs: z.object({
    plan: Job,
    test: z.object({ needs: z.string(), uses: z.string() }),
    build: Job,
    relay: Job,
    release: Job,
  }),
});

const build = parse('.github/workflows/build.yml', Build);
const steps = build.jobs.build.steps;
const relay = build.jobs.relay.steps;
const tagStep = (job: typeof steps) => job.find((step) => step.name === 'Tag');

describe('build.yml', () => {
  it('builds nothing for a change to only the Kubernetes manifests or the Mac app', () => {
    expect(build.on.push['paths-ignore']).toEqual(
      expect.arrayContaining(['platforms/kubernetes/**', 'platforms/macos/**']),
    );
  });

  it('builds the image from platforms/docker/Dockerfile, with the repo root as its context', () => {
    const push = steps.find((step) => step.id === 'build');
    expect(push?.with.context).toBe('.');
    expect(push?.with.file).toBe('platforms/docker/Dockerfile');
  });

  // scripts/release.ts's plan chooses the tags (release.spec.ts has which).
  it('tags main’s builds <run>-<sha>, which the ImagePolicy orders by run number', () => {
    const plan = build.jobs.plan.steps.find((step) => step.id === 'plan');
    expect(plan?.run).toBe('node scripts/release.ts plan');
    expect(plan?.env.RUN_OFFSET).toBe("${{ vars.IMAGE_RUN_OFFSET || '0' }}");
    expect(read('scripts/release.ts')).toContain("Number(required('GITHUB_RUN_NUMBER')) + offset");
    expect(read('scripts/release-plan.ts')).toContain(
      '`${String(input.run)}-${input.sha.slice(0, 7)}`',
    );
    // Renaming the workflow restarts run_number at 1.
    expect(build.name).toBe('build');
  });

  it('builds main and vX.Y.Z tags, checking a tag against package.json before the tests', () => {
    expect(build.on.push.branches).toEqual(['main']);
    expect(build.on.push.tags).toEqual(['v*']);
    expect(build.jobs.test.needs).toBe('plan');
    // Every tag, and main, for the plan's checks.
    const checkout = build.jobs.plan.steps.find((step) => step.uses.startsWith('actions/checkout'));
    expect(checkout?.with['fetch-depth']).toBe(0);
  });

  it('bakes in the plan’s build and release, for /api/info', () => {
    for (const job of [steps, relay]) {
      const args = String(job.find((step) => step.id === 'build')?.with['build-args']);
      expect(args).toContain('IMAGE=${{ needs.plan.outputs.build }}');
      expect(args).toContain('RELEASE=${{ needs.plan.outputs.release }}');
    }
    for (const file of ['platforms/docker/Dockerfile', 'relay/Dockerfile']) {
      expect(read(file)).toContain('ENV RELEASE=$RELEASE');
    }
  });

  it('tags each image with the plan’s tags, and nothing else', () => {
    for (const job of [steps, relay]) {
      expect(tagStep(job)?.env.TAGS).toBe('${{ needs.plan.outputs.tags }}');
      expect(tagStep(job)?.run).toContain(
        'bash .github/scripts/publish-image.sh "$IMAGE" "$DIGEST" "${tags[@]}"',
      );
    }
    // latest is one of a release's tags, never main's: publish-image.sh
    // names no tag of its own.
    expect(read('.github/scripts/publish-image.sh')).not.toMatch(/:latest|\$image:edge/u);
  });

  it('publishes nothing that hasn’t passed ci.yml', () => {
    expect(build.jobs.test.uses).toBe('./.github/workflows/ci.yml');
    expect(build.jobs.build.needs).toEqual(['plan', 'test']);
    // `workflow_call:` with no settings is a null, but it has to be there.
    parse('.github/workflows/ci.yml', z.object({ on: z.object({ workflow_call: z.null() }) }));
  });

  it('builds one amd64 and arm64 index, on GitHub’s runners by default', () => {
    const push = steps.find((step) => step.id === 'build');
    expect(push?.with.platforms).toBe('linux/amd64,linux/arm64');
    // An index of the images alone: provenance would add attestations.
    expect(push?.with.provenance).toBe(false);
    expect(build.jobs.build['runs-on']).toMatch(
      /^\$\{\{ vars\.RUNNER_[A-Z0-9_]+ \|\| 'ubuntu-latest' \}\}$/u,
    );
  });

  // arm64 is cross-built on the amd64 runner: nothing runs as arm64, so no
  // QEMU. That holds while each Dockerfile's last stage (the only one built
  // for the target's platform) only copies files in.
  it('needs no emulation: each Dockerfile’s last stage runs nothing', () => {
    for (const job of [steps, relay]) {
      expect(job.map((step) => step.uses).join('\n')).not.toContain('qemu');
    }
    for (const file of ['platforms/docker/Dockerfile', 'relay/Dockerfile']) {
      const stages = read(file).split(/^FROM /mu);
      expect(String(stages.at(-1))).not.toMatch(/^RUN /mu);
      for (const stage of stages.slice(1, -1)) {
        expect(stage).toMatch(/^--platform=\$BUILDPLATFORM /u);
      }
    }
  });

  // The homelab's runners offer a shared BuildKit, an npm cache and a CI
  // cache (ci.yml's check); GitHub's offer none, and every step using them
  // must still work there.
  it('uses the homelab’s BuildKit and CI cache only when the runner has them', () => {
    expect(steps.map((step) => step.uses)).toContain('./.github/actions/buildkit');
    const buildkit = read('.github/actions/buildkit/action.yml');
    expect(buildkit).toContain('if [ -z "${HOMELAB_BUILDKIT:-}" ]; then exit 0; fi');
    expect(buildkit).toContain('docker/setup-buildx-action');
    expect(read('.github/scripts/blob-cache.sh')).toContain(
      'if [ -z "${HOMELAB_CI_CACHE:-}" ]; then',
    );
    expect(read('.github/workflows/ci.yml')).toContain(
      'if [ -z "${HOMELAB_CI_CACHE:-}" ]; then exit 0; fi',
    );
  });

  it('signs the image, keyless, before publishing the tag Flux deploys', () => {
    expect(build.jobs.build.permissions['id-token']).toBe('write');
    const order = steps.map((step) => step.name);
    expect(order.indexOf('Sign')).toBeGreaterThan(-1);
    expect(order.indexOf('Sign')).toBeLessThan(order.indexOf('Tag'));
    // The index, which is what Flux pins, and each platform's image.
    expect(runs(steps)).toContain('cosign sign --yes --recursive "$IMAGE@$DIGEST"');
    expect(runs(steps)).toContain('bash .github/scripts/publish-image.sh');
  });

  // publish-image.sh: both jobs' Tag step (publish-image.spec.ts runs it).
  // A cluster that trusts build.yml@refs/heads/main alone (the author's
  // homelab) runs main's builds; a release is signed from its tag's ref.
  it('checks the platforms and the signature as Kyverno would, from main or a release tag, then tags', () => {
    const publish = read('.github/scripts/publish-image.sh');
    expect(publish).toContain('linux/amd64,linux/arm64');
    expect(publish).toContain('refs/heads/main | refs/tags/v*) ;;');
    expect(publish).toContain(
      'identity="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/.github/workflows/build.yml@$GITHUB_REF"',
    );
    expect(publish.indexOf('cosign verify')).toBeLessThan(publish.indexOf('imagetools create'));
    expect(publish).toContain('imagetools create -t "$image:$1"');
  });
});

// A release's GitHub Release (docs/releasing.md).
describe('build.yml’s release job', () => {
  const release = build.jobs.release;

  it('runs for a release only, once both images are published', () => {
    expect(release.if).toBe("needs.plan.outputs.kind == 'release'");
    expect(release.needs).toEqual(['plan', 'build', 'relay']);
    expect(release.permissions).toEqual({ contents: 'write' });
  });

  it('makes the Release from the pushed tag, with the notes and the pull requests since the last one', () => {
    const script = runs(release.steps);
    expect(script).toContain('node scripts/release.ts notes');
    expect(script).toContain('gh release create "v$VERSION" --verify-tag');
    expect(script).toContain('--generate-notes --notes-start-tag "$PREVIOUS"');
    // The Mac app's Release stays latest, for releases/latest/download/DeplaneServer.dmg.
    expect(script).toContain('--latest=false');
    expect(read('.github/workflows/mac-release.yml')).toContain('--latest');
  });
});

// The push relay's image (relay/README.md): deployments pin it by digest and
// check its signature against this file, so it's published from here, the
// same way.
describe('build.yml’s relay job', () => {
  it('builds relay/Dockerfile from the repo root, for amd64 and arm64, after ci.yml', () => {
    expect(build.jobs.relay.needs).toEqual(['plan', 'test']);
    const push = relay.find((step) => step.id === 'build');
    expect(push?.with.context).toBe('.');
    expect(push?.with.file).toBe('relay/Dockerfile');
    expect(push?.with.platforms).toBe('linux/amd64,linux/arm64');
    expect(push?.with.provenance).toBe(false);
    expect(runs(relay)).toContain('bash .github/scripts/publish-image.sh');
  });

  it('publishes ghcr.io/<owner>/deplane-relay with the plan’s tags, signed before it’s tagged', () => {
    const meta = runs(relay.filter((step) => step.id === 'meta'));
    expect(meta).toContain('image=ghcr.io/${GITHUB_REPOSITORY,,}-relay');
    expect(build.jobs.relay.permissions['id-token']).toBe('write');
    const order = relay.map((step) => step.name);
    expect(order.indexOf('Sign')).toBeGreaterThan(-1);
    expect(order.indexOf('Sign')).toBeLessThan(order.indexOf('Tag'));
  });

  it('is rebuilt from main only when what goes in it changed, and for every release', () => {
    const changed = runs(relay.filter((step) => step.id === 'changed'));
    expect(changed).toContain('if [ "$KIND" = release ]');
    for (const path of [
      'relay',
      'packages',
      'package-lock.json',
      '.github/scripts/publish-image.sh',
    ]) {
      expect(changed).toContain(path);
    }
  });
});
