// Skyward Isles: a make.fun "best flight game" entry (Node 22, standard library only).
// The game lives in game/: static files that a desktop browser opens straight from
// game/index.html, with three.js vendored as game/vendor/three.min.js and no network request.
// This program hands the entry in: it copies game/ and screenshots/ to /output and writes
// /output/dossier.json, the summary the judge reads, using the vendored make.fun library.
//
// Play it locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const output = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** Copy one folder of the entry beside this file into the output, if it exists. */
function ship(folder: string): void {
  const source = join(root, folder);
  mkdirSync(join(output, folder), { recursive: true });
  if (existsSync(source)) cpSync(source, join(output, folder), { recursive: true });
}

mkdirSync(output, { recursive: true });
ship('game');
ship('screenshots');
if (!existsSync(join(root, 'screenshots'))) console.warn('No screenshots/ folder: run `node tools/shoot.ts` first.');

// The scorer's caps: text_max_bytes sizes the dossier text; the rest refuse what the scorer
// would refuse (over 4 screenshots or one over 256 KiB, over 993 files or 48 MiB under game/,
// or a game path longer than 1000 bytes).
const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
writeFileSync(join(output, 'dossier.json'), buildDossier(output, caps));
