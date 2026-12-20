// Layout data for the play table: where the zones of a seat view appear. The layout is the "layout" part of a client config
// (docs/CONFIG_FORMAT.md), checked here (parseLayout).
//
// This file reads and checks layouts. Placing a seat view by a layout is
// src/lib/play/place.ts. Placement is layout, content is seat view: a layout
// never decides what is visible or what a piece is called.

import { validStandardCardFaceMap, type StandardCardFaces } from "./card-face";

export const LAYOUT_FORMAT = "chaincraft-play-layout/1";

export type LayoutOwner = "self" | "opponent" | "game";

export interface LayoutZone {
  inventory: string;
  owner: LayoutOwner;
  label?: string;
  /**
   * How the zone is drawn when the seat view gives only a count for it:
   * "text" (default) reads "hidden, N pieces"; "backs" draws N blank cells.
   * It changes nothing when the view holds the pieces or no count.
   */
  countOnly?: "text" | "backs";
  /** "square" draws the zone's pieces and backs as small square cells (dice) instead of 5:7 cards. */
  cells?: "square";
  /**
   * for a zone the view gives only as a count, also draw the pieces
   * of that owner the seat view does hold and lists in no inventory (pieces
   * the engine revealed to this seat), before the remaining backs. The view
   * decides what is there; nothing is fetched or inferred beyond it.
   */
  showRevealed?: boolean;
  /**
   * draw the zone's pieces as stacks, one stack per distinct value of this piece property (the four sevens of a
   * Go Fish book as one stack, stacks side by side). Membership is the game's: a piece is in the zone because the engine put
   * it there, and the layout only draws it. A piece whose view lacks the property is its own stack. Every piece in a stack
   * stays visible and selectable. Never inferred: without this key a zone's pieces are drawn individually.
   */
  groupBy?: string;
  /**
   * how a zone of face-down pieces is drawn: "stack" is one tight pile (the top card with the rest barely showing behind it, and
   * the count), "fan" is the cards spread side by side. Without it the zone is drawn as it always was; no zone is taken for a
   * draw pile because of its name. Only how the zone is drawn; what is in it is the seat view's.
   */
  pile?: "stack" | "fan";
  /**
   * draw this zone as a slim one-line bar while it holds nothing, instead of the card-sized dashed area. The zone's region stays the
   * whole drop target either way (its size does not change as a piece is lifted or targeted); only the empty zone's own drawing is
   * smaller. Without it an empty zone is drawn as it always was. Presentation only; it never decides what a zone holds.
   */
  slimEmpty?: boolean;
}

/** the per-player region's zone and count, both player-scoped inventories of the spec. */
export interface LayoutPlayers {
  zone: Omit<LayoutZone, "owner" | "label">;
  count?: { inventory: string; one: string; other: string };
}

/** one part of a value panel: fixed words, or a game property from the seat view. */
export interface LayoutValuePart {
  text?: string;
  property?: string;
  /** "face": draw a number as a die face; "player": a player id, marked "(you)" for the seat viewing. */
  as?: "face" | "player";
}

/** a value panel: game properties read from the seat view, in the layout's words. */
export interface LayoutValue {
  parts: LayoutValuePart[];
  /**
   * While this game property equals `equals`, the panel shows `text` instead of the parts.
   * `message`: also, highlighted, the latest game message this seat received whose text
   * contains `contains`, under `label` (the engine's own words, e.g. a round's result,
   * shown until the property changes again). No such message: only `text`.
   */
  empty?: LayoutValueEmpty | LayoutValueEmpty[];
}

/** One empty rule of a value panel: a list of rules, the first whose property matches wins. */
export interface LayoutValueEmpty {
  property: string;
  equals: string | number | boolean;
  text: string;
  message?: { contains: string; label: string };
}

/** one input of a table control, answered from the server's own option list. */
export interface LayoutControlInput {
  input: string;
  label: string;
  as?: "face";
}

/**
 * an action answered from a panel on the table (no piece to select):
 * its button words, and the inputs the engine asks after it, in order. Only
 * which buttons to draw: every option comes from the server's prompt or its
 * read-only query, and each answer is revalidated against the prompt issued.
 */
export interface LayoutPromptControl {
  action: string;
  label: string;
  inputs?: LayoutControlInput[];
}

/** One value on a stats row, read from the seat view; omitted when absent. */
export type LayoutStat =
  /** A player property, as "<label> <value>", or "<label> <value> of <of>" when `of` is present too. */
  | { property: string; of?: string; label?: string }
  /** How many pieces a player inventory holds, as "<label> <count>". */
  | { count: string; label?: string };

