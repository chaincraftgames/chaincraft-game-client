// Direct board moves on a declared grid. Pure; the React hook (use-grid-move.ts) and the board's cells only draw it.
//
// When this seat's open prompt is a piece choice whose every option is a cell of ONE visible grid, picking one of those pieces up asks
// the engine, read-only (POST /sessions/:id/query, one request, nothing applied), what the NEXT input would list for that piece. Only
// when that answer is itself a piece choice on the same grid, every option a cell of it, are those cells lit as places to drop. A drop
// on a lit cell (or a tap on it after tapping the piece) is the one confirmation: ONE all-or-nothing prompt-response frame carrying
// the two answers [piece, cell]. Anything else (a drop elsewhere, Escape, tapping the picked piece again, a prompt of any other
// shape, a failed or odd query answer) sends nothing and leaves today's controls (the pinned confirm, Moves) exactly as they were.
//
// Nothing here knows a game, a name, an owner or a layout, and nothing here judges legality: the cells are the engine's own list, and the
// engine re-checks the pair when the frame arrives (a pair it rejects changes nothing).

import { isConcealed } from "@/lib/play/generic-table";
import { cellMapOf } from "@/lib/play/declared-grid";
import type { GridAnswers, GridDecls } from "@/lib/play/grid-decl";
import type { GridModel } from "@/lib/play/grid";
import { placeZones } from "@/lib/play/place";
import type { QueryOutcome } from "@/lib/play/query";
import { MAX_QUERIES } from "@chaincraftgames/protocol";
import type { QueryResult } from "@chaincraftgames/protocol";
import type { IssuedPrompt, ProjectedState } from "@chaincraftgames/protocol";
import type { PromptAnswer } from "@/lib/play/transport";
import { canonicalJson } from "@/lib/play/view-hash";

export interface GridScope {
  /** The grid inventory both choices are cells of. */
  inventory: string;
  /** Piece id -> the cell key it sits in, for every piece of that grid. */
  cellOf: ReadonlyMap<string, string>;
  /** The pieces this seat's open prompt offers (all are cells of the grid). */
  offered: ReadonlySet<string>;
  promptId: number;
  /**
   * the open prompt asks for a position on this grid (input kind inventory-position) and these are its options, each a cell key of
   * the grid as the view sends it ("<row>:<col>"). They are lit at once; a tap or drop on one sends that key, the same value the Moves button sends.
   */
  positions?: ReadonlySet<string>;
  /**
   * the open prompt is a piece choice for pieces held off this grid (a reserve, a hand), and the engine's read-only answer for its
   * first option said the next input is a position on this grid. Picking one of the offered pieces asks the engine where that piece may go.
   */
  toPosition?: true;
  /**
   * a grid the creator declared in Arrange. Its cells are tiles (a game inventory's own pieces) with other pieces drawn on them, and
   * the open prompt is either an action choice (any readable piece may be picked up; the engine says which action takes it) or a piece choice
   * (only the pieces it lists). Absent for a grid the engine sent as a grid.
   */
  declared?: {
    /** The action ids of the open action choice; absent when the prompt is already a piece choice. */
    actions?: string[];
    pickable: (id: string) => boolean;
    /**
     * the creator said which inputs of an action answer the column and the row (by input id). Picking a piece up then asks the engine
     * which (column, row) pairs it would take, and lights those cells of the grid named here; a drop on one sends the whole answer in one frame.
     */
    answers?: { map: GridAnswers; cells: ReadonlySet<string> };
  };
}

/** Most actions one preview asks about (two read-only questions each, 32 in a request at most). */
const MAX_ACTIONS = 16;

/**
 * the scope on a declared grid (see GridScope.declared), or undefined. The prompt must be this seat's own, with a prompt id, and be
 * an action choice or a piece choice with a list of ids; anything else (a number, a player, a flag) keeps its existing controls.
 */
