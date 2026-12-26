// A declared grid drawn as a rows-by-columns board. Pure.
//
// The engine sends a grid inventory as { structure: "grid", order, cells } with cells keyed "<row>:<col>" and a piece id
// (or null for an empty cell). This turns that into rows and columns and marks which cells the seat's current prompt
// offers. Nothing here knows a game:
//   - the board's size is read from the cell keys; a key that is not "<int>:<int>" means no board is drawn (null), and
//     the caller keeps the old listing;
//   - a cell is offered only when its piece id is one of the options of THIS seat's open gamepiece-select prompt (the
//     engine's own list); a property, a name or a number never makes a cell offered;
//   - a cell's face is only what the seat view holds: a piece the view hides is a back, never named.
// Presentation only. Selecting a cell is a local selection; the action button the page already shows sends the move.

import { isConcealed, pieceLines, pieceName, type GameDisplay } from "@/lib/play/generic-table";
import type { InventoryData, IssuedPrompt, ProjectedGamepiece, ProjectedState } from "@chaincraftgames/protocol";
import { nameProperty } from "@/lib/play/piece-name";

/** a piece of another inventory drawn on a declared grid's cell (the game says where it is by two numbers). */
export interface DrawnPiece {
  id: string;
  concealed: boolean;
  /** This seat's open prompt lists the piece. */
  offered: boolean;
  /** The seat view's name for it, clipped by the cell. */
  text: string;
  lines: string[];
  /** Which player's it is when one of its values is a player id (the seat's position in the view's player order), else absent. */
  owner?: { index: number; name: string };
  /** the values the creator chose to show under the name (see shownStats), current as of the seat view this was built from. */
  stats?: string[];
}

export interface GridCell {
  key: string;
  /** Position on the drawn board, counted from 1 (the engine's own cell numbering may start at 0). */
  row: number;
  col: number;
  /** The piece in this cell; null for an empty cell. */
  pieceId: string | null;
  /** The seat view gives nothing to read from the piece: drawn as a back. */
  concealed: boolean;
  /** This seat's open prompt lists the piece. */
  offered: boolean;
  /** What the cell shows: the values that tell cells apart (never the coordinates). */
  text: string;
  /** The whole face, for the cell's accessible name. */
  lines: string[];
  /** pieces of the declared inventories drawn on this cell (a declared grid only). The cell's own piece is the tile they stand on. */
  drawn?: DrawnPiece[];
  /** when the cell's own piece is what is drawn (no ground under other pieces) and the creator chose values to show: its name and those values. */
  own?: { name: string; stats: string[] };
}

export interface GridModel {
  /** this grid was declared in Arrange (columns and rows are the declared property values), not sent by the engine as a grid. */
  declared?: boolean;
  /** the grid has a declared size (every cell is drawn, none is a tile piece; the pieces on it are drawn on their cells). */
  sized?: boolean;
  /** the creator drew this grid's cells in the table's card proportion. */
  cellShape?: "card";
  /** the creator ticked values to show on this board's cells. */
  shows?: true;
  rows: number[];
  cols: number[];
  /** cells[r][c] for rows[r], cols[c]; null where the engine sent no such cell. */
  cells: (GridCell | null)[][];
}

type GridData = Extract<InventoryData, { structure: "grid" }>;

const primitive = (v: unknown): v is string | number | boolean => typeof v === "string" || typeof v === "number" || typeof v === "boolean";

