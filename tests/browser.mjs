/** Starts the game on its own dev server and opens it in headless Chrome. */
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';

const CHROME = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find((path) => path && existsSync(path));

export const PROJECT = join(import.meta.dirname, '..');

export async function openBrowser({ root = PROJECT } = {}) {
  if (!CHROME) {
    throw new Error('Chrome not found. Set CHROME to the path of the browser.');
  }
  const server = await createServer({
    root,
    configFile: join(root, 'vite.config.ts'),
    cacheDir: await mkdtemp(join(tmpdir(), 'skistar-vite-')),
    logLevel: 'error',
    server: { port: 0, open: false, hmr: false, watch: null },
  });
  await server.listen();
  const profile = await mkdtemp(join(tmpdir(), 'skistar-chrome-'));
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    userDataDir: profile,
    args: ['--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--hide-scrollbars'].concat(
      process.platform === 'darwin' ? '--use-angle=metal' : [],
    ),
    protocolTimeout: 110_000,
  });
  const url = `http://localhost:${server.httpServer.address().port}/`;

  return {
    /** Opens a page and collects its errors. `prepare` runs before the game loads. */
    async open({ width = 1100, height = 700, prepare } = {}) {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e.stack ?? e)));
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      await page.setViewport({ width, height });
      await prepare?.(page);
      await page.goto(url);
      // a timer, because the replay test stops requestAnimationFrame
      const ready = page.waitForFunction('window.game && !game.busy', { timeout: 25_000, polling: 100 });
      await ready.catch((e) => {
        throw new Error(`The game did not load. ${e.message}\n${errors.join('\n')}`);
      });
      return { page, errors };
    },
    async close() {
      await browser.close();
      await server.close();
      await rm(profile, { recursive: true, force: true });
      await rm(server.config.cacheDir, { recursive: true, force: true });
    },
  };
}