export function declaredMoveScope(view: ProjectedState | undefined, seat: string | undefined, prompt: IssuedPrompt | undefined, models: ReadonlyMap<string, GridModel> | undefined, decls?: GridDecls): GridScope | undefined {
  if (!view || !seat || !prompt || prompt.awaiting !== seat || prompt.promptId === undefined || !models || models.size === 0) return undefined;
  const cellOf = new Map<string, string>();
  const tiles = new Set<string>();
  for (const m of models.values()) {
    for (const [id, key] of cellMapOf(m)) cellOf.set(id, key);
    for (const c of m.cells.flat()) if (c?.pieceId) tiles.add(c.pieceId);
  }
  const base = { inventory: [...models.keys()][0], cellOf, offered: new Set<string>(), promptId: prompt.promptId };
  // the first declared grid that names its answer inputs (and has a board to light).
  const withAnswers = [...models.entries()].find(([inv]) => !!decls?.[inv]?.answers);
  const answers = withAnswers ? { map: decls![withAnswers[0]].answers!, cells: new Set(withAnswers[1].cells.flat().filter((c): c is NonNullable<typeof c> => !!c).map((c) => c.key)) } : undefined;
  const type = prompt.input?.type as { kind?: string; actions?: unknown } | undefined;
  if (type?.kind === "action-select") {
    const actions = Array.isArray(type.actions) ? type.actions.filter((a): a is string => typeof a === "string") : [];
    if (actions.length === 0 || actions.length > MAX_ACTIONS) return undefined;
    return { ...base, declared: { actions, pickable: (id) => !!view.gamepieces?.[id] && !isConcealed(view.gamepieces[id]) && !tiles.has(id), ...(answers ? { answers } : {}) } };
  }
  const options = prompt.options;
  if (type?.kind === "gamepiece-select" && Array.isArray(options) && options.length > 0 && options.every((o): o is string => typeof o === "string")) {
    const listed = new Set(options);
    return { ...base, offered: listed, declared: { pickable: (id) => listed.has(id), ...(answers ? { answers } : {}) } };
  }
  return undefined;
}

/**
 * The grid this seat's open prompt is about, or undefined. Eligible only when the prompt is this seat's own gamepiece-select, names an
 * inventory, that inventory is a visible grid in this seat's view, and EVERY option is a piece in one of its cells. Any other shape
 * (a hand of cards, a pile, a number, players, pieces spread over two inventories) keeps its existing controls.
 */
export function gridMoveScope(view: ProjectedState | undefined, seat: string | undefined, prompt: IssuedPrompt | undefined): GridScope | undefined {
  if (!view || !seat || !prompt || prompt.awaiting !== seat || prompt.promptId === undefined) return undefined;
  const type = prompt.input?.type as { kind?: string; inventory?: unknown } | undefined;
  if (type?.kind !== "gamepiece-select" || typeof type.inventory !== "string") return undefined;
  const options = prompt.options;
  if (!Array.isArray(options) || options.length === 0 || !options.every((o): o is string => typeof o === "string")) return undefined;
  const cellOf = new Map<string, string>();
  for (const z of placeZones(view, seat)) {
    if (z.inventory !== type.inventory || "redacted" in z.data || z.data.structure !== "grid") continue;
    for (const [key, id] of Object.entries(z.data.cells ?? {})) if (id !== null) cellOf.set(id, key);
  }
  if (cellOf.size === 0 || !options.every((o) => cellOf.has(o))) return undefined;
  return { inventory: type.inventory, cellOf, offered: new Set(options), promptId: prompt.promptId };
}

/**
 * the grids this seat's view sends as grids, each inventory with its cell keys and the pieces on it. An inventory that appears as
 * more than one grid (one per player) is left out: which of them a position means is not something the table can tell.
 */
export function visibleGrids(view: ProjectedState, seat: string): Map<string, { keys: Set<string>; pieces: Set<string> }> {
  const out = new Map<string, { keys: Set<string>; pieces: Set<string> }>();
  const seen = new Map<string, number>();
  for (const z of placeZones(view, seat)) {
    if ("redacted" in z.data || z.data.structure !== "grid") continue;
    seen.set(z.inventory, (seen.get(z.inventory) ?? 0) + 1);
    const cells = Object.entries(z.data.cells ?? {});
    out.set(z.inventory, { keys: new Set(cells.map(([k]) => k)), pieces: new Set(cells.map(([, id]) => id).filter((id): id is string => id !== null)) });
  }
  for (const [inv, n] of seen) if (n > 1) out.delete(inv);
  return out;
}

const ownPrompt = (view: ProjectedState | undefined, seat: string | undefined, prompt: IssuedPrompt | undefined): prompt is IssuedPrompt & { promptId: number } =>
  !!view && !!seat && !!prompt && prompt.awaiting === seat && prompt.promptId !== undefined;
