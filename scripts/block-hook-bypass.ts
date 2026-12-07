#!/usr/bin/env node
// Claude Code PreToolUse hook (Bash), set up in .claude/settings.json:
// refuses commands that skip this repo's git hooks (lefthook's pre-commit,
// commit-msg and pre-push). A hook that fails is a check that failed: fix
// what it found rather than routing around it.
//
// Claude Code passes the tool call as JSON on stdin. Exit 2 blocks the
// command and shows stderr to Claude; exit 0 lets it run.
import { readFileSync } from 'node:fs';

const BYPASSES: [RegExp, string][] = [
  [/(?:^|[^\w-])--no-verify(?:[^\w-]|$)/u, '--no-verify'],
  // `git commit -n`, alone or bundled (-anm), after any `git -c x=y` options.
  [
    /\bgit(?:\s+-\S+(?:\s+[^\s-]\S*)?)*\s+commit\b[^|;&]*\s-[a-z]*n[a-z]*(?:\s|$)/iu,
    'git commit -n',
  ],
  [/(?:^|\W)(?:LEFTHOOK|HUSKY)=(?:0|false)\b/u, 'LEFTHOOK=0 or HUSKY=0'],
  [/(?:^|\W)(?:LEFTHOOK_EXCLUDE|LEFTHOOK_SKIP|SKIP)=/u, 'a hook skip variable'],
  [/core\.hooks[Pp]ath/u, 'core.hooksPath'],
];

/**
 * Which bypass `command` uses, or undefined. Heredoc bodies and quoted text
 * are data, not flags: a commit message or a file being written that
 * mentions one isn't a bypass.
 */
export function bypass(command: string): string | undefined {
  const code = command
    .replaceAll(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2\s*(?=\n|$)/gu, '<<HEREDOC')
    .replaceAll(/'[^']*'/gu, '')
    .replaceAll(/"(?:[^"\\]|\\.)*"/gsu, '');
  return BYPASSES.find(([pattern]) => pattern.test(code))?.[1];
}

function commandOf(input: unknown): string {
  if (typeof input !== 'object' || input === null || !('tool_input' in input)) {
    return '';
  }
  const toolInput: unknown = input.tool_input;
  if (typeof toolInput !== 'object' || toolInput === null || !('command' in toolInput)) {
    return '';
  }
  return typeof toolInput.command === 'string' ? toolInput.command : '';
}

if (import.meta.main) {
  const found = bypass(commandOf(JSON.parse(readFileSync(0, 'utf8'))));
  if (found !== undefined) {
    console.error(
      `Blocked: this skips the repo's git hooks (${found}). Run what the hook runs (npm run check), fix what it reports, and commit or push normally. If a hook itself is broken, say so instead of bypassing it.`,
    );
    process.exitCode = 2;
  }
}
