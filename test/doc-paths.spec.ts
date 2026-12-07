// The docs (top-level *.md, docs/**/*.md) cite only what's there: each repo
// path in backticks, each relative link, each `npm run <script>` (in the
// root's or a workspace's package.json). The rules follow internal-network's
// scripts/validate.py:
// - A backticked token with no spaces and a `/` in it (`path:12`, `#anchor`
//   and trailing punctuation dropped) counts if its first part is at the root,
//   in the doc's directory or in a workspace (`src/main.ts` about `backend/`).
//   Anything else (`Compulsed/internal-network`, the infra repo's `k8s/...`)
//   isn't this repo's to check. A bare name (`gatus.yml`) isn't either: as
//   often as not it's another repo's file. `./name` is.
// - A glob must match a file; a bare one (`*.table.ts`) matches file names.
// - Skipped: URLs, `/abs`, `~/`, `../`, placeholders (`<app>`, `${X}`, `…`),
//   flags, fenced code, and what git ignores or a build makes (dist, .env).
// - A link `[text](target)` resolves from the doc's directory, as on GitHub.
// A citation that's right but looks like drift (another repo's path): end its
// line with `<!-- drift-ignore -->`, or list it in ALLOWED with why.
// DOC_PATHS_ROOT=<checkout> npx vitest run test/doc-paths.spec.ts checks another repo.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

const root = path.resolve(process.env.DOC_PATHS_ROOT ?? new URL('..', import.meta.url).pathname);

// Citations that are right but look like drift, keyed `<doc> <cited>`, each
// with why. The line marker above keeps this file the same in every app built
// from the template, so prefer it.
const ALLOWED: ReadonlyMap<string, string> = new Map<string, string>([
  // ['README.md scripts/pin_about.py', "internal-network's pre-commit check"],
]);

const IGNORE_MARKER = 'drift-ignore';

// Never in git, so never worth reporting: made by a build or kept local.
const GENERATED =
  /(?:^|\/)(?:node_modules|dist|coverage|\.turbo|test-results|playwright-report)(?:\/|$)|(?:^|\/)\.env$/u;
const PLACEHOLDER = /[<>$…]|\.\.\.|\{\{|^[-~@/]|^\.\.(?:\/|$)|:\/\//u;
const GLOB = /[*?{]/u;
const FILE_EXTENSION = /\.[A-Za-z0-9]+$/u;
const CODE_SPAN = /`([^`\n]+)`/gu;
const LINK = /\[[^\]]*\]\(([^)\s]+)[^)]*\)/gu;
const NPM_RUN = /\bnpm run ([\w:.-]+)((?:\s+(?:--workspace[= ]|-w\s*)[\w@/.-]+)?)/gu;
const FENCE = /^\s*(?:```|~~~)/u;

const git = (args: string[], input?: string): string => {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', input });
  // check-ignore exits 1 when it ignores none of them.
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  }
  return result.stdout;
};

const files = git(['ls-files', '--cached', '--others', '--exclude-standard'])
  .split('\n')
  .filter((file) => file !== '');
const fileSet = new Set(files);
const dirSet = new Set(
  files.flatMap((file) =>
    file
      .split('/')
      .slice(0, -1)
      .map((_, index, parts) => parts.slice(0, index + 1).join('/')),
  ),
);
const basenames = [...new Set(files.map((file) => path.posix.basename(file)))];
const exists = (relative: string): boolean =>
  relative === '' || relative === '.' || fileSet.has(relative) || dirSet.has(relative);

const Package = z.object({
  scripts: z.record(z.string(), z.string()).default({}),
  workspaces: z.array(z.string()).default([]),
});
const readPackage = (dir: string): z.infer<typeof Package> =>
  Package.parse(JSON.parse(readFileSync(path.join(root, dir, 'package.json'), 'utf8')));

