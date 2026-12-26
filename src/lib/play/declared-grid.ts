// A declared grid. Pure.
//
// The creator says, in Arrange, that a game inventory (the "place") is a board: its own pieces each carry a column number and a row number
// (two numeric piece properties the creator chose), and those pieces are the cells. Other game inventories the creator listed ("pieces from")
// are drawn on the cell their own two numbers name. Nothing is guessed: no property, inventory or name is chosen for the creator, and nothing
// here knows a game. The view's own values are the only source of where anything is; a piece in an inventory that is not listed is never drawn
// (a destroyed piece keeps its old numbers and must not appear on the board).
//
// When the numbers cannot be trusted (a piece with no number, two pieces at one place) the board is NOT drawn: the plain listing stays and one
// plain sentence says why.

import { humanize, isConcealed, pieceLines, pieceName, type GameDisplay } from "@/lib/play/generic-table";
import type { DrawnPiece, GridCell, GridModel } from "@/lib/play/grid";
import { shownKeys, type Readable } from "@/lib/play/grid";
import { slotsOf } from "@/lib/play/place";
import type { GridDecl, GridDecls, GridSize } from "@/lib/play/grid-decl";
import type { ProjectedState } from "@chaincraftgames/protocol";
import { nameProperty } from "@/lib/play/piece-name";

export interface DeclaredGrids {
  /** Grid inventory -> the board to draw. */
  models: Map<string, GridModel>;
  /** Grid inventory -> why it is not drawn (the plain listing stays). */
  problems: Map<string, string>;
  /** Listed inventory -> the ids of its pieces drawn on a board (its own listing shows only the rest). */
  drawn: Map<string, Set<string>>;
  /** Piece id -> the grid inventory it is on (the cell's own piece, or a piece drawn on the cell). */
  onGrid: Map<string, string>;
}

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

type Props = Record<string, unknown>;
const propsOf = (view: ProjectedState, id: string): Props => (view.gamepieces?.[id]?.properties ?? {}) as Props;

/** The visible ids of a game inventory, or undefined when the seat cannot read it (absent or hidden). */
export function gameIds(view: ProjectedState, inventory: string): string[] | undefined {
  const d = view.gameInventories?.[inventory];
  if (!d || "redacted" in d) return undefined;
  return (slotsOf(d) ?? []).filter((s): s is { key: string; id: string } => s.id !== null).map((s) => s.id);
}

/** The numeric properties every readable piece of this inventory carries, in the first piece's order (what a creator may pick as columns or rows). */
export function numericProperties(view: ProjectedState, inventory: string): string[] {
  const ids = (gameIds(view, inventory) ?? []).filter((id) => !isConcealed(view.gamepieces?.[id]));
  if (ids.length === 0) return [];
  return Object.keys(propsOf(view, ids[0])).filter((k) => ids.every((id) => num(propsOf(view, id)[k])));
}

/** The other game inventories whose pieces carry both properties as numbers: what "Pieces from" may list. */
export function pieceSources(view: ProjectedState, inventory: string, columns: string, rows: string): string[] {
  return Object.keys(view.gameInventories ?? {}).filter((inv) => inv !== inventory && numericProperties(view, inv).includes(columns) && numericProperties(view, inv).includes(rows));
}

/**
 * the properties a creator may choose to show on the cells ("Show on cells"): every plain value (number, true/false or text) that the readable pieces of the
 * grid's place and of the inventories it draws carry, in the spec's own order, minus the two position properties. Labelled as the spec labels them. Read from
 * the seat view only: a property no readable piece holds is not offered, and nothing is preselected.
 */