/** "3:4" -> [3, 4]; anything else -> null. */
function parseKey(k: string): [number, number] | null {
  const m = /^(-?\d+):(-?\d+)$/.exec(k);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/** The piece ids this seat's open prompt offers, only when the prompt is a piece choice for this seat. */
export function offeredPieceIds(prompt: IssuedPrompt | undefined, seat: string): Set<string> {
  if (!prompt || prompt.awaiting !== seat || prompt.input?.type?.kind !== "gamepiece-select" || !Array.isArray(prompt.options)) return new Set();
  return new Set(prompt.options.filter((o): o is string => typeof o === "string"));
}

/**
 * a readable piece's hover summary, from the seat view only: its name, its id when the name is something else, then
 * every plain value the view sends for it ("Side 2 · Rune none"). A value the view does not send is not in it; a hidden piece has none.
 */
export function pieceSummary(id: string | null, lines: readonly string[], concealed = false): string | undefined {
  if (id === null || concealed || lines.length === 0) return undefined;
  const [first, ...rest] = lines;
  // A line said twice (a declared grid adds the owner's name, which an owner value may already say) is said once.
  return [...new Set(first === id ? lines : [first, id, ...rest])].join(" · ");
}

export type Readable = { piece: ProjectedGamepiece; row: number; col: number; ri: number; ci: number };

/**
 * A property that only restates where a cell is: with four or more readable pieces, a whole number that is the cell's
 * row (or column) number counted from 0 or from 1 (a game may count its keys from 0 and its properties from 1), the
 * same way in every piece. With fewer there is too little to tell it from a card's rank, so nothing is left out.
 */
function isCoordinate(pieces: Readable[], k: string, axis: "row" | "col"): boolean {
  if (pieces.length < 4) return false;
  const idx = (p: Readable) => (axis === "row" ? p.ri : p.ci);
  const offset = (p: Readable) => {
    const v = p.piece.properties[k];
    return typeof v === "number" ? v - idx(p) : NaN;
  };
  const first = offset(pieces[0]);
  return (first === 0 || first === 1) && pieces.every((p) => offset(p) === first);
}

/**
 * Which property values go in a cell: every plain value the seat can read, except a position (a row or column number)
 * and a true/false flag (those stay in the cell's accessible name). Values that are the same in every readable piece
 * are left out when others tell the cells apart. The property the config names as a piece's name is not repeated; a name is shown only for a piece with nothing else to show.
 */
export function shownKeys(pieces: Readable[], display?: GameDisplay | null): Set<string> {
  const keys = new Set<string>();
  for (const { piece } of pieces) {
    const named = nameProperty(piece.typeId, { display });
    for (const [k, v] of Object.entries(piece.properties ?? {})) if (primitive(v) && typeof v !== "boolean" && k !== named) keys.add(k);
  }
  const plain = new Set<string>();
  const varying = new Set<string>();
  for (const k of keys) {
    const withK = pieces.filter((p) => primitive(p.piece.properties?.[k]));
    if (withK.length === 0 || isCoordinate(withK, k, "row") || isCoordinate(withK, k, "col")) continue;
    plain.add(k);
    if (new Set(withK.map((p) => String(p.piece.properties[k]))).size >= 2) varying.add(k);
  }
  return varying.size > 0 ? varying : plain;
}

export function buildGrid(data: GridData, view: ProjectedState, display?: GameDisplay | null, offered: ReadonlySet<string> = new Set()): GridModel | null {
  const parsed: { key: string; row: number; col: number; id: string | null }[] = [];
  for (const [key, id] of Object.entries(data.cells ?? {})) {
    const rc = parseKey(key);
    if (!rc) return null;
    parsed.push({ key, row: rc[0], col: rc[1], id });
  }
  if (parsed.length === 0) return null;
  const rows = [...new Set(parsed.map((c) => c.row))].sort((a, b) => a - b);
  const cols = [...new Set(parsed.map((c) => c.col))].sort((a, b) => a - b);

  const readable = parsed
    .filter((c) => c.id !== null && !isConcealed(view.gamepieces?.[c.id]))
    .map((c) => ({ piece: view.gamepieces[c.id as string], row: c.row, col: c.col, ri: rows.indexOf(c.row), ci: cols.indexOf(c.col) }));
  const tell = shownKeys(readable, display);

  const byPos = new Map(parsed.map((c) => [`${c.row}:${c.col}`, c]));
  const cells = rows.map((r, ri) =>
    cols.map((c, ci): GridCell | null => {
      const cell = byPos.get(`${r}:${c}`);
      if (!cell) return null;
      const id = cell.id;
      const piece = id === null ? undefined : view.gamepieces?.[id];
      const concealed = id !== null && isConcealed(piece);
      let text = "";
      let lines: string[] = [];
      if (id !== null && !concealed && piece) {
        const title = pieceName(id, piece, display);
        lines = [title, ...pieceLines(piece, display, title)];
        const shown = [...tell].filter((k) => primitive(piece.properties?.[k])).map((k) => String(piece.properties[k]));
        text = shown.length > 0 ? shown.join(" ") : title !== id ? title : "";
      }
      return { key: cell.key, row: ri + 1, col: ci + 1, pieceId: id, concealed, offered: id !== null && offered.has(id), text, lines };
    })
  );
  return { rows, cols, cells };
}