const stringOptions = (prompt: IssuedPrompt): string[] | undefined => {
  const o = prompt.options;
  return Array.isArray(o) && o.length > 0 && o.every((x): x is string => typeof x === "string") ? (o as string[]) : undefined;
};

/**
 * the scope of an open position choice: this seat's own inventory-position prompt on a grid the view draws, every option one of that
 * grid's cell keys. Anything else (an option that is not a cell of it, a grid the seat cannot see) keeps the Moves buttons only.
 */
export function positionScope(view: ProjectedState | undefined, seat: string | undefined, prompt: IssuedPrompt | undefined): GridScope | undefined {
  if (!ownPrompt(view, seat, prompt)) return undefined;
  const type = prompt.input?.type as { kind?: string; inventory?: unknown } | undefined;
  if (type?.kind !== "inventory-position" || typeof type.inventory !== "string") return undefined;
  const options = stringOptions(prompt);
  const grid = visibleGrids(view!, seat!).get(type.inventory);
  if (!options || !grid || !options.every((o) => grid.keys.has(o))) return undefined;
  return { inventory: type.inventory, cellOf: new Map(), offered: new Set(), promptId: prompt.promptId, positions: new Set(options) };
}

/**
 * a piece choice that MAY be the first half of a placement: this seat's own gamepiece-select whose options are pieces the view holds,
 * none of them on a grid, while the view draws exactly one grid. Whether it is a placement is the engine's to say (see positionProbe): this is
 * only the question to ask it, never a scope by itself.
 */
export function positionCandidate(view: ProjectedState | undefined, seat: string | undefined, prompt: IssuedPrompt | undefined): { inventory: string; keys: ReadonlySet<string>; options: string[]; promptId: number } | undefined {
  if (!ownPrompt(view, seat, prompt)) return undefined;
  const type = prompt.input?.type as { kind?: string } | undefined;
  if (type?.kind !== "gamepiece-select") return undefined;
  const options = stringOptions(prompt);
  const grids = visibleGrids(view!, seat!);
  if (!options || grids.size !== 1) return undefined;
  const [inventory, grid] = [...grids][0];
  if (options.some((o) => grid.pieces.has(o) || !view!.gamepieces?.[o])) return undefined;
  return { inventory, keys: grid.keys, options, promptId: prompt.promptId };
}

/** the engine's answer for "the next input after this piece", read as a position choice on the candidate's grid, or undefined. */
export function readPositionNext(grid: { inventory: string; keys: ReadonlySet<string> }, out: QueryOutcome): { options: string[]; inputId: string; label?: string } | undefined {
  if (!out.ok || out.results.length !== 1) return undefined;
  const r = out.results[0];
  const type = r.kind === "next" ? (r.input.type as { kind?: string; inventory?: unknown }) : undefined;
  if (r.kind !== "next" || type?.kind !== "inventory-position" || type.inventory !== grid.inventory) return undefined;
  const o = r.options;
  if (!Array.isArray(o) || o.length === 0 || !o.every((x): x is string => typeof x === "string" && grid.keys.has(x))) return undefined;
  return { options: o as string[], inputId: r.input.id, ...(r.input.label ? { label: r.input.label } : {}) };
}

/** the scope a candidate becomes once the engine said its next input is a position on that grid (positionProbe). */
export function toPositionScope(c: NonNullable<ReturnType<typeof positionCandidate>>): GridScope {
  return { inventory: c.inventory, cellOf: new Map([...c.keys].map((k) => [k, k])), offered: new Set(c.options), promptId: c.promptId, toPosition: true };
}

export interface Preview {
  /** The pieces (cells) the engine says the next choice may be. */
  toIds: ReadonlySet<string>;
  /** The engine's own words for that choice. */
  label?: string;
  inputId: string;
  /** what each lit piece answers, and the engine's words for each distinct choice. */
  choices?: ReadonlyMap<string, Choice>;
  /** the choice the drop picked, set on the copy handed to `send`. */
  chosen?: Choice;
  notes?: { action?: string; label?: string }[];
  /** the lit cells are positions (cell keys) answering an inventory-position input. */
  position?: true;
}