export function cellProperties(view: ProjectedState, inventory: string, from: readonly string[], exclude: readonly string[], display?: GameDisplay | null): { id: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const inv of [inventory, ...from]) {
    for (const id of gameIds(view, inv) ?? []) {
      const pc = view.gamepieces?.[id];
      if (!pc || isConcealed(pc)) continue;
      const order = display?.pieceTypes?.[pc.typeId]?.order ?? [];
      const props = propsOf(view, id);
      const keys = [...order.filter((k) => k in props), ...Object.keys(props).filter((k) => !order.includes(k))];
      for (const k of keys) {
        const v = props[k];
        if (seen.has(k) || exclude.includes(k) || k === nameProperty(pc.typeId, { display }) || !(num(v) || typeof v === "boolean" || typeof v === "string")) continue;
        seen.set(k, display?.pieceTypes?.[pc.typeId]?.properties?.[k]?.label ?? humanize(k));
      }
    }
  }
  return [...seen].map(([id, label]) => ({ id, label }));
}

/**
 * the chosen values fitted into a square cell, which holds three short lines. Two numbers read "3/5" (no spaces). With one value that is a
 * single word, the name may take two lines; with one value of two words ("Health 25") the value may wrap instead, so its number is not cut off; with two
 * values each has a line; with more, the rest share the last line and are shortened there. What is cut stays in the cell's accessible name.
 */
export function squareCellText(stats: readonly string[]): { nameLines: 1 | 2; values: { text: string; wrap: boolean }[] } {
  const short = stats.map((s) => s.replace(/^(-?[\d.]+) \/ (-?[\d.]+)$/, "$1/$2"));
  if (short.length === 1) {
    const wrap = short[0].includes(" ");
    return { nameLines: wrap ? 1 : 2, values: [{ text: short[0], wrap }] };
  }
  const lines = short.length > 2 ? [short[0], short.slice(1).join(", ")] : short;
  return { nameLines: 1, values: lines.map((text) => ({ text, wrap: false })) };
}

export function ownerOf(view: ProjectedState, id: string): DrawnPiece["owner"] {
  const players = Object.keys(view.players ?? {});
  const p = view.gamepieces?.[id];
  const holder = Object.values(p?.properties ?? {}).find((v): v is string => typeof v === "string" && players.includes(v)) ?? (p?.ownerId && players.includes(p.ownerId) ? p.ownerId : undefined);
  return holder ? { index: players.indexOf(holder), name: holder } : undefined;
}

export function buildDeclaredGrids(view: ProjectedState, decls: GridDecls | undefined, display?: GameDisplay | null, optionIds: ReadonlySet<string> = new Set()): DeclaredGrids {
  const out: DeclaredGrids = { models: new Map(), problems: new Map(), drawn: new Map(), onGrid: new Map() };
  for (const [inventory, decl] of Object.entries(decls ?? {})) {
    const r = one(view, inventory, decl, display, optionIds);
    if (r.ok) {
      out.models.set(inventory, r.model);
      for (const id of cellMapOf(r.model).keys()) out.onGrid.set(id, inventory);
      for (const [inv, ids] of r.drawn) out.drawn.set(inv, new Set([...(out.drawn.get(inv) ?? []), ...ids]));
    } else if (r.problem) out.problems.set(inventory, r.problem);
  }
  return out;
}

type One = { ok: true; model: GridModel; drawn: Map<string, Set<string>> } | { ok: false; problem?: string };

/**
 * what a cell shows under a piece's name, from the properties the creator chose (`show`, in that order). Only what the seat view holds is
 * read; nothing is guessed or computed. A number shows as its value, and two numbers listed one after the other show together as "a / b"; a number
 * left alone is led by the spec's label for it ("Cost 3"); a true/false value shows its label only when true; text shows as it is. A property the
 * view does not hold, or holds as anything else, is left out. The full values stay in the cell's accessible name and the Properties panel.
 */
export function shownStats(piece: { typeId: string; properties?: Record<string, unknown> } | undefined, show: readonly string[], display?: GameDisplay | null): string[] {
  const props = piece?.properties ?? {};
  const labels = piece ? display?.pieceTypes?.[piece.typeId]?.properties : undefined;
  const label = (k: string) => labels?.[k]?.label ?? humanize(k);
  const out: string[] = [];
  const held = show.filter((k) => k in props && (num(props[k]) || typeof props[k] === "boolean" || (typeof props[k] === "string" && (props[k] as string).trim() !== "")));
  for (let i = 0; i < held.length; i++) {
    const v = props[held[i]];
    if (num(v)) {
      const next = held[i + 1] !== undefined ? props[held[i + 1]] : undefined;
      if (num(next)) {
        out.push(`${v} / ${next}`);
        i++;
      } else out.push(`${label(held[i])} ${v}`);
    } else if (v === true) out.push(label(held[i]));
    else if (typeof v === "string") out.push(v);
  }
  return out;
}

