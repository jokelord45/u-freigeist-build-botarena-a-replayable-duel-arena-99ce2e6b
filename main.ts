// main.ts — BotArena entry point for make.fun.
// Copies the static game (game/) and screenshots/ next to this file into the
// output directory (/output in the grader, MAKEFUN_OUTPUT_DIR locally) and
// writes dossier.json with the vendored make.fun library.
// Local run:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Local play: serve game/ with any static server, e.g.
//             python3 -m http.server 8080 --directory game

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function copyTree(from: string, to: string): void {
  mkdirSync(to, { recursive: true });
  if (existsSync(from)) cpSync(from, to, { recursive: true });
}

copyTree(join(here, 'game'), join(out, 'game'));
copyTree(join(here, 'screenshots'), join(out, 'screenshots'));

// Caps the scorer enforces: at most 4 screenshots of 256 KiB each, a bounded
// game tree, and a text budget for the dossier itself.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function localWarnings(): string[] {
  const warnings: string[] = [];
  const shotsDir = join(out, 'screenshots');
  const shots = existsSync(shotsDir)
    ? readdirSync(shotsDir).filter((name) => !name.startsWith('.')).sort()
    : [];
  if (shots.length === 0) warnings.push('screenshots/ is empty (first image is the cover)');
  if (shots.length > 4) warnings.push(`screenshots/ has ${shots.length} files, max is 4`);
  for (const name of shots) {
    const bytes = statSync(join(shotsDir, name)).size;
    if (bytes > 262144) warnings.push(`screenshots/${name} is ${bytes} bytes, max is 262144`);
    if (!/\.(jpe?g|png)$/i.test(name)) warnings.push(`screenshots/${name} is not a JPEG/PNG name`);
  }
  if (!existsSync(join(out, 'game', 'index.html'))) warnings.push('game/index.html is missing');
  return warnings;
}

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(`BotArena: game/ + screenshots/ copied to ${out}, dossier.json written (${dossier.length} chars).`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`BotArena: no dossier.json written: ${err.message}`);
  for (const warning of localWarnings()) console.error(`  - ${warning}`);
  process.exitCode = 1;
}
