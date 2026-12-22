// Hand-in program for BotArena (Node 22, standard library only).
//
// The app itself is the static site under game/ - index.html plus plain
// scripts in game/src/, no build step, no network requests, opens directly
// in desktop Chrome. This program's only job is to hand it in: copy game/
// and screenshots/ from beside this file into the output directory
// (/output in the grader, MAKEFUN_OUTPUT_DIR elsewhere) and write
// dossier.json there with buildDossier from the vendored make.fun library.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Two runs over the same repository write identical bytes: the copy is a
// plain recursive copy, every output file is normalised to mode 0644, and
// buildDossier is a pure function of the copied tree.

import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(repoRoot, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(repoRoot, 'screenshots'))) {
  cpSync(join(repoRoot, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The grader reads /output as another user, so every file and directory we
// hand in is made world-readable regardless of the modes in the repository.
function normaliseModes(dir: string): void {
  chmodSync(dir, 0o755);
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) normaliseModes(path);
    else chmodSync(path, 0o644);
  }
}
normaliseModes(join(out, 'game'));
normaliseModes(join(out, 'screenshots'));

// The gate's own caps: 3-4 screenshots of at most 256 KiB, dossier text
// capped at 160 KiB, game/ at most 993 entries and 48 MiB in all.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
try {
  const dossierPath = join(out, 'dossier.json');
  writeFileSync(dossierPath, buildDossier(out, caps));
  chmodSync(dossierPath, 0o644);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}
