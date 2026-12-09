import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ICONS_DIR = path.resolve(process.cwd(), 'public', 'icons');
const LOGO_SVG_PATH = path.join(ICONS_DIR, 'logo.svg');
const SIZES = [16, 48, 128];

fs.mkdirSync(ICONS_DIR, { recursive: true });

function findChrome() {
  const pwCache = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  if (fs.existsSync(pwCache)) {
    const dirs = fs
      .readdirSync(pwCache)
      .filter((d) => d.startsWith('chromium-'))
      .sort()
      .reverse();
    for (const d of dirs) {
      const candidate = path.join(pwCache, d, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(candidate)) return candidate;
    }
  }

  const candidates = [
    process.env.CHROME_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(
      process.env.LOCALAPPDATA || '',
      'Google',
      'Chrome',
      'Application',
      'chrome.exe'
    ),
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function buildSizedSvg(baseSvg, size) {
  let svg = baseSvg
    .replace(/width="256"/, `width="${size}"`)
    .replace(/height="256"/, `height="${size}"`);
  // Optical boost for tiny 16px Chrome toolbar icon so F + Play stays crisp
  if (size <= 16) {
    svg = svg.replace('scale(0.8)', 'scale(0.84)');
  }
  return svg;
}

async function main() {
  if (!fs.existsSync(LOGO_SVG_PATH)) {
    throw new Error(`Missing master logo SVG at ${LOGO_SVG_PATH}`);
  }

  const allExisting = SIZES.every((s) =>
    fs.existsSync(path.join(ICONS_DIR, `icon${s}.png`))
  );
  const chromePath = findChrome();
  if (!chromePath) {
    if (allExisting) {
      console.log('Chrome not found; keeping existing public/icons/icon{16,48,128}.png');
      return;
    }
    throw new Error('Chrome/Chromium executable not found to render SVG icons');
  }

  const baseSvg = fs.readFileSync(LOGO_SVG_PATH, 'utf8');
  const browser = await chromium.launch({
    executablePath: chromePath,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu-sandbox'],
  });

  try {
    const page = await browser.newPage({
      viewport: { width: 128, height: 128 },
      deviceScaleFactor: 1,
    });

    for (const size of SIZES) {
      const svgMarkup = buildSizedSvg(baseSvg, size);
      await page.setViewportSize({ width: size, height: size });
      await page.setContent(
        `<!doctype html><html><body style="margin:0;padding:0;background:transparent;overflow:hidden;width:${size}px;height:${size}px;">${svgMarkup}</body></html>`,
        { waitUntil: 'load' }
      );
      await page.screenshot({
        path: path.join(ICONS_DIR, `icon${size}.png`),
        omitBackground: true,
        clip: { x: 0, y: 0, width: size, height: size },
      });
    }
  } finally {
    await browser.close();
  }

  console.log('Generated Kinetic F Chrome Extension icons (16, 48, 128) from public/icons/logo.svg');
}

main().catch((err) => {
  console.error('Failed to generate icons:', err);
  process.exit(1);
});
