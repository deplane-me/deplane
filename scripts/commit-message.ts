#!/usr/bin/env node
// Commit messages say what changed for whoever uses the app:
// "ADDED: a push tells me when my flight boards". Checked by lefthook's
// commit-msg hook, and by pr-title.yml on pull request titles, since a
// squash merge makes the title the commit on main.
//
//   node scripts/commit-message.ts .git/COMMIT_EDITMSG
//   echo "ADDED: ..." | node scripts/commit-message.ts -
import { readFileSync } from 'node:fs';

const PREFIXES = ['ADDED', 'CHANGED', 'FIXED', 'REMOVED', 'UPDATED'];
// What git writes itself, or a rebase squashes away.
const GENERATED = /^(?:Merge |Revert "|fixup! |squash! |amend! )/u;
const SUBJECT = new RegExp(`^(?:${PREFIXES.join('|')}): \\S`, 'u');

/** Why `message` doesn't fit, or undefined if it does. */
export function problem(message: string): string | undefined {
  const subject =
    message
      .split('\n')
      .find((line) => line.trim() !== '' && !line.startsWith('#'))
      ?.trim() ?? '';
  if (subject === '') {
    return 'the message is empty';
  }
  if (GENERATED.test(subject) || SUBJECT.test(subject)) {
    return undefined;
  }
  return `"${subject}" should start with one of ${PREFIXES.map((p) => `${p}:`).join(' ')} and then what changed`;
}

if (import.meta.main) {
  const source = process.argv[2] ?? '-';
  const found = problem(readFileSync(source === '-' ? 0 : source, 'utf8'));
  if (found !== undefined) {
    console.error(`commit message: ${found}`);
    process.exitCode = 1;
  }
}