/** one way the picked piece may continue: the answers before it (the action), and the engine's own list and words for the place. */
export interface Choice {
  prefix: PromptAnswer[];
  action?: string;
  options: string[];
  inputId: string;
  label?: string;
  /** The piece input's own list, when it was asked before the piece (an action choice). */
  piece?: { inputId: string; label?: string; offered: string[] };
  /** the choice is a (column, row) pair, answered as two numbers (the cell is its key on the grid), with the engine's own words for each input. */
  answer?: { cell: string; column: number; row: number; columnInput: NumberInput; rowInput: NumberInput };
}
interface NumberInput {
  inputId: string;
  label?: string;
  offered: string[];
}

/** The answer that chooses an action at an action choice (the same value the Moves buttons send). */
const act = (actionId: string): PromptAnswer => ({ kind: "act", actionId });

/** The sequences one preview asks the engine, read-only: for an action choice, each action's piece list and the same with the piece picked. */
export function previewSequences(scope: GridScope, picked: string): PromptAnswer[][] {
  const actions = scope.declared?.actions;
  return actions ? actions.flatMap((a) => [[act(a)], [act(a), picked]]) : [[picked]];
}

const pieceChoice = (r: QueryOutcome extends infer O ? (O extends { ok: true; results: (infer R)[] } ? R : never) : never) => (r.kind === "next" && r.input.type.kind === "gamepiece-select" ? r : undefined);

/**
 * what the engine's answers say about where the picked piece may go on a declared grid. Each action that takes the piece and then
 * asks for a piece on a cell (a tile, or a piece standing on one) is a choice; a cell is lit only when exactly one piece-and-choice lands on it.
 * Anything else (a refused piece, a completed action, a choice that is not a cell) lights nothing.
 */
export function readDeclaredPreview(scope: GridScope, picked: string, out: QueryOutcome): Preview | undefined {
  const found = declaredChoices(scope, picked, out);
  return found ? litPreview(scope, found) : undefined;
}

/** The choices of the first round of questions (see previewSequences) that continue to a piece on a cell. Undefined when the answers do not fit the questions. */
function declaredChoices(scope: GridScope, picked: string, out: QueryOutcome): Choice[] | undefined {
  if (!out.ok || out.results.length !== previewSequences(scope, picked).length) return undefined;
  const actions = scope.declared?.actions;
  const found: Choice[] = [];
  const steps = actions ? actions.map((a, k) => ({ a, first: out.results[2 * k], then: out.results[2 * k + 1] })) : [{ a: undefined, first: undefined, then: out.results[0] }];
  for (const { a, first, then } of steps) {
    const next = pieceChoice(then);
    if (!next || !Array.isArray(next.options) || next.options.length === 0 || !next.options.every((o): o is string => typeof o === "string" && scope.cellOf.has(o))) continue;
    const piece = pieceOf(a, picked, first);
    if (a !== undefined && !piece) continue;
    found.push({ prefix: a === undefined ? [] : [act(a)], ...(a === undefined ? {} : { action: a }), options: next.options as string[], inputId: next.input.id, ...(next.input.label ? { label: next.input.label } : {}), ...(piece ? { piece } : {}) });
  }
  return found;
}

/** The piece input's own list at an action choice, when it lists the picked piece. */
function pieceOf(a: string | undefined, picked: string, first: QueryResult | undefined): Choice["piece"] | undefined {
  if (a === undefined) return undefined;
  const f = first && pieceChoice(first);
  if (!f || !Array.isArray(f.options) || !f.options.includes(picked)) return undefined;
  return { inputId: f.input.id, ...(f.input.label ? { label: f.input.label } : {}), offered: f.options.map((o) => canonicalJson(o)).sort() };
}

/** One answer per cell: a cell two choices (or two pieces of one) reach is not lit, so a drop on it can never mean two things. */
function litPreview(scope: GridScope, found: Choice[]): Preview | undefined {
  const byCell = new Map<string, { target: string; choice: Choice }[]>();
  const add = (cell: string, target: string, choice: Choice) => (byCell.get(cell) ?? byCell.set(cell, []).get(cell)!).push({ target, choice });
  for (const c of found) {
    if (c.answer) add(c.answer.cell, c.answer.cell, c);
    else for (const id of c.options) add(scope.cellOf.get(id)!, id, c);
  }
  const choices = new Map<string, Choice>();
  for (const list of byCell.values()) if (list.length === 1) choices.set(list[0].target, list[0].choice);
  if (choices.size === 0) return undefined;
  const used = [...new Set(choices.values())];
  const first = used[0];
  return { toIds: new Set(choices.keys()), inputId: first.inputId, ...(first.label ? { label: first.label } : {}), choices, notes: [...new Map(used.map((c) => [`${c.action ?? ""}|${c.label ?? ""}`, { ...(c.action ? { action: c.action } : {}), ...(c.label ? { label: c.label } : {}) }])).values()] };
}

