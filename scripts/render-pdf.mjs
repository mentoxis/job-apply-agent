#!/usr/bin/env node
// Renders a resume HTML file to PDF with the locally installed Chrome (headless). No npm dependencies.
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

export function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
  ].filter(Boolean);
  for (const path of candidates) if (existsSync(path)) return path;
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']) {
    try { return execFileSync('which', [name], {encoding:'utf8'}).trim() || null; } catch {}
  }
  return null;
}

export function renderPdf(input, output) {
  const chrome = findChrome();
  if (!chrome) throw new Error('Chrome not found. Install Google Chrome or set CHROME_PATH.');
  const source = resolve(input), target = resolve(output);
  if (!existsSync(source)) throw new Error(`Missing HTML file: ${source}`);
  execFileSync(chrome, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', '--run-all-compositor-stages-before-draw',
    `--print-to-pdf=${target}`, pathToFileURL(source).href], {stdio:['ignore', 'ignore', 'pipe'], timeout:60_000});
  if (!existsSync(target) || statSync(target).size < 1000) throw new Error('Chrome did not produce a PDF');
  return {pdf:target, bytes:statSync(target).size};
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [input, output] = process.argv.slice(2);
  try {
    if (!input || !output) throw new Error('Usage: node scripts/render-pdf.mjs <resume.html> <output.pdf>');
    console.log(JSON.stringify(renderPdf(input, output)));
  } catch (error) { console.error(`Error: ${error.message}`); process.exitCode = 1; }
}