const globToRegExp = (glob: string): RegExp => {
  let source = '';
  let braces = 0;
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index];
    if (glob.startsWith('**/', index)) {
      source += '(?:.*/)?';
      index += 2;
    } else if (glob.startsWith('**', index)) {
      source += '.*';
      index += 1;
    } else if (char === '*') source += '[^/]*';
    else if (char === '?') source += '[^/]';
    else if (char === '{') {
      braces += 1;
      source += '(?:';
    } else if (char === '}' && braces > 0) {
      braces -= 1;
      source += ')';
    } else if (char === ',' && braces > 0) source += '|';
    else source += char.replaceAll(/[.+^$()|[\]\\{}]/gu, '\\$&');
  }
  return new RegExp(`^${source}/?$`, 'u');
};

// Workspace directories, with globs in package.json's workspaces expanded.
const workspaces = readPackage('').workspaces.flatMap((pattern) => {
  const matcher = globToRegExp(pattern.replace(/\/$/u, ''));
  return [...dirSet].filter((dir) => matcher.test(dir) && fileSet.has(`${dir}/package.json`));
});
const scripts = new Map(
  ['', ...workspaces].map((dir) => [dir, new Set(Object.keys(readPackage(dir).scripts))]),
);

const docs = files.filter(
  (file) =>
    fileSet.has(file) &&
    (/^[^/]+\.mdx?$/u.test(file) || /^docs\/.+\.mdx?$/u.test(file)) &&
    !GENERATED.test(file),
);

interface Finding {
  doc: string;
  line: number;
  cited: string;
  fix: string;
}

// The directories a path in `doc` may be written from.
const basesFor = (doc: string): string[] => {
  const here = path.posix.dirname(doc);
  return [...new Set(['', here === '.' ? '' : here, ...workspaces])];
};

const join = (base: string, relative: string): string =>
  path.posix.normalize(base === '' ? relative : `${base}/${relative}`).replace(/\/$/u, '');