/** Whole numbers an input would take: the engine's own list, else its min..max range when that is small. Undefined when neither is usable. */
function numbersOf(r: QueryResult): number[] | undefined {
  if (r.kind !== "next") return undefined;
  const o = r.options;
  if (Array.isArray(o)) return o.every((n): n is number => typeof n === "number" && Number.isFinite(n)) ? (o as number[]) : undefined;
  const t = r.input.type as { min?: unknown; max?: unknown; integer?: unknown };
  if (typeof t.min === "number" && typeof t.max === "number" && Number.isInteger(t.min) && Number.isInteger(t.max) && t.max - t.min < MAX_QUERIES) return Array.from({ length: t.max - t.min + 1 }, (_, i) => (t.min as number) + i);
  return undefined;
}

/** The engine's own words for the two inputs a (column, row) pair answers, as one phrase for the strip. */
const pairLabel = (column?: string, row?: string) => [column, row].filter(Boolean).join(", ");

/** Most read-only requests one pickup may make for the (column, row) pairs: three calls of up to 32 sequences. */
const MAX_PAIR_CALLS = 3;

/**
 * the whole preview of a pickup on a grid whose action names its column and row inputs. Round one is the usual one (each action's
 * piece list and the same with the piece picked). Where an action maps its inputs and takes the piece, the engine's next input must be the column;
 * round two asks, for each column it listed, what the row input would list. A pair is a choice only when both answers are the engine's own lists
 * and the cell exists on the board. Nothing here checks a rule: the engine's lists are the only source of legal squares.
 */
export async function previewAnswers(scope: GridScope, picked: string, many: (sequences: PromptAnswer[][]) => Promise<QueryOutcome>): Promise<Preview | undefined> {
  const answers = scope.declared?.answers;
  if (!answers) return undefined;
  const first = await many(previewSequences(scope, picked));
  if (!first.ok || first.results.length !== previewSequences(scope, picked).length) return undefined;
  const actions = scope.declared?.actions;
  const found: Choice[] = declaredChoices(scope, picked, first) ?? [];
  type Open = { a: string | undefined; prefix: PromptAnswer[]; piece?: Choice["piece"]; column: NumberInput; columns: number[]; row: string };
  const open: Open[] = [];
  const steps = actions ? actions.map((a, k) => ({ a, first: first.results[2 * k], then: first.results[2 * k + 1] })) : [{ a: undefined, first: undefined, then: first.results[0] }];
  for (const { a, first: f, then } of steps) {
    const m = (a !== undefined ? answers.map[a] : undefined) ?? answers.map["*"];
    if (!m || !then || then.kind !== "next" || then.input.id !== m.column) continue;
    const piece = pieceOf(a, picked, f);
    if (a !== undefined && !piece) continue;
    const columns = numbersOf(then);
    if (!columns || columns.length === 0) continue;
    open.push({ a, prefix: a === undefined ? [] : [act(a)], piece, column: { inputId: then.input.id, ...(then.input.label ? { label: then.input.label } : {}), offered: columns.map((c) => canonicalJson(c)).sort() }, columns, row: m.row });
  }
  const asks = open.flatMap((o) => o.columns.map((c) => ({ o, c, seq: [...o.prefix, picked, c] as PromptAnswer[] })));
  if (asks.length > MAX_PAIR_CALLS * MAX_QUERIES) return undefined;
  const chunks: (typeof asks)[] = [];
  for (let i = 0; i < asks.length; i += MAX_QUERIES) chunks.push(asks.slice(i, i + MAX_QUERIES));
  const outs = await Promise.all(chunks.map((ch) => many(ch.map((x) => x.seq))));
  for (let k = 0; k < chunks.length; k++) {
    const out = outs[k];
    if (!out.ok || out.results.length !== chunks[k].length) return undefined;
    chunks[k].forEach(({ o, c }, i) => {
      const r = out.results[i];
      if (r.kind !== "next" || r.input.id !== o.row) return;
      const rows = numbersOf(r);
      if (!rows) return;
      const rowInput: NumberInput = { inputId: r.input.id, ...(r.input.label ? { label: r.input.label } : {}), offered: rows.map((n) => canonicalJson(n)).sort() };
      for (const row of rows) {
        const cell = `${row}:${c}`;
        if (!answers.cells.has(cell)) continue;
        found.push({ prefix: o.prefix, ...(o.a === undefined ? {} : { action: o.a }), options: [], inputId: o.column.inputId, ...(pairLabel(o.column.label, rowInput.label) ? { label: pairLabel(o.column.label, rowInput.label) } : {}), ...(o.piece ? { piece: o.piece } : {}), answer: { cell, column: c, row, columnInput: o.column, rowInput } });
      }
    });
  }
  return litPreview(scope, found);
}

