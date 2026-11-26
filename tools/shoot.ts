// Takes the entry's screenshots: serves game/ locally, opens each ?shot= scene in headless
// Chromium at 1280x720, and saves the frames to screenshots/ as JPEGs under the gate's 256 KiB cap.
// Usage: node tools/shoot.ts [scene ...]   (needs a Chromium headless shell and ffmpeg on this machine)
import { createServer } from 'node:http';
import { readFileSync, statSync, mkdirSync, rmSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('..', import.meta.url));
const gameRoot = resolve(here, 'game');
const chrome = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1148/chrome-linux/headless_shell`;
const scenes: Array<[string, string]> = [
  ['1-ring-run', 'rings'],
  ['2-lantern-drop', 'beacon'],
  ['3-cockpit', 'cockpit'],
  ['4-takeoff-roll', 'takeoff'],
];
const wanted = process.argv.slice(2);
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

const server = createServer((request, response) => {
  const path = decodeURIComponent((request.url ?? '/').split('?')[0]);
  const file = join(gameRoot, path === '/' ? 'index.html' : path);
  try {
    if (!file.startsWith(gameRoot) || !statSync(file).isFile()) throw new Error('missing');
    response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    response.end(readFileSync(file));
  } catch {
    response.writeHead(404);
    response.end();
  }
});

server.listen(0, async () => {
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  mkdirSync(join(here, 'screenshots'), { recursive: true });
  for (const [name, scene] of scenes) {
    if (wanted.length && !wanted.includes(scene)) continue;
    const png = `/tmp/skyward-${scene}.png`;
    rmSync(png, { force: true });
    // Asynchronous, so this process keeps serving the page while Chromium loads it.
    await run(chrome, [
      '--headless', '--no-sandbox', '--hide-scrollbars', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--window-size=1280,720', '--timeout=60000',
      `--screenshot=${png}`, `http://127.0.0.1:${port}/index.html?shot=${scene}`,
    ], { timeout: 120000 });
    const jpg = join(here, 'screenshots', `${name}.jpg`);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-q:v', '4', jpg]);
    console.log(`${name}.jpg ${statSync(jpg).size} bytes`);
  }
  server.close();
});
