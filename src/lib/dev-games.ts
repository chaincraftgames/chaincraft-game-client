// Development only: what the test page can learn about a game from its spec file in .dev/games (the same folder the dev game server
// is usually given). The game server has no endpoint for a game's definition, so the page reads the file itself, for the one fact it needs:
// how many players the game supports. Only the dev route reads this; a production build answers 404 for that route.
import { promises as fs } from "node:fs";
import path from "node:path";

export const DEV_GAMES_DIR = process.env.DEV_GAMES_DIR || path.join(process.cwd(), ".dev", "games");
/** A bare game id: no folders, no dots at the start. */
export const GAME_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export interface PlayerCount {
  min: number;
  max: number;
}

/**
 * The `playerCount:` block of a game spec (`min` and `max`, whole numbers, indented under it). Undefined when the spec has none or it does
 * not read as two numbers. A narrow reader on purpose: nothing else in the file is read.
 */
export function readPlayerCount(yamlText: string): PlayerCount | undefined {
  const lines = yamlText.split(/\r?\n/);
  const at = lines.findIndex((l) => /^\s*playerCount:\s*(#.*)?$/.test(l));
  if (at < 0) return undefined;
  const indent = (lines[at].match(/^\s*/) as RegExpMatchArray)[0].length;
  const found: Partial<PlayerCount> = {};
  for (let i = at + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === "" || line.trim().startsWith("#")) continue;
    if ((line.match(/^\s*/) as RegExpMatchArray)[0].length <= indent) break;
    const m = line.match(/^\s*(min|max):\s*(\d+)\s*(#.*)?$/);
    if (m) found[m[1] as "min" | "max"] = Number(m[2]);
  }
  if (found.min === undefined || found.max === undefined || found.min < 1 || found.max < found.min) return undefined;
  return { min: found.min, max: found.max };
}

/** The supported player count of a game in the folder, or undefined when its file is missing or says nothing usable. */
export async function playerCountOf(gameId: string, dir = DEV_GAMES_DIR): Promise<PlayerCount | undefined> {
  if (!GAME_ID.test(gameId)) return undefined;
  for (const ext of [".yaml", ".yml"]) {
    try {
      return readPlayerCount(await fs.readFile(path.join(dir, `${gameId}${ext}`), "utf8"));
    } catch {
      // try the next extension
    }
  }
  return undefined;
}