/**
 * the one line the strip shows while a picked piece has lit cells on a declared grid: each choice's action label and the engine's
 * own words for it, "Move a unit: Tile to move to", the engine's list only (nothing of ours).
 */
export function declaredNote(preview: Preview, actionLabel: (id: string) => string): string | undefined {
  const lines = (preview.notes ?? []).map((n) => [n.action ? actionLabel(n.action) : undefined, n.label].filter(Boolean).join(": ")).filter(Boolean);
  return lines.length > 0 ? lines.join(" · ") : undefined;
}

/**
 * The engine's answer to "what would the next input list after this piece": a destination preview only when it is exactly one `next`
 * result that is a piece choice on the SAME grid with a non-empty list of cells of it. Anything else (a completed action, a boundary, an
 * illegal answer, a choice on another inventory or of another kind, a piece that is not a cell) is not a preview.
 */
export function readPreview(scope: GridScope, out: QueryOutcome): Preview | undefined {
  if (!out.ok || out.results.length !== 1) return undefined;
  const r = out.results[0];
  if (r.kind !== "next" || r.input.type.kind !== "gamepiece-select" || r.input.type.inventory !== scope.inventory) return undefined;
  const options = r.options;
  if (!Array.isArray(options) || options.length === 0 || !options.every((o): o is string => typeof o === "string" && scope.cellOf.has(o))) return undefined;
  return { toIds: new Set(options), inputId: r.input.id, ...(r.input.label ? { label: r.input.label } : {}) };
}

export type GridMoveStatus =
  | { phase: "idle" }
  /** Picked up; the engine has not answered yet. Nothing is lit, and a release cancels. */
  | { phase: "loading"; pieceId: string; key: string }
  | { phase: "targets"; pieceId: string; key: string; preview: Preview }
  /** The preview did not give destinations on this grid: nothing is lit, and today's select-and-confirm is untouched. */
  | { phase: "failed"; pieceId: string; key: string };

const keyOf = (promptId: number, pieceId: string) => `${promptId}:${pieceId}`;

export interface GridMoveDeps {
  /** One read-only query: what would the next input list after these answers, for this prompt. */
  query: (promptId: number, responses: PromptAnswer[]) => Promise<QueryOutcome>;
  /** the same, several answer sequences in ONE request (a declared grid's action choice); falls back to `query` when a table gives only one. */
  queryMany?: (promptId: number, sequences: PromptAnswer[][]) => Promise<QueryOutcome>;
  /** One prompt-response frame carrying every answer, with what the second one answers; false when it was not sent (the seat says why). */
  send: (responses: PromptAnswer[], decided: IssuedPrompt, preview: Preview) => boolean;
  /** Something the table draws changed. */
  changed: () => void;
}

export type DropResult = "sent" | "refused" | "cancelled";

export class GridMoveController {
  status: GridMoveStatus = { phase: "idle" };
  scope?: GridScope;
  prompt?: IssuedPrompt;
  /** The seat may be asked and answer now (open, settled, nothing in flight). */
  ready = false;
  private ticket = 0;

  constructor(private deps: GridMoveDeps) {}

  private set(s: GridMoveStatus) {
    this.status = s;
    this.deps.changed();
  }

  /** one read-only question outside a pickup (the hook's position probe); applies nothing. */
  ask(promptId: number, responses: PromptAnswer[]): Promise<QueryOutcome> {
    return this.deps.query(promptId, responses);
  }

