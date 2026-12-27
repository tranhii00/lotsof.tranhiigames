// Redraws the game covers, the invite-link picture and the icons.
// node scripts/make-covers.mjs [name ...] redraws only the pictures whose file name starts with one of the names.
// Needs `npm run dev` on port 5173 (or its address in ORIGIN) and playwright-core with a Chromium; set PLAYWRIGHT_CORE to its folder if it is elsewhere.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);
const core = process.env.PLAYWRIGHT_CORE || path.join(process.env.APPDATA || '', 'npm/node_modules/@playwright/mcp/node_modules/playwright-core');
const { chromium } = require(core);

const browsers = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
const exe = fs
  .readdirSync(browsers)
  .filter((d) => /^chromium-/.test(d))
  .flatMap((d) => ['chrome-win64', 'chrome-win'].map((s) => path.join(browsers, d, s, 'chrome.exe')))
  .find(fs.existsSync);

const browser = await chromium.launch({ executablePath: exe });
try {
  const page = await browser.newPage();
  await page.goto(process.env.ORIGIN || 'http://localhost:5173/');
  const pictures = await page.evaluate(async () => (await import('/scripts/coverArt.js')).drawAll());
  const wanted = process.argv.slice(2);
  for (const [name, url] of Object.entries(pictures)) {
    if (wanted.length > 0 && !wanted.some((w) => name.startsWith(w))) continue;
    const dir = path.join(root, name.endsWith('.webp') ? 'src/assets/covers' : 'public');
    fs.mkdirSync(dir, { recursive: true });
    const data = Buffer.from(url.split(',')[1], 'base64');
    fs.writeFileSync(path.join(dir, name), data);
    console.log(name, `${(data.length / 1024).toFixed(1)} KB`);
  }
} finally {
  await browser.close();
}
