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
// (import.meta.url), and the output directory from the env it sets. The
// /output contract also wants every staged file 0644 and every directory 0755,
// so the copies are normalized after staging — copyFileSync preserves the
// source mode, and in the grader's container the repo's files are read-only.

import { chmodSync, mkdirSync, cpSync, existsSync, writeFileSync, readdirSync, statSync } from 'node:fs';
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

/** Every staged file 0644, every directory 0755 — the /output contract. */
function normalizeModes(dir: string): void {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      chmodSync(p, 0o755);
      normalizeModes(p);
    } else if (e.isFile()) {
      chmodSync(p, 0o644);
    }
  }
}

function main(): void {
  // 1. game/ — the whole playable tree.
  mkdirSync(join(out, 'game'), { recursive: true });
  cpSync(GAME_DIR, join(out, 'game'), { recursive: true });

  // 2. screenshots/ — the dossier's images, first by name is the cover.
  mkdirSync(join(out, 'screenshots'), { recursive: true });
  if (existsSync(SHOTS_DIR)) {
    cpSync(SHOTS_DIR, join(out, 'screenshots'), { recursive: true });
  }

  // 3. the copies follow the /output mode contract (copyFileSync keeps the
  //    source mode, and the grader's repo mount is read-only).
  normalizeModes(join(out, 'game'));
  normalizeModes(join(out, 'screenshots'));

  // 4. dossier.json — the vendor builds it from what we just staged.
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
