// What a player needs to see, and what is bookkeeping. The automatic table shows the first and keeps the second behind the
// menu's "Details" switch (off by default; nothing is deleted). The client knows no game, so this works from how a value
// looks and what it is called, and a config can overrule any single value (`show: true` or `show: false` on the property in
// its display part). Where a value's purpose is unclear it is treated as technical.
//
// Three kinds of value, three rules:
//  - a PIECE's own values (the lines on a card): shown unless technical (see isTechnicalPieceValue);
//  - a PLAYER's values and the GAME's values: shown only when they read as a score or a resource a player spends or
//    counts (SCORE_WORDS) and are not a limit, a counter or an id;
//  - zones: see isDeckLike and the rules in generic-table.ts.

/** Words (as the last word of a property name) that mark a value a player counts or spends: a score, a life total, a resource. */
const SCORE_WORDS = new Set(["score", "scores", "points", "point", "life", "lives", "health", "hp", "mana", "energy", "gold", "coins", "money", "chips", "wins", "tricks", "books", "cards", "level", "pool"]);
/** Words (as the last word of a property name) that mark bookkeeping: an id, a position in a sequence, who holds it, a step counter. */
const BOOKKEEPING_WORDS = new Set(["id", "ids", "order", "slot", "seq", "sequence", "step", "index", "idx", "owner", "side", "seat", "player", "counter", "token", "tokens", "seed", "x", "y", "row", "col", "column"]);
/** A limit on another value (maxLife, energyCap): shown by the value it limits, if that is shown at all. */
const LIMIT_PREFIX = /^max[A-Z_]/;
const LIMIT_SUFFIX = /(?:Max|Cap|Limit|Maximum)$/;

/** The words of a camelCase, snake_case or kebab-case name, lower-cased. */
export function wordsOf(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_\-.]+/g, " ")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

const lastWord = (key: string) => wordsOf(key).at(-1) ?? "";

/** A property that limits a sibling property: `maxLife` beside `life`, `energyCap` beside `energy`. */
function isLimitOfSibling(key: string, siblings: readonly string[]): boolean {
  const lower = (s: string) => s.toLowerCase();
  const names = siblings.map(lower);
  if (LIMIT_PREFIX.test(key)) {
    const base = lower(key.replace(/^max[_-]?/i, ""));
    return names.includes(base);
  }
  if (LIMIT_SUFFIX.test(key)) {
    const base = lower(key.replace(/(?:Max|Cap|Limit|Maximum)$/, ""));
    return base !== "" && names.includes(base);
  }
  return false;
}

export interface PropertySpec {
  /** The config's say: true shows the value, false keeps it behind Details, whatever its name and value look like. */
  show?: boolean;
}

const idLike = (key: string) => /(^|[a-z0-9])Ids?$/.test(key) || /^id$/i.test(key) || /[_-]ids?$/i.test(key);

/** Whether a value on a piece (a line on a card) is bookkeeping. Flags are technical: a layout words them (pieceStatus). */
export function isTechnicalPieceValue(key: string, value: unknown, spec?: PropertySpec): boolean {
  if (spec?.show !== undefined) return !spec.show;
  if (typeof value === "boolean") return true;
  if (typeof value === "string" && value.trim() === "") return true;
  if (typeof value !== "string" && typeof value !== "number") return true;
  if (idLike(key)) return true;
  // An engine word run together ("dealDamage", "onEndDraw") is a code, not something written for a player.
  if (typeof value === "string" && /^[a-z]+[A-Z][A-Za-z0-9]*$/.test(value)) return true;
  return BOOKKEEPING_WORDS.has(lastWord(key));
}

/** Whether a player's or the game's value is left behind Details. `siblings` are the other property names beside it. */
export function isTechnicalStateValue(key: string, value: unknown, siblings: readonly string[], spec?: PropertySpec): boolean {
  if (spec?.show !== undefined) return !spec.show;
  if (typeof value !== "number") return true;
  if (idLike(key) || BOOKKEEPING_WORDS.has(lastWord(key))) return true;
  if (isLimitOfSibling(key, siblings)) return true;
  return !SCORE_WORDS.has(lastWord(key));
}

/** A hidden pile a player draws from reads as a deck (its count is worth showing); any other hidden pile is plumbing. */
export function isDeckLike(inventoryId: string, label?: string): boolean {
  const text = `${wordsOf(inventoryId).join(" ")} | ${(label ?? "").toLowerCase()}`;
  return /\bdeck\b|\bdraw ?pile\b|\bdrawpile\b|\bstock\b|\bpond\b|\btalon\b/.test(text);
}
