// Renders dmg/background.html to dmg/background.png (640 × 420) and
// dmg/background@2x.png (1280 × 840) with Playwright's Chromium:
//   node platforms/macos/scripts/dmg-background.mjs
// Run it after changing the HTML; the PNGs are committed.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dmg');

const browser = await chromium.launch();
for (const [scale, name] of [
  [1, 'background.png'],
  [2, 'background@2x.png'],
]) {
  const page = await browser.newPage({
    viewport: { width: 640, height: 420 },
    deviceScaleFactor: scale,
  });
  await page.goto(`file://${path.join(dir, 'background.html')}`);
  await page.locator('.bg').screenshot({ path: path.join(dir, name) });
  await page.close();
}
await browser.close();
console.log(`rendered ${dir}/background.png and background@2x.png`);