export interface LayoutStats {
  /** Whose values the row shows: the seat viewing, or each other seat (one row each). */
  owner: "self" | "opponent";
  items: LayoutStat[];
  /**
   * draw each row as a player portrait. Each key names the player
   * property the portrait reads from the seat view: `class` (shown with its
   * first letter capitalised and tinted by the appearance file's class colors),
   * `health` and `maxHealth` ("<health> / <maxHealth>"). The values still come
   * only from the seat view; an item for the same property is not repeated.
   */
  portrait?: LayoutPortrait;
}

export interface LayoutPortrait {
  class?: string;
  health?: string;
  maxHealth?: string;
}

/**
 * card-first play: one action a piece of this type starts on the
 * table. Only which gesture starts and ends it: the server's lists (read by
 * the query endpoint) decide every piece and target, and the engine still
 * asks for each answer.
 * - `from`: the seat's inventory the piece must be in.
 * - `place`: the action asks for nothing after the piece, and the seat's own
 *   zone of this inventory is the target to click (a creature onto the field).
 * - `recipient: "opponent"`: the action asks for nothing after the piece and
 *   its effect falls on the other player. The client honours it only with
 *   exactly two players; nothing is ever sent for the player.
 */
export interface LayoutTableAction {
  action: string;
  /** The words of the card-local confirm button for this action (default "Confirm <action>"). */
  confirmLabel?: string;
  from?: string;
  place?: string;
  recipient?: "opponent";
}

/** A region holds exactly one of `zones` (pieces) and `stats` (one line per player). */
export interface LayoutRegion {
  id: string;
  label: string;
  zones?: LayoutZone[];
  stats?: LayoutStats;
  /** a value panel (game properties in the layout's words). */
  value?: LayoutValue;
  /** the turn line and the layout's promptControls, drawn here. */
  controls?: true;
  /** the latest N game messages this seat received. */
  messages?: number;
  /** short fixed notes (known limitations), drawn collapsed. */
  notes?: string[];
  /**
   * one block per player in seat order (the seat view's player order):
   * the player's label, "(you)", whose turn it is, "out" when eliminated, a
   * piece count of `count`, and that player's own zone of `zone` drawn as a
   * zones region draws it (own pieces, revealed pieces, backs).
   */
  players?: LayoutPlayers;
  /**
   * Stats regions only: the id of a zones region this stats block
   * is drawn inside, beside its cells on a wide screen and directly above them
   * on a phone. When it names no region the table draws, the stats region is
   * drawn on its own as usual; it is never dropped or drawn twice.
   */
  attachTo?: string;
}

/** A short stat on a piece cell: "<short><value>", or "<short>" alone for a true boolean. */
export interface LayoutPieceStat {
  property: string;
  short: string;
}

export interface PlayLayout {
  format: typeof LAYOUT_FORMAT;
  gameId: string;
  regions: LayoutRegion[];
  /** Piece type id -> the property whose value titles that piece, when the view supplies it. */
  pieceTitle?: Record<string, string>;
  /** Piece type id -> the property shown on its own line under the title, only when the view supplies it. */
  pieceSubtitle?: Record<string, string>;
  /** Piece type id -> the short stats its cells show, in order. */
  pieceStats?: Record<string, LayoutPieceStat[]>;
  /**
   * Piece type id -> the action that plays a piece of that type, and the
   * seat's inventory it is played from (select-then-play). Only
   * which button to offer: the server's lists still decide what may be sent.
   */
  playActions?: Record<string, LayoutPlayAction>;
  /**
   * piece type id -> the actions a piece of that type starts on the
   * table (card-first). When present it replaces playActions for the table;
   * playActions stays for older clients.
   */
  tableActions?: Record<string, LayoutTableAction[]>;
  /**
   * piece type id -> the status labels its cells show, each read
   * from one piece property in the seat view, and which of them mute the
   * cell. The game's own meaning lives here; the client only draws it.
   */
  pieceStatus?: Record<string, LayoutPieceStatus>;
  /**
   * setup actions that confirm on a selected piece (a mulligan
   * swap): select a piece the server lists for the action, then the
   * card-local button. Only which action and input; the server decides.
   */
  setupActions?: LayoutSetupAction[];
  /** piece type id -> how a piece's seat-view faceValue is drawn: die pips or the number. */
  pieceFaces?: Record<string, "pips" | "number">;
  /**
   * `"readable"` keeps the readable table (the generic one drawn for a game with no layout)
   * and uses this file only for its presentation options (standardCardFace). Absent, the layout's own table is drawn, and a layout whose
   * `regions` is `[]` is, as before, a Board with no regions: every zone under "Other zones".
   */
  table?: "readable";
  /**
   * piece type id -> which visible properties hold a standard playing
   * card's rank and suit (and the rank or suit mapping its encoding needs). A piece of that type then draws as a
   * standard card face. Display only; without it, or for a piece the view cannot fully read, the plain card.
   */
  standardCardFace?: StandardCardFaces;
  /** actions answered from the controls region's panel. */
  promptControls?: LayoutPromptControl[];
  /** "collapsed" closes the Moves and Properties panels by default (the table's controls lead). */
  fallbackPanels?: "collapsed";
  /** "seat": players are named Player 1, 2, ... in seat order (the seat view's player order) wherever the table names them. */
  playerLabels?: "seat";
  /** how to play, in the game's own words, shown under Options > Rules. Paragraphs in order. */
  rules?: string[];
  /**
   * the inventory (of this seat's own zones) whose cell holds the seat's choices: the short answers to the server's prompt, a
   * selection's confirm and Cancel. Without it they go in the seat's own hand (a zone of this seat the other seats cannot read); with no such
   * zone they stay in the bar at the bottom of the screen. A phone always uses the bar. Only where the choices are drawn.
   */
  choicesZone?: string;
}

