/**
 * Runs the web page in a hidden Chrome, for the command line tool. The page does all the work, so
 * a sheet made here is the same as one made in the browser.
 */
import {
  createReadStream,
  existsSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { basename, dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { Stop } from './util.mjs';

const HOME = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(HOME, 'dist');
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.gltf': 'model/gltf+json',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.txt': 'text/plain; charset=utf-8',
};

/** The newest change under a path. */
function newest(path) {
  const stat = statSync(path);
  if (!stat.isDirectory()) return stat.mtimeMs;
  return Math.max(0, ...readdirSync(path).map((f) => newest(join(path, f))));
}

/** Build the page if there is none, or it is older than its source. */
async function built() {
  const page = join(DIST, 'index.html');
  const sources = ['src', 'public', 'index.html', 'soldier.html', 'help.html'];
  if (existsSync(page) && statSync(page).mtimeMs >= latest(sources)) return;
  console.error('Preparing the converter (first run only)…');
  const { build } = await import('vite');
  // Built aside and swapped in, so two first runs at once don't trip over each other.
  const fresh = mkdtempSync(join(HOME, '.dist-'));
  try {
    await build({
      root: HOME,
      configFile: join(HOME, 'vite.config.ts'),
      logLevel: 'error',
      build: { outDir: fresh, emptyOutDir: true },
    });
    const old = `${fresh}-old`;
    if (existsSync(DIST)) renameSync(DIST, old);
    try {
      renameSync(fresh, DIST);
    } catch (error) {
      if (!existsSync(join(DIST, 'index.html'))) throw error; // else the other run was first
    }
    rmSync(old, { recursive: true, force: true });
  } finally {
    rmSync(fresh, { recursive: true, force: true });
  }
}
const latest = (names) => Math.max(...names.map((n) => newest(join(HOME, n))));

function launch() {
  const args = ['--enable-unsafe-swiftshader'];
  const { CHROME_PATH: own } = process.env;
  if (own) return chromium.launch({ executablePath: own, args });
  return chromium.launch({ channel: 'chrome', args }).catch(() => {
    const usual = ['/opt/pw-browsers/chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
    const found = usual.find((p) => existsSync(p));
    if (found) return chromium.launch({ executablePath: found, args });
    return chromium.launch({ args }).catch(() => {
      throw new Stop(
        'Chrome was not found. Install Google Chrome, or set CHROME_PATH to a Chrome or Chromium.',
      );
    });
  });
}

export async function openTool() {
  await built();
  /** Folders with the person's own files, by number. Only models and what lies beside them. */
  const shared = [];
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    const path = decodeURIComponent(pathname);
    const mine = /^\/files\/(\d+)\/(.*)$/.exec(path);
    const root = mine ? shared[Number(mine[1])] : DIST;
    const file = root && normalize(join(root, mine ? mine[2] : path));
    if (!file || !file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404).end();
      return;
    }
    const type = TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
    response.writeHead(200, { 'content-type': type });
    createReadStream(file).pipe(response);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  const browser = await launch().catch((error) => {
    server.close();
    throw error;
  });
  return {
    /** A page of the tool, once `window[api]` is there. */
    async page(path, api) {
      const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
      page.on('pageerror', (e) => console.error('page error:', e.message));
      await page.goto(`http://127.0.0.1:${port}/${path}`);
      await page.waitForFunction((name) => name in window, api, { timeout: 90_000 });
      return page;
    },
    exists: (path) => existsSync(path) && statSync(path).isFile(),
    /** Let the page read a file and those beside it. */
    share(path) {
      const full = resolve(path);
      if (!existsSync(full)) throw new Stop(`There is no file ${path}`);
      let at = shared.indexOf(dirname(full));
      if (at < 0) at = shared.push(dirname(full)) - 1;
      const name = basename(full);
      return [{ name, url: `http://127.0.0.1:${port}/files/${at}/${encodeURIComponent(name)}` }];
    },
    async close() {
      await browser.close();
      server.close();
      server.closeAllConnections();
    },
  };
}