const drawnPieceOf = (view: ProjectedState, id: string, display: GameDisplay | null | undefined, optionIds: ReadonlySet<string>, show?: readonly string[]): DrawnPiece => {
  const pc = view.gamepieces[id];
  const title = pieceName(id, pc, display);
  const owner = ownerOf(view, id);
  const stats = show && show.length > 0 ? shownStats(pc, show, display) : [];
  return { id, concealed: false, offered: optionIds.has(id), text: title, lines: [title, ...pieceLines(pc, display, title), ...(owner ? [`Owner ${owner.name}`] : [])], ...(owner ? { owner } : {}), ...(stats.length > 0 ? { stats } : {}) };
};

/**
 * a board of a declared size, for a game that keeps positions only as two numeric properties of its pieces (no tile pieces).
 * Every cell of the size is drawn, empty ones included, counting from `first`. The place's own pieces and the listed inventories' pieces each stand
 * on the cell their two numbers name; a piece with no number there, or a number outside the size (a card in hand), is simply not on the board.
 */
function sized(view: ProjectedState, inventory: string, d: GridDecl, size: GridSize, display: GameDisplay | null | undefined, optionIds: ReadonlySet<string>): One {
  if (!gameIds(view, inventory)) return { ok: false };
  const cols = Array.from({ length: size.columns }, (_, i) => size.first + i);
  const rows = Array.from({ length: size.rows }, (_, i) => size.first + i);
  const onCell = new Map<string, string>();
  const drawn = new Map<string, Set<string>>();
  for (const from of [inventory, ...d.pieces]) {
    for (const id of gameIds(view, from) ?? []) {
      if (isConcealed(view.gamepieces?.[id])) continue;
      const c = propsOf(view, id)[d.columns];
      const r = propsOf(view, id)[d.rows];
      if (!num(c) || !num(r) || !cols.includes(c) || !rows.includes(r)) continue;
      const key = `${r}:${c}`;
      if (onCell.has(key)) return { ok: false, problem: "Not drawn as a grid: two pieces are on the same cell." };
      onCell.set(key, id);
      (drawn.get(from) ?? drawn.set(from, new Set()).get(from)!).add(id);
    }
  }
  const cells = rows.map((r, ri) =>
    cols.map((c, ci): GridCell => {
      const id = onCell.get(`${r}:${c}`);
      return { key: `${r}:${c}`, row: ri + 1, col: ci + 1, pieceId: null, concealed: false, offered: false, text: "", lines: [], ...(id ? { drawn: [drawnPieceOf(view, id, display, optionIds, d.show)] } : {}) };
    })
  );
  return { ok: true, model: { declared: true, sized: true, ...(d.show ? { shows: true as const } : {}), ...(d.cellShape === "card" ? { cellShape: "card" as const } : {}), rows, cols, cells }, drawn };
}