/** one status label, shown while `property` is exactly true. */
export interface LayoutStatusLabel {
  property: string;
  text: string;
  /**
   * A number property shown after the text while the view carries it above 0:
   * "<text>, <n> <one>" for 1, "<text>, <n> <other>" otherwise.
   */
  count?: { property: string; one: string; other: string };
}

/** a piece type's status labels, in display order, and when its cell is muted. */
export interface LayoutPieceStatus {
  labels: LayoutStatusLabel[];
  /**
   * The cell is muted while any of `when` (piece properties) is exactly true.
   * `meaning` says what muted means in this game; it is read out to screen
   * readers. Without `muted`, nothing mutes.
   */
  muted?: { when: string[]; meaning?: string };
}

/**
 * a setup action confirmed on a selected piece. `action` is the
 * action id, `input` the id of its piece input, `from` the seat's inventory
 * the piece must be in, `label` the confirm button's words.
 */
export interface LayoutSetupAction {
  action: string;
  input: string;
  from?: string;
  label: string;
}

/** The action a selected piece's Play sends, offered only from `from` (an inventory of the seat). */
export interface LayoutPlayAction {
  action: string;
  from?: string;
}

const isString = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const optString = (v: unknown) => v === undefined || isString(v);

function validZone(zone: unknown): boolean {
  if (!isRecord(zone)) return false;
  const owners: LayoutOwner[] = ["self", "opponent", "game"];
  return (
    isString(zone.inventory) &&
    owners.includes(zone.owner as LayoutOwner) &&
    optString(zone.label) &&
    (zone.countOnly === undefined || zone.countOnly === "text" || zone.countOnly === "backs") &&
    (zone.cells === undefined || zone.cells === "square") &&
    (zone.showRevealed === undefined || typeof zone.showRevealed === "boolean") &&
    (zone.groupBy === undefined || (typeof zone.groupBy === "string" && zone.groupBy.trim() !== "")) &&
    (zone.pile === undefined || zone.pile === "stack" || zone.pile === "fan") &&
    (zone.slimEmpty === undefined || typeof zone.slimEmpty === "boolean")
  );
}

function validStat(item: unknown): boolean {
  if (!isRecord(item) || !optString(item.label)) return false;
  if (isString(item.property)) return item.count === undefined && optString(item.of);
  return isString(item.count) && item.property === undefined && item.of === undefined;
}

function validPortrait(portrait: unknown): boolean {
  return portrait === undefined || (isRecord(portrait) && optString(portrait.class) && optString(portrait.health) && optString(portrait.maxHealth));
}

function validStats(stats: unknown): boolean {
  return (
    isRecord(stats) &&
    (stats.owner === "self" || stats.owner === "opponent") &&
    Array.isArray(stats.items) &&
    stats.items.every(validStat) &&
    validPortrait(stats.portrait)
  );
}

function validTableAction(entry: unknown): boolean {
  return (
    isRecord(entry) &&
    isString(entry.action) &&
    optString(entry.confirmLabel) &&
    optString(entry.from) &&
    optString(entry.place) &&
    (entry.recipient === undefined || entry.recipient === "opponent") &&
    !(entry.place !== undefined && entry.recipient !== undefined)
  );
}