const cleanToken = (span: string): string =>
  span
    .trim()
    .replace(/[.,;:)]+$/u, '')
    .replace(/#.*$/u, '')
    .replace(/:\d+(?:-\d+)?$/u, '');

const looksLikePath = (token: string): boolean =>
  token !== '' &&
  !/\s/u.test(token) &&
  !PLACEHOLDER.test(token) &&
  (token.includes('/') || (GLOB.test(token) && FILE_EXTENSION.test(token)));

// Whether a backticked path cited in `doc` is in the repo; null when it isn't
// this repo's path to check.
const citedPathFound = (doc: string, token: string): boolean | null => {
  const relative = token.replace(/^\.\//u, '');
  const bases = basesFor(doc);
  if (!relative.includes('/')) {
    if (GLOB.test(relative)) {
      const matcher = globToRegExp(relative);
      return basenames.some((name) => matcher.test(name));
    }
    return bases.some((base) => exists(join(base, relative)));
  }
  const first = relative.split('/')[0];
  const anchored =
    token.startsWith('./') ||
    (!GLOB.test(first) && bases.some((base) => exists(join(base, first))));
  if (!anchored) return null;
  if (GLOB.test(relative)) {
    return bases.some((base) => {
      const matcher = globToRegExp(join(base, relative));
      return (
        files.some((file) => matcher.test(file)) || [...dirSet].some((dir) => matcher.test(dir))
      );
    });
  }
  return bases.some((base) => exists(join(base, relative)));
};

const linkFound = (doc: string, target: string): boolean | null => {
  const clean = target.replace(/[#?].*$/u, '');
  if (clean === '' || /^[a-z][a-z0-9+.-]*:/iu.test(clean) || PLACEHOLDER.test(clean)) return null;
  const resolved = join(path.posix.dirname(doc), decodeURI(clean));
  if (resolved.startsWith('..')) return null;
  return exists(resolved);
};

// What git ignores of `candidates`.
const ignoredByGit = (candidates: string[]): Set<string> =>
  new Set(
    candidates.length === 0
      ? []
      : git(['check-ignore', '--no-index', '--stdin'], candidates.join('\n'))
          .split('\n')
          .filter((line) => line !== ''),
  );

const scriptFinding = (doc: string, line: number, name: string, flag: string): Finding | null => {
  const workspace = /[\s=]([\w@/.-]+)$/u.exec(flag)?.[1];
  const dirs =
    workspace === undefined
      ? [...scripts.keys()]
      : workspaces.filter((dir) => dir === workspace || path.posix.basename(dir) === workspace);
  if (dirs.some((dir) => scripts.get(dir)?.has(name) === true)) return null;
  if (workspace === undefined) {
    return {
      doc,
      line,
      cited: `npm run ${name}`,
      fix: `no package.json has a "${name}" script. Cite the script that does it, or add "${name}" to "scripts"`,
    };
  }
  return {
    doc,
    line,
    cited: `npm run ${name} --workspace ${workspace}`,
    fix:
      dirs.length === 0
        ? `there's no workspace "${workspace}" in package.json's "workspaces". Cite one that is`
        : `${workspace}/package.json has no "${name}" script. Cite the script that does it, or add "${name}" to its "scripts"`,
  };
};

const pathFinding = (doc: string, line: number, cited: string, kind: string): Finding => ({
  doc,
  line,
  cited,
  fix: `no ${kind} by that name in the repo. Point the doc at where it is now, or drop it; if it's right (another repo's file), add <!-- ${IGNORE_MARKER} --> to the line`,
});

const scan = (): { paths: Finding[]; scripts: Finding[] } => {
  const paths: Finding[] = [];
  const scriptFindings: Finding[] = [];
  for (const doc of docs) {
    let fenced = false;
    const lines = readFileSync(path.join(root, doc), 'utf8').split('\n');
    for (const [index, text] of lines.entries()) {
      const line = index + 1;
      if (FENCE.test(text)) {
        fenced = !fenced;
        continue;
      }
      if (text.includes(IGNORE_MARKER)) continue;
      for (const [, name, flag] of text.matchAll(NPM_RUN)) {
        const finding = scriptFinding(doc, line, name, flag);
        if (finding !== null) scriptFindings.push(finding);
      }
      if (fenced) continue;
      for (const [, span] of text.matchAll(CODE_SPAN)) {
        const token = cleanToken(span);
        if (!looksLikePath(token) || ALLOWED.has(`${doc} ${token}`)) continue;
        if (citedPathFound(doc, token) === false) paths.push(pathFinding(doc, line, token, 'path'));
      }
      for (const [, target] of text.replaceAll(CODE_SPAN, '').matchAll(LINK)) {
        if (ALLOWED.has(`${doc} ${target}`)) continue;
        if (linkFound(doc, target) === false) {
          paths.push(pathFinding(doc, line, target, 'link target'));
        }
      }
    }
  }
  // Drop what's generated or ignored: it's there on a machine that built it.
  // A trailing / stays on, since `results/` in .gitignore matches only a directory.
  const candidatesOf = ({ doc, cited }: Finding): string[] => {
    const relative = cited.replace(/^\.\//u, '');
    const slash = relative.endsWith('/') ? '/' : '';
    return basesFor(doc).map((base) => join(base, relative) + slash);
  };
  const kept = paths.filter(({ cited }) => !GENERATED.test(cited.replace(/^\.\//u, '')));
  const ignored = ignoredByGit(
    kept.flatMap((finding) => candidatesOf(finding)).filter((candidate) => !GLOB.test(candidate)),
  );
  return {
    paths: kept.filter(
      (finding) => !candidatesOf(finding).some((candidate) => ignored.has(candidate)),
    ),
    scripts: scriptFindings,
  };
};

const report = (findings: Finding[]): string[] =>
  findings.map(({ doc, line, cited, fix }) => `${doc}:${line} cites \`${cited}\`: ${fix}`);

describe('the docs', () => {
  const found = scan();

  it('are found', () => {
    expect(docs).toContain('AGENTS.md');
  });

  it('cite only paths that exist', () => {
    expect(report(found.paths)).toEqual([]);
  });

  it('cite only npm scripts that exist', () => {
    expect(report(found.scripts)).toEqual([]);
  });
});