function one(view: ProjectedState, inventory: string, d: GridDecl, display: GameDisplay | null | undefined, optionIds: ReadonlySet<string>): One {
  if (d.size) return sized(view, inventory, d, d.size, display, optionIds);
  const tiles = gameIds(view, inventory);
  // A place the seat cannot read, or with nothing in it yet, has nothing to draw and nothing to explain.
  if (!tiles || tiles.length === 0) return { ok: false };
  const at = (id: string) => ({ c: propsOf(view, id)[d.columns], r: propsOf(view, id)[d.rows] });
  const missing = tiles.filter((id) => !num(at(id).c) || !num(at(id).r));
  if (missing.length > 0) return { ok: false, problem: `Not drawn as a grid: ${missing.length === 1 ? "one piece has" : `${missing.length} pieces have`} no number for ${d.columns} or ${d.rows}.` };
  const byPos = new Map<string, string>();
  for (const id of tiles) {
    const k = `${at(id).c}|${at(id).r}`;
    if (byPos.has(k)) return { ok: false, problem: `Not drawn as a grid: two pieces are at the same ${d.columns} and ${d.rows}.` };
    byPos.set(k, id);
  }
  // Pieces of the listed inventories, each on the cell its own two numbers name. A piece with numbers that name no cell sits on no cell.
  const onCell = new Map<string, string[]>();
  const drawn = new Map<string, Set<string>>();
  for (const from of d.pieces) {
    const ids = gameIds(view, from);
    if (!ids) continue;
    for (const id of ids) {
      if (isConcealed(view.gamepieces?.[id])) continue;
      const p = at(id);
      if (!num(p.c) || !num(p.r)) return { ok: false, problem: `Not drawn as a grid: a piece in ${display?.inventories?.[from]?.label ?? from} has no number for ${d.columns} or ${d.rows}.` };
      const tile = byPos.get(`${p.c}|${p.r}`);
      if (!tile) continue;
      if (onCell.has(tile)) return { ok: false, problem: "Not drawn as a grid: two pieces are on the same cell." };
      onCell.set(tile, [id]);
      (drawn.get(from) ?? drawn.set(from, new Set()).get(from)!).add(id);
    }
  }
  const rows = [...new Set(tiles.map((id) => at(id).r as number))].sort((a, b) => a - b);
  const cols = [...new Set(tiles.map((id) => at(id).c as number))].sort((a, b) => a - b);
  // A tile's own values (never the two position numbers) tell tiles apart; they show when they vary.
  const readable: Readable[] = tiles
    .filter((id) => !isConcealed(view.gamepieces?.[id]))
    .map((id) => ({ piece: { ...view.gamepieces[id], properties: Object.fromEntries(Object.entries(propsOf(view, id)).filter(([k]) => k !== d.columns && k !== d.rows)) } as Readable["piece"], row: at(id).r as number, col: at(id).c as number, ri: rows.indexOf(at(id).r as number), ci: cols.indexOf(at(id).c as number) }));
  const tell = shownKeys(readable, display);
  // With other inventories drawn on it, a cell is only the ground they stand on (blank); with none, the place's own pieces are what is drawn.
  const ground = d.pieces.length > 0;
  const cells = rows.map((r, ri) =>
    cols.map((c, ci): GridCell | null => {
      const id = byPos.get(`${c}|${r}`);
      if (!id) return null;
      const piece = view.gamepieces?.[id];
      const concealed = isConcealed(piece);
      let text = "";
      let lines: string[] = [];
      let own: GridCell["own"];
      if (!concealed && piece && !ground) {
        const title = pieceName(id, piece, display);
        lines = [title, ...pieceLines(piece, display, title)];
        text = [...tell].filter((k) => k in propsOf(view, id)).map((k) => String(propsOf(view, id)[k])).join(" ");
        const stats = d.show ? shownStats(piece, d.show, display) : [];
        if (stats.length > 0) own = { name: title, stats };
      }
      const drawnHere: DrawnPiece[] = (onCell.get(id) ?? []).map((pid) => {
        return drawnPieceOf(view, pid, display, optionIds, d.show);
      });
      return { key: `${r}:${c}`, row: ri + 1, col: ci + 1, pieceId: id, concealed, offered: optionIds.has(id), text, lines, ...(drawnHere.length > 0 ? { drawn: drawnHere } : {}), ...(own ? { own } : {}) };
    })
  );
  return { ok: true, model: { declared: true, ...(d.show ? { shows: true as const } : {}), ...(d.cellShape === "card" ? { cellShape: "card" as const } : {}), rows, cols, cells }, drawn };
}

/** Piece id -> the key of the cell it is on, for the cell's own piece and every piece drawn on it. */
export function cellMapOf(model: GridModel): Map<string, string> {
  const m = new Map<string, string>();
  for (const cell of model.cells.flat()) {
    if (!cell) continue;
    if (cell.pieceId) m.set(cell.pieceId, cell.key);
    for (const p of cell.drawn ?? []) m.set(p.id, cell.key);
  }
  return m;
}