function validStatusLabel(entry: unknown): boolean {
  if (!isRecord(entry) || !isString(entry.property) || !isString(entry.text)) return false;
  const c = entry.count;
  return c === undefined || (isRecord(c) && isString(c.property) && isString(c.one) && isString(c.other));
}

function validPieceStatus(entry: unknown): boolean {
  if (!isRecord(entry) || !Array.isArray(entry.labels) || !entry.labels.every(validStatusLabel)) return false;
  const m = entry.muted;
  return m === undefined || (isRecord(m) && Array.isArray(m.when) && m.when.every(isString) && optString(m.meaning));
}

function validSetupAction(entry: unknown): boolean {
  return isRecord(entry) && isString(entry.action) && isString(entry.input) && optString(entry.from) && isString(entry.label);
}

const isScalar = (v: unknown) => typeof v === "string" || typeof v === "number" || typeof v === "boolean";

function validValue(value: unknown): boolean {
  if (!isRecord(value) || !Array.isArray(value.parts) || value.parts.length === 0) return false;
  const partOk = (p: unknown) =>
    isRecord(p) &&
    (isString(p.text) !== isString(p.property)) &&
    (p.text === undefined || isString(p.text)) &&
    (p.as === undefined || ((p.as === "face" || p.as === "player") && isString(p.property)));
  const emptyOk = (e: unknown) => {
    const m = isRecord(e) ? e.message : undefined;
    return isRecord(e) && isString(e.property) && isScalar(e.equals) && isString(e.text) && (m === undefined || (isRecord(m) && isString(m.contains) && isString(m.label)));
  };
  const e = value.empty;
  return value.parts.every(partOk) && (e === undefined || (Array.isArray(e) ? e.length > 0 && e.every(emptyOk) : emptyOk(e)));
}

function validPromptControl(c: unknown): boolean {
  if (!isRecord(c) || !isString(c.action) || !isString(c.label)) return false;
  return (
    c.inputs === undefined ||
    (Array.isArray(c.inputs) &&
      c.inputs.every((i) => isRecord(i) && isString(i.input) && isString(i.label) && (i.as === undefined || i.as === "face")))
  );
}

function validPlayers(p: unknown): boolean {
  if (!isRecord(p) || !isRecord(p.zone)) return false;
  if (!validZone({ ...p.zone, owner: "self" }) || "owner" in p.zone || "label" in p.zone) return false;
  const c = p.count;
  return c === undefined || (isRecord(c) && isString(c.inventory) && isString(c.one) && isString(c.other));
}

/** The kinds a region may hold, exactly one each. */
const REGION_KINDS = ["zones", "stats", "value", "controls", "messages", "notes", "players"] as const;

/** Returns the layout if its shape is valid, otherwise null (the caller falls back). */
export function parseLayout(raw: unknown): PlayLayout | null {
  const checked = checkLayout(raw);
  return checked.ok ? checked.layout : null;
}

/**
 * The same check as parseLayout, with the first problem found named in words (for the test page, which must say why a layout was not
 * used). The layout is accepted or rejected as a whole; the reason is only for reading.
 */
