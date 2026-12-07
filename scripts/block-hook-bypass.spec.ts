import { bypass } from './block-hook-bypass.ts';

describe('the hook-bypass guard', () => {
  it.each([
    'git commit --no-verify -m "x"',
    'git push --no-verify origin main',
    'git commit -n -m "x"',
    'git commit -anm "x"',
    'git -c user.name=x commit -n -m y',
    'LEFTHOOK=0 git push -u origin main',
    'export HUSKY=0; git commit -m x',
    'SKIP=lint git commit -m x',
    'LEFTHOOK_EXCLUDE=test git commit -m x',
    'git -c core.hooksPath=/dev/null commit -m x',
    "cat > f <<'EOF'\nfine\nEOF\ngit commit --no-verify -m x",
  ])('blocks %j', (command) => {
    expect(bypass(command)).toBeDefined();
  });

  it.each([
    'git commit -m "ADDED: skip -n handling"',
    "git commit -m 'mentions --no-verify and LEFTHOOK=0'",
    'git commit -q -m "$(cat <<\'EOF\'\nFIXED: no more --no-verify or git commit -n\nEOF\n)"',
    "cat > spec.ts <<'EOF'\n  'git commit --no-verify -m x',\nEOF\nnpx vitest run",
    'cat <<EOF > notes.md\nnever use git commit -n\nEOF',
    'git commit -q -m "x"',
    'npm run check',
    'git log -n 5',
    'git push -u origin feature',
  ])('allows %j', (command) => {
    expect(bypass(command)).toBeUndefined();
  });
});
