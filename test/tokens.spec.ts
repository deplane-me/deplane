import { readFileSync } from 'node:fs';

import { generate } from '../scripts/tokens.ts';

// The files made from design/tokens/ are what `npm run tokens` makes now: a
// token changed without them, or a generated file edited by hand, fails here.
// The fix is `npm run tokens`, then commit what it wrote.
const files = await generate();

describe('the generated design tokens', () => {
  it.each([...files.keys()])('%s is up to date (npm run tokens)', (file) => {
    expect(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')).toBe(files.get(file));
  });

  it("keeps the Mac app's colours: Theme.swift has no hex of its own", () => {
    const theme = readFileSync(
      new URL('../platforms/macos/App/Design/Theme.swift', import.meta.url),
      'utf8',
    );
    expect(theme).not.toMatch(/Color\.dynamic\(dark: 0x/u);
  });
});
