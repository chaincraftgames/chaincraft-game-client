// The test page's choices that need no browser: which table layout a game gets, and which player counts to offer.
// Pure (no React, no file reads) so the rules are tested on their own.

import type { ConfigOutcome } from "./config";

/** "go-fish--3eee388" -> "go-fish": the game's id without its revision tag (two dashes and a hash). */
export function familyOf(gameId: string): string {
  return gameId.replace(/--[0-9a-f]{5,}$/i, "");
}

/** What the test page offers for the player count: the supported counts, or none to choose when the game fixes it. */
export function playerChoices(players: { min: number; max: number } | undefined, fallback = { min: 2, max: 4 }): { choices: number[]; fixed?: number } {
  const range = players ?? fallback;
  const choices: number[] = [];
  for (let n = range.min; n <= range.max && choices.length < 12; n++) choices.push(n);
  return choices.length === 1 ? { choices, fixed: choices[0] } : { choices };
}

export type LayoutChoice =
  | { kind: "local"; file: string }
  | { kind: "example"; file: string }
  | { kind: "automatic"; ignored?: boolean };

/**
 * One table layout per game, chosen in this order: a local one in .dev/configs named for the game (the game's id, or its id without the
 * revision tag, plus .json), else the game's example layout (public/examples/index.json), else the automatic layout.
 * `ignore` skips both and gives the automatic layout.
 */
export function chooseLayout(opts: { gameId: string; locals: readonly string[]; examples: Readonly<Record<string, string>>; ignore?: boolean }): LayoutChoice {
  if (opts.ignore) return { kind: "automatic", ignored: true };
  const names = [`${opts.gameId}.json`, `${familyOf(opts.gameId)}.json`];
  const local = names.find((n) => opts.locals.includes(n));
  if (local) return { kind: "local", file: local };
  const example = opts.examples[opts.gameId] ?? opts.examples[familyOf(opts.gameId)];
  if (example) return { kind: "example", file: example };
  return { kind: "automatic" };
}

/**
 * The line that says which layout is in use. `rejected` is why the client threw the chosen layout away (its notes from loading the config);
 * then the line says so, and that the automatic table is what is drawn, rather than naming a layout that is not in use.
 */
export function layoutLine(choice: LayoutChoice, rejected?: string): string {
  if (choice.kind === "local" || choice.kind === "example") {
    const what = choice.kind === "local" ? `your saved layout (${choice.file})` : `example layout (${choice.file})`;
    if (rejected) return `Layout: ${what} was NOT used: ${rejected} The automatic table is drawn instead.`;
    return `Layout: ${what}`;
  }
  return choice.ignored ? "Layout: automatic (saved layout ignored)" : "Layout: automatic";
}

/**
 * Why a chosen layout is NOT in use, read from loading its config: undefined when it is in use (or none was chosen), else the client's own
 * notes in one piece. A config that loads without a usable layout part, or does not load at all, is a layout that is not used.
 */
export function layoutRejection(outcome: ConfigOutcome): string | undefined {
  if (outcome.status === "none") {
    if (outcome.reason === "no-url") return undefined;
    return outcome.notes.join(" ") || "The server sent no config for it.";
  }
  if (outcome.config.layout) return undefined;
  return outcome.notes.join(" ") || "The config has no layout part.";
}

/** The `config` value of the launch URL for a choice, or undefined for the automatic layout. */
export function layoutUrl(choice: LayoutChoice, origin: string): string | undefined {
  if (choice.kind === "local") return `${origin}/api/dev/local-config/${encodeURIComponent(choice.file)}`;
  if (choice.kind === "example") return `${origin}/examples/${choice.file}`;
  return undefined;
}

/**
 * What a seat's page tells the page that embeds it (the test page): only whose turn it is, to the origin the launch's `return` names.
 * Nothing secret and nothing from the game state beyond that. The test page is the only reader (the launch contract defines no such
 * message), and it exists only outside a production build, so the seat page sends this only there (seatMessageOrigin).
 */
export const SEAT_MESSAGE = "chaincraft-seat";
export interface SeatMessage {
  type: typeof SEAT_MESSAGE;
  v: 1;
  player: string;
  /** This seat holds an action choice now. */
  turn: boolean;
  /** The match is over. */
  over: boolean;
}

/** The origin to send the seat message to, or undefined (send nothing): never in production, never unframed, only to the origin `return` names. */
export function seatMessageOrigin(returnUrl: string | undefined, framed: boolean, nodeEnv: string | undefined): string | undefined {
  if (nodeEnv === "production" || !framed || !returnUrl) return undefined;
  try {
    return new URL(returnUrl).origin;
  } catch {
    return undefined;
  }
}

export function parseSeatMessage(data: unknown): SeatMessage | undefined {
  if (!data || typeof data !== "object") return undefined;
  const d = data as Record<string, unknown>;
  if (d.type !== SEAT_MESSAGE || d.v !== 1 || typeof d.player !== "string" || typeof d.turn !== "boolean" || typeof d.over !== "boolean") return undefined;
  return { type: SEAT_MESSAGE, v: 1, player: d.player, turn: d.turn, over: d.over };
}