export function checkLayout(raw: unknown): { ok: true; layout: PlayLayout } | { ok: false; reason: string } {
  const no = (reason: string) => ({ ok: false as const, reason });
  if (!isRecord(raw)) return no("it is not a JSON object");
  const r = raw;
  if (r.format !== LAYOUT_FORMAT) return no(`its format is not "${LAYOUT_FORMAT}"`);
  if (!isString(r.gameId)) return no('it has no "gameId" (a non-empty string)');
  if (!Array.isArray(r.regions)) return no('it has no "regions" list');
  const ids = new Set<string>();
  for (const g of r.regions as unknown[]) {
    if (!isRecord(g) || !isString(g.id) || !isString(g.label)) return no('a region lacks its "id" or "label"');
    const at = `region "${g.id}"`;
    if (ids.has(g.id)) return no(`${at}: the id is used twice`);
    ids.add(g.id);
    if (REGION_KINDS.filter((k) => g[k] !== undefined).length !== 1) return no(`${at}: it must have exactly one of ${REGION_KINDS.join(", ")}`);
    if (g.value !== undefined && !validValue(g.value)) return no(`${at}: "value" is not valid`);
    if (g.controls !== undefined && g.controls !== true) return no(`${at}: "controls" must be true`);
    if (g.messages !== undefined && !(Number.isInteger(g.messages) && (g.messages as number) >= 1 && (g.messages as number) <= 20)) return no(`${at}: "messages" must be a whole number from 1 to 20`);
    if (g.notes !== undefined && !(Array.isArray(g.notes) && g.notes.length > 0 && g.notes.every(isString))) return no(`${at}: "notes" must be a non-empty list of text`);
    if (g.players !== undefined && !validPlayers(g.players)) return no(`${at}: "players" is not valid`);
    if (g.zones !== undefined && !(Array.isArray(g.zones) && g.zones.every(validZone))) return no(`${at}: a zone is not valid`);
    if (g.stats !== undefined && !validStats(g.stats)) return no(`${at}: "stats" is not valid`);
    if (g.attachTo !== undefined && (g.stats === undefined || !isString(g.attachTo) || g.attachTo === g.id)) return no(`${at}: "attachTo" is only for a stats region and cannot name itself`);
  }
  if (r.pieceTitle !== undefined) {
    if (!isRecord(r.pieceTitle) || !Object.values(r.pieceTitle).every(isString)) return no('"pieceTitle" is not valid');
  }
  if (r.pieceSubtitle !== undefined) {
    if (!isRecord(r.pieceSubtitle) || !Object.values(r.pieceSubtitle).every(isString)) return no('"pieceSubtitle" is not valid');
  }
  if (r.pieceStats !== undefined) {
    if (!isRecord(r.pieceStats)) return no('"pieceStats" is not valid');
    for (const list of Object.values(r.pieceStats)) {
      if (!Array.isArray(list)) return no('"pieceStats" is not valid');
      if (!list.every((s) => isRecord(s) && isString(s.property) && isString(s.short))) return no('"pieceStats" is not valid');
    }
  }
  if (r.playActions !== undefined) {
    if (!isRecord(r.playActions)) return no('"playActions" is not valid');
    if (!Object.values(r.playActions).every((p) => isRecord(p) && isString(p.action) && optString(p.from))) return no('"playActions" is not valid');
  }
  if (r.tableActions !== undefined) {
    if (!isRecord(r.tableActions)) return no('"tableActions" is not valid');
    if (!Object.values(r.tableActions).every((list) => Array.isArray(list) && list.every(validTableAction))) return no('"tableActions" is not valid');
  }
  if (r.pieceStatus !== undefined) {
    if (!isRecord(r.pieceStatus) || !Object.values(r.pieceStatus).every(validPieceStatus)) return no('"pieceStatus" is not valid');
  }
  if (r.setupActions !== undefined) {
    if (!Array.isArray(r.setupActions) || !r.setupActions.every(validSetupAction)) return no('"setupActions" is not valid');
  }
  if (r.pieceFaces !== undefined) {
    if (!isRecord(r.pieceFaces) || !Object.values(r.pieceFaces).every((v) => v === "pips" || v === "number")) return no('"pieceFaces" is not valid');
  }
  if (r.table !== undefined && r.table !== "readable") return no('"table" can only be "readable"');
  if (r.standardCardFace !== undefined) {
    if (!isRecord(r.standardCardFace) || !Object.values(r.standardCardFace).every(validStandardCardFaceMap)) return no('"standardCardFace" is not valid');
  }
  if (r.promptControls !== undefined) {
    if (!Array.isArray(r.promptControls) || !r.promptControls.every(validPromptControl)) return no('"promptControls" is not valid');
    const actions = r.promptControls.map((c) => (c as LayoutPromptControl).action);
    if (new Set(actions).size !== actions.length) return no('"promptControls" names an action twice');
  }
  if (r.fallbackPanels !== undefined && r.fallbackPanels !== "collapsed") return no('"fallbackPanels" can only be "collapsed"');
  if (r.playerLabels !== undefined && r.playerLabels !== "seat") return no('"playerLabels" can only be "seat"');
  if (r.choicesZone !== undefined && !isString(r.choicesZone)) return no('"choicesZone" must be text');
  if (r.rules !== undefined && !(Array.isArray(r.rules) && r.rules.length > 0 && r.rules.every(isString))) return no('"rules" must be a non-empty list of text');
  return { ok: true, layout: raw as unknown as PlayLayout };
}

/**
 * the layout the Board draws, or null when the readable table is drawn instead. Only `"table": "readable"` selects the
 * readable table for a layout; a layout without that key is drawn as a Board, however few regions it has (`regions: []` included).
 */
export function boardLayoutOf(layout: PlayLayout | null | undefined): PlayLayout | null {
  return layout && layout.table !== "readable" ? layout : null;
}