  /** Forgets the pickup, and makes any query still on its way worthless. */
  cancel() {
    this.ticket++;
    if (this.status.phase !== "idle") this.set({ phase: "idle" });
  }

  /**
   * Called with the table's current selection whenever it or the prompt changes. Selecting an offered piece of an eligible prompt starts
   * the one preview for that (prompt, piece); selecting anything else, or nothing, forgets any pickup. The same pair twice is one request.
   */
  sync(selected: string | undefined) {
    const { scope, prompt } = this;
    const pickable = (id: string) => (scope?.declared ? scope.declared.pickable(id) : !!scope?.offered.has(id));
    const want = scope && prompt?.promptId !== undefined && selected && pickable(selected) ? keyOf(prompt.promptId, selected) : undefined;
    if (!want || !selected || !scope || prompt?.promptId === undefined) return this.cancel();
    if (this.status.phase !== "idle" && this.status.key === want) return;
    if (!this.ready) return this.cancel();
    const mine = ++this.ticket;
    this.set({ phase: "loading", pieceId: selected, key: want });
    const asked = scope;
    const promptId = prompt.promptId;
    const many = (sequences: PromptAnswer[][]) => (this.deps.queryMany ? this.deps.queryMany(promptId, sequences) : this.deps.query(promptId, sequences[0]));
    const ask: Promise<Preview | undefined> = asked.toPosition
      ? this.deps.query(promptId, [selected]).then((out) => {
          const next = readPositionNext({ inventory: asked.inventory, keys: new Set(asked.cellOf.keys()) }, out);
          return next ? { toIds: new Set(next.options), inputId: next.inputId, ...(next.label ? { label: next.label } : {}), position: true as const } : undefined;
        })
      : asked.declared?.answers
      ? previewAnswers(asked, selected, many)
      : (asked.declared && this.deps.queryMany ? this.deps.queryMany(promptId, previewSequences(asked, selected)) : this.deps.query(promptId, [selected])).then((out) => (asked.declared ? readDeclaredPreview(asked, selected, out) : readPreview(asked, out)));
    ask
      .catch(() => undefined)
      .then((preview) => {
        // An older pickup's answer (another piece, another prompt, cancelled, released) lights nothing.
        if (mine !== this.ticket || this.status.phase !== "loading" || this.status.key !== want) return;
        this.set(preview ? { phase: "targets", pieceId: selected, key: want, preview } : { phase: "failed", pieceId: selected, key: want });
      });
  }

  /** The cell ids lit right now. */
  lit(): ReadonlySet<string> | undefined {
    if (this.scope?.positions) return this.scope.positions;
    return this.status.phase === "targets" ? this.status.preview.toIds : undefined;
  }

  /**
   * The gesture's end: a drop, or a tap on a cell after the piece was tapped. On a lit cell it sends ONE frame [piece, cell]; anywhere else
   * (or before the preview arrived, or when the prompt moved on) it cancels locally and sends nothing.
   */
  finish(targetId: string | undefined): DropResult {
    const s = this.status;
    const decided = this.prompt;
    // an open position choice: a lit cell sends its key, exactly as the Moves button for it would; anything else sends nothing.
    const at = this.scope?.positions;
    if (at) {
      const ok = !!targetId && at.has(targetId) && this.ready && !!decided && decided.promptId === this.scope!.promptId;
      if (!ok || !targetId || !decided) {
        this.cancel();
        return "cancelled";
      }
      const sent = this.deps.send([targetId], decided, { toIds: at, inputId: decided.input?.id ?? "", ...(decided.input?.label ? { label: decided.input.label } : {}), position: true });
      this.cancel();
      return sent ? "sent" : "refused";
    }
    const ok =
      s.phase === "targets" &&
      !!targetId &&
      s.preview.toIds.has(targetId) &&
      this.ready &&
      !!decided &&
      decided.promptId !== undefined &&
      s.key === keyOf(decided.promptId, s.pieceId);
    if (!ok || s.phase !== "targets" || !targetId || !decided) {
      this.cancel();
      return "cancelled";
    }
    const choice = s.preview.choices?.get(targetId);
    const answer = choice?.answer;
    const sent = this.deps.send([...(choice?.prefix ?? []), s.pieceId, ...(answer ? [answer.column, answer.row] : [targetId])], decided, choice ? { ...s.preview, chosen: choice } : s.preview);
    this.cancel();
    return sent ? "sent" : "refused";
  }
}
