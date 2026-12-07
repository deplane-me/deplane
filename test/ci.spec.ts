// ci.yml's contract: self-contained, publishing nothing, and building each
// image only on a pull request whose files can change it (the changes job).
// deploy.spec.ts has the manifests' and the image's half, build.spec.ts
// build.yml's.
import { z } from 'zod';

import { parse, read, runs, Step } from './manifests.js';

// Loose: the tests also read a job's needs, if and permissions.
const Ci = z.object({
  permissions: z.record(z.string(), z.string()),
  jobs: z.record(z.string(), z.looseObject({ 'runs-on': z.string(), steps: z.array(Step) })),
});

const ci = parse('.github/workflows/ci.yml', Ci);

describe('ci.yml', () => {
  it('has the check, infra, changes, relay-image and image jobs, and publishes nothing', () => {
    expect(Object.keys(ci.jobs)).toEqual(['check', 'infra', 'changes', 'relay-image', 'image']);
    expect(ci.permissions).toEqual({ contents: 'read' });
    // build.yml calls this with contents: read: a job asking for more fails its run.
    expect(Object.values(ci.jobs).filter((job) => 'permissions' in job)).toEqual([]);
    expect(runs(Object.values(ci.jobs).flatMap((job) => job.steps))).not.toContain('docker push');
  });

  it('builds each image on pull requests only, when the changes job says it can change', () => {
    for (const [job, output] of [
      ['relay-image', 'relay'],
      ['image', 'app'],
    ] as const) {
      expect(ci.jobs[job]).toMatchObject({
        needs: 'changes',
        if: `github.event_name == 'pull_request' && needs.changes.outputs.${output} == 'true'`,
      });
    }
  });

  it('runs on GitHub’s runners unless a repo variable names others, and a fork’s pull request always on GitHub’s', () => {
    for (const job of Object.values(ci.jobs)) {
      expect(job['runs-on']).toMatch(
        /^\$\{\{ github\.event\.pull_request\.head\.repo\.fork != true && vars\.RUNNER_[A-Z0-9_]+ \|\| 'ubuntu-latest' \}\}$/u,
      );
    }
  });

  it('pins every action but this repo’s own to a commit', () => {
    for (const file of ['ci.yml', 'build.yml', 'pr-title.yml', 'cla.yml', 'mac-release.yml']) {
      const uses = [...read(`.github/workflows/${file}`).matchAll(/^\s*(?:- )?uses: (\S+)/gmu)].map(
        (match) => match[1],
      );
      expect(uses.length).toBeGreaterThan(0);
      for (const action of uses.filter((used) => !used.startsWith('./'))) {
        expect(action).toMatch(/@[0-9a-f]{40}$/u);
      }
    }
    expect(read('.github/actions/buildkit/action.yml')).toMatch(
      /uses: docker\/setup-buildx-action@[0-9a-f]{40} /u,
    );
  });

  it('calls only GitHub’s and Docker’s own actions, and this repo’s', () => {
    const uses = Object.values(ci.jobs).flatMap((job) =>
      job.steps.map((step) => step.uses).filter(Boolean),
    );
    const own = /^(actions|docker)\/|^\.\/\.github\/actions\//u;
    expect(uses.filter((name) => !own.test(name))).toEqual([]);
  });
});
