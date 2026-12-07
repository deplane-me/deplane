import { problem } from './commit-message.ts';

describe('commit messages', () => {
  it.each([
    'ADDED: a push tells me when my flight boards',
    'CHANGED: Deploy ghcr.io/deplane-me/deplane:12-abc1234\n',
    'FIXED: The pods can pull the private image\n\nBody text.',
    '# a comment git adds\nREMOVED: The old dashboard',
    'Merge branch main',
    'Revert "ADDED: something"',
    'fixup! ADDED: something',
  ])('accepts %j', (message) => {
    expect(problem(message)).toBeUndefined();
  });

  it.each([
    ['added: lower case', /should start with/u],
    ['ADDED:no space', /should start with/u],
    ['Fix the thing', /should start with/u],
    ['chore(deps): bump', /should start with/u],
    ['\n# only comments\n', /empty/u],
  ])('rejects %j', (message, reason) => {
    expect(problem(message)).toMatch(reason);
  });
});
