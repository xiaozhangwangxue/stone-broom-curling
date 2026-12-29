// main.ts — the competition entrypoint. Stages the game, the screenshots and
// the dossier the platform grades, into the output directory it asks for:
//   MAKEFUN_OUTPUT_DIR=out node main.ts
//
// The dossier itself is assembled by the provided vendor module; this file
// owns the staging contract: copy game/, copy screenshots/, write dossier.json,
// and refuse loudly (exit 1) when a cap is blown.

import { mkdirSync, cpSync, existsSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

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

function main(): void {
  // 1. game/ — the whole playable tree.
  mkdirSync(join(out, 'game'), { recursive: true });
  cpSync('game', join(out, 'game'), { recursive: true });

  // 2. screenshots/ — the dossier's images, first by name is the cover.
  mkdirSync(join(out, 'screenshots'), { recursive: true });
  if (existsSync('screenshots')) {
    cpSync('screenshots', join(out, 'screenshots'), { recursive: true });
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
