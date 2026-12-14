// Emberfall Tactics — submission entrypoint for the make.fun tactics bounty
// (best-turn-based-tactics-game-20261213-1600). Node 22, stdlib only.
//
// What it does, in order:
//   1. Copies game/ (the static, offline-playable browser game) and
//      screenshots/ (four real renders of that game) into the output
//      directory — MAKEFUN_OUTPUT_DIR when set, otherwise /output.
//   2. Asks the vendored kit (vendor/makefun-game.ts, unmodified) to build
//      dossier.json from the repository, under the limits below.
//   3. Writes dossier.json next to the copied folders.
//
// The limits are deliberately tight: this game is three small JS files and
// one HTML page, so anything larger would mean something leaked into the
// repo. Screenshots are capped at 4 files of at most 256 KiB each, matching
// the bounty rules.
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-game.ts";

const repoDir = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

const DOSSIER_LIMITS = {
  // Source outline / text excerpts stay small and readable.
  text_max_bytes: 163_840,
  // Bounty rule: at most 4 screenshots, each at most 256 KiB.
  screenshots: { max: 4, max_bytes: 256 * 1024 },
  // The whole game is a handful of files; cap count and total size hard.
  game_max_files: 64,
  game_max_bytes: 8 * 1024 * 1024,
  game_path_max_bytes: 1000,
} as const;

function copyRequired(name: string): void {
  const from = join(repoDir, name);
  if (!existsSync(from)) {
    throw new Error(`repository is missing ${name}/ — cannot build the dossier`);
  }
  cpSync(from, join(outputDir, name), { recursive: true });
}

function main(): void {
  mkdirSync(outputDir, { recursive: true });
  copyRequired("game");
  copyRequired("screenshots");
  const dossier = buildDossier(repoDir, { ...DOSSIER_LIMITS });
  writeFileSync(join(outputDir, "dossier.json"), dossier);
  console.log(
    `Emberfall Tactics: game/ + screenshots/ copied, dossier.json ` +
      `(${dossier.length} bytes) written to ${outputDir}`,
  );
}

main();
