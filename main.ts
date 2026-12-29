// main.ts — the competition entrypoint. Stages the game, the screenshots and
// the dossier the platform grades, into the output directory it asks for:
//   MAKEFUN_OUTPUT_DIR=out node main.ts
//
// The dossier itself is assembled by the provided vendor module; this file
// owns the staging contract: copy game/, copy screenshots/, write dossier.json,
// and refuse loudly (exit 1) when a cap is blown.
//
// Paths: the grader runs `node /bot/main.ts` with cwd = / (never the repo's
// own directory), so everything is resolved from this file's own location
// (import.meta.url), and the output directory from the env it sets. Files are
// staged by reading their bytes and writing them fresh (not copyFileSync,
// which preserves the source mode, and the grader's /bot is mounted
// read-only), so every staged file is 0644 and every directory 0755 — the
// /output contract — straight from creation.

import { mkdirSync, existsSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const GAME_DIR = join(HERE, 'game');
const SHOTS_DIR = join(HERE, 'screenshots');

const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const out = resolve(OUT);

// The bounty's published caps (gate.json, best-curling-game-20261228-2125).
const CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000
};

function imageFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => /\.(png|jpe?g)$/i.test(n)).sort();
}

/**
 * Copies a directory tree by reading every file and writing it fresh at the
 * destination: a plain write lands as 0644 (and each directory 0755), which
 * both the /output contract wants and a mode-preserving copy would not give
 * (the grader's /bot is mounted read-only, and 0444 copies would stay 0444).
 */
function copyTreeFresh(src: string, dest: string): void {
  mkdirSync(dest, { recursive: true });
  for (const e of readdirSync(src, { withFileTypes: true })) {
    const from = join(src, e.name);
    const to = join(dest, e.name);
    if (e.isDirectory()) {
      copyTreeFresh(from, to);
    } else if (e.isFile()) {
      writeFileSync(to, readFileSync(from));
    } else {
      throw new Error(`staging ${from}: not a file or directory`);
    }
  }
}

function main(): void {
  // 1. game/ — the whole playable tree, written fresh into the output.
  copyTreeFresh(GAME_DIR, join(out, 'game'));

  // 2. screenshots/ — the dossier's images, first by name is the cover.
  if (existsSync(SHOTS_DIR)) {
    copyTreeFresh(SHOTS_DIR, join(out, 'screenshots'));
  } else {
    mkdirSync(join(out, 'screenshots'), { recursive: true });
  }

  // 3. dossier.json — the vendor builds it from what we just staged.
  try {
    const bytes = buildDossier(out, CAPS);
    writeFileSync(join(out, 'dossier.json'), bytes);
    const shots = imageFiles(join(out, 'screenshots'));
    const gameCount = readdirSync(join(out, 'game'), { recursive: true }).length;
    console.log(`dossier ok: ${bytes.length} bytes, ${shots.length} screenshot(s), ${gameCount} game entr(ies)`);
    for (const s of shots) {
      const b = statSync(join(out, 'screenshots', s)).size;
      console.log(`  screenshot ${s} ${b} bytes`);
    }
  } catch (e) {
    if (e instanceof DossierError) {
      console.error(`REFUSED (${e.limit ?? 'input'}): ${e.message}`);
      process.exitCode = 1;
      return;
    }
    throw e;
  }
}

main();
