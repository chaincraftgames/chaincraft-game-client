"use client";

// The readable table for a game with no layout (the model is src/lib/play/generic-table.ts). It replaces
// the plain column of zones: your hand is a row of cards, another player's hidden hand is backs with a count, a pile
// is a stack with a count, and a scoring area (cards everyone sees) is a labelled place with its contents. The
// engine's own zones sit behind one Details toggle. Generic: every label comes from the spec's own text or the id, and
// a piece the seat view hides is only ever a back. Cards use the face-down and selection looks of the Board.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { Panel } from "@/components/kit/panel";
import { cn } from "@/lib/utils";
import type { GameDisplay, GenericTable, Place } from "@/lib/play/generic-table";
import { buildGenericTable, pieceLines, pieceName } from "@/lib/play/generic-table";
import { resolveStandardCard, type StandardCardFaces } from "@/lib/play/card-face";
import { squareCellText } from "@/lib/play/declared-grid";
import type { SeatFrame } from "@/lib/play/top-card";
import { useSelectionColor } from "@/lib/play/preferences";
import type { IssuedPrompt, ProjectedState, TurnInfo } from "@chaincraft/protocol";
import { offeredPieceIds, pieceSummary, type GridCell } from "@/lib/play/grid";
import { isDeckLike } from "@/lib/play/technical";
import { FACE_DOWN, FACE_DOWN_SELECTED, SELECTED_PIECE, faceDownSelectionStyle, selectionStyle } from "./table-parts";
import { PieceActionStrip, type PiecePopup } from "./piece-actions";
import { StripSlot } from "./strip-slot";
import { choicesPlaceKey } from "@/lib/play/choices-zone";
import { useHandRow, type RowDragProps } from "./hand-arrange";
import { pieceIdOf, pieceMark } from "@/lib/play/handles";
import { PlayingCardFace } from "./playing-card";
import type { GridMove } from "./use-grid-move";
import type { PieceDrop } from "./use-piece-drop";
import type { GridDecls } from "@/lib/play/grid-decl";

const CARD = "w-[84px] h-[118px] shrink-0 border-2 p-1.5 text-left text-[11px] leading-snug overflow-hidden";
const BACK = "w-[84px] h-[118px] shrink-0";
/** One non-wrapping row that scrolls sideways; the scrollbar stays visible (the Board's recipe). */
const ROW =
  "flex flex-nowrap gap-2 overflow-x-auto px-1 pt-1 pb-2 max-w-full [&::-webkit-scrollbar]:h-2 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-cc-ink/30 [&::-webkit-scrollbar-thumb]:rounded-full";
const OFFERED = "outline outline-2 outline-offset-2 outline-cc-warn";
/** a piece lit as a place to drop the lifted card. */
const DROP_LIT = "outline outline-4 outline-offset-2 outline-cc-green";
/** A grid cell's offered outline sits inside the cell, so neighbours (all cells offered, as in Memory) never overlap. */
const CELL_OFFERED = "outline outline-2 -outline-offset-2 outline-cc-warn";

interface Shared {
  view: ProjectedState;
  display?: GameDisplay | null;
  /** the layout's optional standard-card declaration (piece type -> rank and suit properties); none draws the plain card. */
  cardFaces?: StandardCardFaces | null;
  selected?: string;
  onSelect: (id: string) => void;
  /** the action list for the selected piece, drawn under the place that holds it. */
  popup?: PiecePopup;
  /** players this seat's open player-select prompt offers; a click selects locally and the strip under the player sends. */
  playerPick?: PlayerPick;
  /** direct board moves on the grid the open prompt is about (drag a piece onto a lit cell, or tap the piece then the cell). */
  gridMove?: GridMove;
  /** on a table with no layout, a card of this seat's hand the open piece choice offers can be dragged: onto a piece the engine lists next, or onto the drop strip. */
  pieceDrop?: PieceDrop;
  /** the key of the place whose cell holds this seat's choices (src/lib/play/choices-zone.ts); absent, they stay in the bottom bar. */
  choicesKey?: string;
}

export interface PlayerPick {
  offered: ReadonlySet<string>;
  selected?: string;
  onSelect: (id: string) => void;
  /** The action strip for the selected player (the same strip a selected piece gets). */
  popup?: PiecePopup;
}

const gridCellOf = (place: Place, pieceId: string) => place.grid?.cells.flat().find((c) => c?.pieceId === pieceId || c?.drawn?.some((d) => d.id === pieceId)) ?? undefined;

/** The selected piece's action list, under the place that holds the piece. */
function PopupFor({ place, shared }: { place: Place; shared: Shared }) {
  const popup = shared.popup;
  if (!popup || !(place.pieces.some((p) => p.id === popup.pieceId) || gridCellOf(place, popup.pieceId))) return null;
  // a grid square the game gives no name is titled by where the board shows it ("Row 3, column 4"), as the square itself is labelled, not by its raw id.
  const cell = popup.name === popup.pieceId ? gridCellOf(place, popup.pieceId) : undefined;
  return <PieceActionStrip popup={cell ? { ...popup, name: `Row ${cell.row}, column ${cell.col}` } : popup} />;
}

function Card({ id, hidden, view, display, cardFaces, selected, onSelect, offered, drag, pieceDrop }: Shared & { id: string; hidden: boolean; offered: boolean; drag?: RowDragProps }) {
  const color = useSelectionColor();
  const on = selected === id;
  // a piece the engine's answer lit as a place to drop the lifted card (its own list, never ours).
  const lit = pieceDrop?.preview?.kind === "pieces" && pieceDrop.preview.targets.has(id);
  if (hidden) {
    return (
      <button
        type="button"
        {...pieceMark(id, true)}
        aria-pressed={on}
        aria-label="Hidden card"
        {...drag}
        onClick={() => onSelect(id)}
        style={on ? faceDownSelectionStyle(color) : undefined}
        className={cn(BACK, FACE_DOWN, on && FACE_DOWN_SELECTED, offered && !on && OFFERED, "cursor-pointer")}
      />
    );
  }
  const piece = view.gamepieces[id];
  // a piece the layout declares a standard card for, and whose rank and suit this seat's view holds, is drawn as that
  // card. The same button, handlers and selection look; only what is inside it (and its spoken name) differ.
  const std = resolveStandardCard(piece, cardFaces);
  if (std) {
    return (
      <button
        type="button"
        data-piece={id}
        data-card
        data-card-face="standard"
        data-offered={offered || undefined}
        data-drop-lit={lit || undefined}
        aria-pressed={on}
        aria-label={std.name}
        title={std.name}
        {...drag}
        onClick={() => onSelect(id)}
        style={on ? selectionStyle(color) : undefined}
        className={cn(CARD, "p-0 cursor-pointer bg-cc-surface", on ? SELECTED_PIECE : "border-cc-line hover:border-cc-ink", offered && !on && OFFERED, lit && !on && DROP_LIT)}
      >
        <PlayingCardFace card={std} />
      </button>
    );
  }
  const title = pieceName(id, piece, display);
  const lines = piece ? pieceLines(piece, display, title) : [];
  return (
    <button
      type="button"
      data-piece={id}
      data-card
      data-offered={offered || undefined}
      data-drop-lit={lit || undefined}
      aria-pressed={on}
      {...drag}
      onClick={() => onSelect(id)}
      style={on ? selectionStyle(color) : undefined}
      className={cn(CARD, "cursor-pointer bg-cc-surface", on ? SELECTED_PIECE : "border-cc-line hover:border-cc-ink", offered && !on && OFFERED, lit && !on && DROP_LIT)}
    >
      <span className="block font-semibold break-words">{title}</span>
      {lines.map((l) => (
        <span key={l} className="block text-cc-muted">
          {l}
        </span>
      ))}
    </button>
  );
}

/** Backs drawn overlapping, at most seven, with the real count beside them. */
/**
 * a zone whose count this seat's view does not give (the view hides it) is drawn face down with no number: it is never "Empty".
 * "Empty" is only for a zone the view says holds nothing.
 */
const countHidden = (place: Place) => place.count === undefined && place.pieces.length === 0 && place.backs === 0;
function HiddenStack() {
  return (
    <div data-count-hidden role="img" aria-label="Face down" className="relative h-[126px] w-[96px] pt-1 pl-1">
      {[2, 1, 0].map((i) => (
        <span key={i} aria-hidden className={cn(BACK, FACE_DOWN, "absolute")} style={{ left: 4 + i * 4, top: 4 + i * 3 }} />
      ))}
    </div>
  );
}

function Backs({ n, stack }: { n: number; stack?: boolean }) {
  // a closed pile that reads as a deck is one tight stack with its count; other hidden cards (an opponent's hand) stay spread.
  if (stack) {
    return (
      <div data-backs={n} data-stack={n} className="flex min-w-0 items-center gap-2 pl-1 pt-1 pb-2">
        <div className="relative h-[126px] w-[96px] shrink-0">
          {[2, 1, 0].filter((i) => i < Math.min(3, n)).map((i) => (
            <span key={i} aria-hidden className={cn(BACK, FACE_DOWN, "absolute")} style={{ left: 4 + i * 3, top: 4 + i * 3 }} />
          ))}
        </div>
        <span className="text-sm font-semibold">{n}</span>
      </div>
    );
  }
  const shown = Math.min(n, 7);
  return (
    <div data-backs={n} className="flex min-w-0 items-center gap-2 pl-1 pt-1 pb-2">
      <div className="flex min-w-0 overflow-hidden">
        {Array.from({ length: shown }, (_, i) => (
          <span key={i} aria-hidden className={cn(BACK, FACE_DOWN, i > 0 && "-ml-14")} />
        ))}
      </div>
      <span className="text-sm font-semibold">{n}</span>
    </div>
  );
}

/**
 * A declared grid as rows by columns. A cell is a button only when this seat's open prompt lists its piece
 * (the engine's own list); every other cell is drawn and does nothing. Selecting a cell is local: the page's action
 * button under the board sends the one move. The board is as wide as its columns allow and never scrolls sideways.
 */
function GridBoard({ place, shared }: { place: Place; shared: Shared }) {
  const color = useSelectionColor();
  const g = place.grid!;
  const gm = shared.gridMove?.inventory === place.inventory ? shared.gridMove : undefined;
  const drag = useCellDrag(gm);
  // a card-shaped board is taller, so a piece held up from the hand (below the board) can leave the board's top row above the window. When the
  // engine's preview lights cells, the page moves just far enough that the whole board is inside the window, clear of the pinned strip (nothing when it already is).
  const boardRef = useRef<HTMLDivElement>(null);
  const card = g.cellShape === "card";
  const lit = gm?.lit?.size ?? 0;
  // positions lit for a piece held off the board (a reserve below it) need the same: the whole board in view while the piece is held.
  const fit = card || !!gm?.litByKey;
  useEffect(() => {
    if (!fit || lit === 0 || typeof window === "undefined") return;
    const id = window.requestAnimationFrame(() => {
      const r = boardRef.current?.getBoundingClientRect();
      if (!r) return;
      const strip = document.querySelector("[data-pinned-strip]")?.getBoundingClientRect().height ?? 0;
      const room = window.innerHeight - strip - 8;
      if (r.top < 8) window.scrollBy(0, r.top - 8);
      else if (r.bottom > room) window.scrollBy(0, Math.min(r.bottom - room, r.top - 8));
    });
    return () => window.cancelAnimationFrame(id);
  }, [fit, lit]);
  return (
    // at phone width every square is at least 44 px (--cell-min, globals.css); a board wider than the screen then scrolls inside this box, never the page.
    <div data-grid-scroll className="max-w-full overflow-x-auto">
      <div
        ref={boardRef}
        data-grid={place.inventory}
        data-grid-size={`${g.rows.length}x${g.cols.length}`}
        className="grid gap-1 pt-1 pb-1"
        style={{ gridTemplateColumns: `repeat(${g.cols.length}, minmax(${g.cellShape === "card" ? `${CARD_CELL_MIN}px` : "var(--cell-min, 0px)"}, 1fr))`, width: `${g.cols.length * (g.cellShape === "card" ? CARD_CELL_COL : g.sized ? 68 : 56)}px`, maxWidth: "100%" }}
      >
        {g.cells.flat().map((cell, i) => (cell ? g.declared ? <DeclaredCellView key={cell.key} cell={cell} shared={shared} color={color} gm={gm} drag={drag} wide={!!g.sized} card={g.cellShape === "card"} shows={!!g.shows} /> : <GridCellView key={cell.key} cell={cell} shared={shared} color={color} gm={gm} drag={drag} /> : <span key={i} aria-hidden />))}
      </div>
      {drag.ghost && typeof document !== "undefined" && createPortal(<span aria-hidden data-drag-ghost className="pointer-events-none fixed z-50 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center border-2 border-cc-warn bg-cc-surface text-lg shadow-cc-sm" style={{ left: drag.ghost.x, top: drag.ghost.y }}>{drag.ghost.text}</span>, document.body)}
    </div>
  );
}

/**
 * What a release at a point lands on: the id of the piece a cell shows, or the key of a lit cell that answers a column and a row,
 * which has no piece. Only the cell's own marks are read; whether it is lit is decided by the preview, never here.
 */
function dropTargetAt(x: number, y: number): string | undefined {
  const cell = document.elementFromPoint(x, y)?.closest("[data-cell]");
  if (!cell) return undefined;
  return pieceIdOf(cell) ?? (cell.hasAttribute("data-drop-target") ? cell.getAttribute("data-cell") ?? undefined : undefined);
}

/** what a release at a point lands on: the pinned drop strip, or a piece (a card). Whether it is lit is decided by the engine's answer, never here. */
function pieceDropAt(x: number, y: number): { confirm: boolean; piece?: string } {
  const at = document.elementFromPoint(x, y);
  return { confirm: !!at?.closest("[data-drop-confirm]"), piece: pieceIdOf(at) };
}

/**
 * a mouse (or pen) drag of an offered piece. Pressing and moving 6 px picks the piece up (the table's selection, and the
 * engine's read-only preview of where it may land); releasing on a lit cell sends the one frame, releasing anywhere else, Escape or a
 * lost pointer cancels and sends nothing. A finger never drags (it would fight page scrolling): on a phone it is tap the piece, tap
 * the lit cell. The click that follows a drag is swallowed so it cannot toggle the selection.
 */
function useCellDrag(gm: GridMove | undefined) {
  const [ghost, setGhost] = useState<{ x: number; y: number; text: string }>();
  const latest = useRef(gm);
  latest.current = gm;
  const swallow = useRef(false);
  const stop = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => stop.current?.(), []);
  const down = (id: string, text: string) => (e: React.PointerEvent) => {
    if (!gm || e.button !== 0 || (e.pointerType !== "mouse" && e.pointerType !== "pen")) return;
    const from = { x: e.clientX, y: e.clientY };
    let dragging = false;
    const off = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      stop.current = undefined;
      setGhost(undefined);
    };
    const move = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < 6) return;
        dragging = true;
        latest.current?.pick(id);
      }
      setGhost({ x: ev.clientX, y: ev.clientY, text });
    };
    const up = (ev: PointerEvent) => {
      const wasDragging = dragging;
      off();
      if (!wasDragging) return; // a plain click: the cell's own click selects it
      swallow.current = true;
      setTimeout(() => (swallow.current = false), 0);
      latest.current?.finish(dropTargetAt(ev.clientX, ev.clientY));
    };
    const cancel = () => {
      const wasDragging = dragging;
      off();
      if (wasDragging) latest.current?.cancel();
    };
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.stopPropagation();
      const wasDragging = dragging;
      cancel();
      // The button is still down: the click its release makes must not pick the piece up again.
      if (wasDragging)
        window.addEventListener(
          "pointerup",
          () => {
            swallow.current = true;
            setTimeout(() => (swallow.current = false), 0);
          },
          { once: true, capture: true }
        );
    };
    stop.current = off;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
  };
  return { ghost, down, swallowed: () => swallow.current };
}

function GridCellView({ cell, shared, color, gm, drag }: { cell: GridCell; shared: Shared; color: ReturnType<typeof useSelectionColor>; gm?: GridMove; drag: ReturnType<typeof useCellDrag> }) {
  const on = !!cell.pieceId && shared.selected === cell.pieceId;
  const name = `Row ${cell.row}, column ${cell.col}: ${cell.pieceId === null ? "empty" : cell.concealed ? "face down" : cell.lines.join(", ")}`;
  const base = "aspect-square min-w-0 overflow-hidden border text-xs leading-tight flex items-center justify-center text-center break-all p-0.5";
  const face = cell.pieceId === null ? "border-cc-line bg-cc-surface/40" : cell.concealed ? FACE_DOWN : "border-cc-muted bg-cc-surface";
  // hover shows the piece's id and every value the seat view sends for it.
  const tip = pieceSummary(cell.pieceId, cell.lines, cell.concealed);
  // a position the engine offers (its own list of cell keys, now or for the picked piece) is lit by its key; a tap or drop sends that key.
  if (gm?.litByKey && gm.lit?.has(cell.key)) {
    return (
      <button type="button" data-cell={cell.key} title={tip} data-drop-target data-position aria-label={`${name}, place here`} onClick={() => gm.finish(cell.key)} className={cn(base, face, "cursor-pointer", CELL_OFFERED)}>
        {cell.text}
      </button>
    );
  }
  // a cell the engine's preview lit for the picked piece is where it may be dropped (or tapped). Only the engine's list lights a cell.
  if (gm?.lit && !gm.litByKey && cell.pieceId && gm.lit.has(cell.pieceId) && !on) {
    const id = cell.pieceId;
    return (
      <button type="button" data-cell={cell.key} title={tip} {...pieceMark(id, cell.concealed)} data-drop-target aria-label={`${name}, move here`} onClick={() => gm.finish(id)} className={cn(base, face, "cursor-pointer", CELL_OFFERED)}>
        {cell.text}
      </button>
    );
  }
  if (!cell.offered || !cell.pieceId) {
    return (
      <div data-cell={cell.key} title={tip} data-cell-empty={cell.pieceId === null || undefined} role="img" aria-label={name} className={cn(base, face)}>
        {cell.text}
      </div>
    );
  }
  const id = cell.pieceId;
  return (
    <button
      type="button"
      data-cell={cell.key} title={tip}
      {...pieceMark(id, cell.concealed)}
      data-offered
      aria-pressed={on}
      aria-label={name}
      onClick={(e) => {
        if (drag.swallowed()) return e.preventDefault();
        shared.onSelect(id);
      }}
      onPointerDown={gm ? drag.down(id, cell.text) : undefined}
      style={on ? (cell.concealed ? faceDownSelectionStyle(color) : selectionStyle(color)) : undefined}
      className={cn(base, face, "cursor-pointer", gm && "select-none", on ? (cell.concealed ? FACE_DOWN_SELECTED : SELECTED_PIECE) : CELL_OFFERED)}
    >
      {cell.text}
    </button>
  );
}

/**
 * a card-shaped cell has the proportion of the table's own card face (CARD, 84 by 118 above; the standard face's viewBox is 70 by 98, the same 5 to 7),
 * and is never narrower than 72 px (a 9-letter name in bold 12 px type is about 65 px), so a unit's name and its chosen stats stay readable; a board wider than its box scrolls
 * sideways inside the box. A column is 76 px with its gap, so the cells of a wide board are 72 px.
 */
const CARD_CELL_ASPECT = "aspect-[84/118]";
const CARD_CELL_MIN = 72;
const CARD_CELL_COL = 76;

/** A declared grid's player accents: the first two players in the view's order; any other player has none. */
const OWNER_ACCENT = ["border-b-4 border-b-cc-purple", "border-b-4 border-b-cc-warn"];

/**
 * one cell of a grid the creator declared. The cell is the place's own piece (a tile); pieces of the listed inventories stand on it.
 * What it does follows the open prompt, never a rule of ours: a cell the engine's preview lit is where the picked piece may go (drop or tap);
 * a piece standing on it is picked up through the cell (tap or mouse drag) when the table may pick it up; otherwise the cell only shows.
 */
function DeclaredCellView({ cell, shared, color, gm, drag, wide, card, shows }: { cell: GridCell; shared: Shared; color: ReturnType<typeof useSelectionColor>; gm?: GridMove; drag: ReturnType<typeof useCellDrag>; wide?: boolean; card?: boolean; shows?: boolean }) {
  const here = cell.drawn?.[0];
  const ids = [cell.pieceId, ...(cell.drawn ?? []).map((d) => d.id)].filter((x): x is string => !!x);
  // whether the seat can read the piece with this id: a concealed one is marked by a handle, never its id.
  const concealedId = (id: string) => (cell.pieceId === id ? cell.concealed : !!cell.drawn?.find((d) => d.id === id)?.concealed);
  const content = here ? here.lines.join(", ") : cell.lines.length > 0 ? cell.lines.join(", ") : cell.concealed ? "face down" : "empty";
  const name = `Row ${cell.row}, column ${cell.col}: ${content}`;
  // a board of a declared size draws wide cells (68 by 56) so a unit's name fits on its lines without making the board taller than a square board; never under 44 px at phone width.
  const plain = here ? here.text : cell.text;
  // the values the creator ticked, for the piece standing on the cell, or for the cell's own piece when that is what the board draws.
  const shown = here?.stats ? { name: here.text, stats: here.stats } : !here ? cell.own : undefined;
  const square = !card && !!shown;
  const base = cn(card ? CARD_CELL_ASPECT : wide ? "aspect-[17/14] min-h-[var(--cell-min,0px)]" : "aspect-square", "min-w-0 overflow-hidden border text-xs leading-tight flex text-center [overflow-wrap:anywhere] p-0.5", card ? "flex-col items-center justify-start gap-0.5" : "items-center justify-center", square && "flex-col p-0 leading-[12px]", !card && wide && shows && "w-full");
  const face = cell.pieceId === null && !here ? "border-cc-line bg-cc-surface/40" : "border-cc-muted bg-cc-surface";
  const accent = here?.owner ? OWNER_ACCENT[here.owner.index] ?? "" : "";
  // On a board with ticked values a square cell is held to its column's width (w-full): at phone width the 44 px minimum height would otherwise widen it over
  // the next cell and hide the end of a value.
  // In a card-shaped cell: the name on top (two lines at most, then an ellipsis), then each value on its own line. In a square cell with ticked values: the
  // same order in three short lines (squareCellText). With neither, the cell reads as before. The whole values are in the accessible name.
  const fit = square ? squareCellText(shown!.stats) : undefined;
  const text: ReactNode = card && (here || shown) ? (
    <>
      <span data-cell-name className="line-clamp-2 w-full font-semibold">{shown?.name ?? plain}</span>
      {shown?.stats.map((s) => (
        <span key={s} data-cell-stat className="block w-full truncate">{s}</span>
      ))}
    </>
  ) : fit ? (
    <>
      <span data-cell-name className={cn("w-full font-semibold", fit.nameLines === 2 ? "line-clamp-2" : "block truncate")}>{shown!.name}</span>
      {fit.values.map((v) => (
        <span key={v.text} data-cell-stat className={cn("w-full", v.wrap ? "line-clamp-2" : "block truncate")}>{v.text}</span>
      ))}
    </>
  ) : plain;
  // hover shows the drawn piece's (or the cell's own piece's) id and every value the seat view sends for it.
  const tip = here ? pieceSummary(here.id, here.lines, here.concealed) : pieceSummary(cell.pieceId, cell.lines, cell.concealed);
  const litId = gm?.lit ? [...ids, ...(gm.litByKey ? [cell.key] : [])].find((id) => gm.lit!.has(id)) : undefined;
  const pickId = ids.slice(1).concat(ids.slice(0, 1)).find((id) => (gm?.canPick ? gm.canPick(id) : id === cell.pieceId ? cell.offered : !!here?.offered));
  const on = !!pickId && shared.selected === pickId;
  // Outlined only when the open prompt lists the piece (or the tile); a piece the table may merely pick up at an action choice is not "offered".
  const listed = pickId === cell.pieceId ? cell.offered : !!cell.drawn?.some((d) => d.id === pickId && d.offered);
  if (litId && !on) {
    return (
      <button type="button" data-cell={cell.key} title={tip} {...(litId === cell.key ? {} : pieceMark(litId, concealedId(litId)))} data-drop-target aria-label={`${name}, move here`} onClick={() => gm!.finish(litId)} className={cn(base, face, accent, "cursor-pointer", CELL_OFFERED)}>
        {text}
      </button>
    );
  }
  if (!pickId) {
    return (
      <div data-cell={cell.key} title={tip} data-cell-empty={cell.pieceId === null || !here || undefined} role="img" aria-label={name} className={cn(base, face, accent)}>
        {text}
      </div>
    );
  }
  return (
    <button
      type="button"
      data-cell={cell.key} title={tip}
      {...pieceMark(pickId, concealedId(pickId))}
      data-offered={listed || undefined}
      aria-pressed={on}
      aria-label={name}
      onClick={(e) => {
        if (drag.swallowed()) return e.preventDefault();
        shared.onSelect(pickId);
      }}
      onPointerDown={gm ? drag.down(pickId, plain) : undefined}
      style={on ? selectionStyle(color) : undefined}
      className={cn(base, face, accent, "cursor-pointer", gm && "select-none", on ? SELECTED_PIECE : listed ? CELL_OFFERED : "hover:border-cc-ink")}
    >
      {text}
    </button>
  );
}

function PlaceBox({ place, className, children }: { place: Place; className?: string; children: ReactNode }) {
  return (
    <div data-place={place.inventory} data-role={place.role} className={cn("flex flex-col gap-1 border-2 border-cc-line bg-cc-surface/60 p-2 min-w-[8rem]", className)} title={place.description}>
      <div className="text-xs font-semibold text-cc-ink">
        {place.label}
        {place.count !== undefined && <span className="ml-1 text-cc-muted">({place.count})</span>}
      </div>
      {place.gridProblem && (
        <p data-grid-problem className="text-xs text-cc-muted">
          {place.gridProblem}
        </p>
      )}
      {children}
    </div>
  );
}

/** a pile's face-up top, with the rest of the pile as backs showing behind it. */
function TopOfPile({ place, shared }: { place: Place; shared: Shared }) {
  return (
    <div data-top-revealed={place.count ?? ""} className="relative pr-2 pb-2">
      {[2, 1].map((i) => (
        <span key={i} aria-hidden className={cn(BACK, FACE_DOWN, "absolute")} style={{ left: 4 + i * 4, top: 4 + i * 3, display: i <= place.backs ? undefined : "none" }} />
      ))}
      <div className="relative">
        <CardRow place={place} shared={shared} />
      </div>
    </div>
  );
}

function CardRow({ place, shared }: { place: Place; shared: Shared }) {
  // Declared grids, and a piece held off the board that the engine places on it: a piece of this row may be lifted out onto a lit cell.
  const gm = shared.gridMove?.canPick ? shared.gridMove : undefined;
  const pd = shared.pieceDrop;
  // this seat's own visible hand can be rearranged (drag, sort); any other place is drawn in the engine's order.
  const row = useHandRow({
    inventory: place.inventory,
    ownerId: place.ownerId,
    ids: place.pieces.map((p) => p.id),
    view: shared.view,
    titleOf: (id) => pieceName(id, shared.view.gamepieces?.[id], shared.display),
    // on a declared grid a card of this hand can be dragged out onto a lit cell. The drop decides: a lit cell plays it, the hand rearranges, anywhere else cancels.
    gridDrag: gm?.canPick
      ? (id) =>
          gm.canPick!(id)
            ? {
                lift: () => gm.pick(id),
                end: (x, y, where) => {
                  if (where !== "outside") return void gm.cancel();
                  gm.finish(dropTargetAt(x, y));
                },
              }
            : undefined
      : // no grid and no layout: the card the open piece choice offers lifts like a tap and drops on what the engine lists.
        pd
        ? (id) =>
            pd.canLift(id)
              ? {
                  lift: () => pd.lift(id),
                  end: (x, y, where) => {
                    if (where !== "outside") return void pd.cancel();
                    pd.drop(pieceDropAt(x, y));
                  },
                }
              : undefined
        : undefined,
  });
  if (place.pieces.length === 0 && place.backs === 0) return countHidden(place) ? <HiddenStack /> : <p className="px-1 py-3 text-xs text-cc-muted">Empty</p>;
  const byId = new Map(place.pieces.map((p) => [p.id, p]));
  return (
    <>
      {row.bar}
      <div className={ROW}>
        {row.ids.map((id) => (
          <Card key={id} id={id} hidden={byId.get(id)!.hidden} offered={place.offered.includes(id)} drag={row.dragProps(id)} {...shared} />
        ))}
        {/* the pieces of a partial zone the view only counts; under a face-up top they are the backs behind it. */}
        {!place.topRevealed && !!place.unlisted && <Backs n={place.unlisted} />}
      </div>
    </>
  );
}

function Contents({ place, shared }: { place: Place; shared: Shared }) {
  if (place.grid) return <GridBoard place={place} shared={shared} />;
  if (place.partial && place.topRevealed) return <TopOfPile place={place} shared={shared} />;
  // Cards the seat view holds are cards (a hand is yours, books are everyone's); anything else is backs and a count.
  if (place.pieces.length > 0 && place.pieces.every((p) => !p.hidden)) return <CardRow place={place} shared={shared} />;
  if (place.backs > 0 && place.pieces.length === 0) return <Backs n={place.backs} stack={isDeckLike(place.inventory, place.label)} />;
  if (place.pieces.length > 0) return <CardRow place={place} shared={shared} />;
  if (countHidden(place)) return <HiddenStack />;
  return <p className="px-1 py-3 text-xs text-cc-muted">{place.count === 0 || place.count === undefined ? "Empty" : `${place.count}`}</p>;
}

/** A shared pile: a stack of backs with its count, or its open cards. */
function Pile({ place, shared }: { place: Place; shared: Shared }) {
  if (place.grid) {
    return (
      <PlaceBox place={place} className="items-start max-w-full">
        <GridBoard place={place} shared={shared} />
        <PopupFor place={place} shared={shared} />
      </PlaceBox>
    );
  }
  // a partial pile that shows any piece draws it, beside whatever stays unseen.
  const open = place.pieces.length > 0 && (place.partial ? place.pieces.some((p) => !p.hidden) : place.pieces.every((p) => !p.hidden));
  return (
    <PlaceBox place={place} className="items-start">
      {open ? (
        <>
          {place.topRevealed ? <TopOfPile place={place} shared={shared} /> : <CardRow place={place} shared={shared} />}
          <PopupFor place={place} shared={shared} />
        </>
      ) : place.backs > 0 ? (
        <div data-stack={place.backs} className="relative h-[126px] w-[96px] pt-1 pl-1">
          {[2, 1, 0].map((i) => (
            <span key={i} aria-hidden className={cn(BACK, FACE_DOWN, "absolute")} style={{ left: 4 + i * 4, top: 4 + i * 3, display: i < Math.min(3, place.backs) ? undefined : "none" }} />
          ))}
        </div>
      ) : countHidden(place) ? (
        <HiddenStack />
      ) : (
        <p className="px-1 py-3 text-xs text-cc-muted">Empty</p>
      )}
    </PlaceBox>
  );
}

function PlayerSection({ p, shared, className }: { p: GenericTable["players"][number]; shared: Shared; className?: string }) {
  const pick = shared.playerPick;
  const offered = !!pick?.offered.has(p.id);
  const on = offered && pick?.selected === p.id;
  const title = (
    <h2 className="text-sm font-semibold text-cc-ink">
      {p.label}
      {p.self ? " (you)" : ""}
    </h2>
  );
  return (
    <section data-player={p.id} data-self={p.self || undefined} className={cn("flex flex-col gap-2", p.self && "border-t-2 border-cc-line pt-3", className)}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {offered ? (
          <button
            type="button"
            data-player-target={p.id}
            data-offered
            aria-pressed={on}
            onClick={() => pick!.onSelect(p.id)}
            className={cn("cursor-pointer border-2 px-2 py-1 text-left", on ? SELECTED_PIECE : "border-cc-warn")}
          >
            {title}
          </button>
        ) : (
          title
        )}
        {p.turn && (
          <span data-turn className="text-xs font-semibold text-cc-warn-text">
            {p.self ? "your move" : "their move"}
          </span>
        )}
        {p.eliminated && <span className="text-xs text-cc-muted">out</span>}
        {p.values.map((v) => (
          <span key={v} className="text-xs text-cc-muted">
            {v}
          </span>
        ))}
      </div>
      {on && pick?.popup && <PieceActionStrip popup={pick.popup} />}
      <div className="flex flex-wrap gap-3">
        {p.places.map((pl) => (
          <PlaceBox key={pl.key} place={pl} className={pl.role === "hand" ? "flex-1 min-w-[12rem]" : undefined}>
            <Contents place={pl} shared={shared} />
            {pl.key === shared.choicesKey && <StripSlot />}
            <PopupFor place={pl} shared={shared} />
          </PlaceBox>
        ))}
      </div>
    </section>
  );
}

/** The technical part of the table, drawn only while the menu's Details switch is on (display.details). */
function TableDetails({ table }: { table: GenericTable }) {
  if (table.internal.length === 0 && table.gameValues.length === 0) return null;
  return (
    <section data-table-details className="text-xs">
      <h2 className="font-semibold text-cc-muted">Details</h2>
      <ul className="mt-1 flex flex-col gap-1">
        {table.internal.map((pl) => (
          <li key={pl.key}>
            {pl.label}
            {pl.count !== undefined ? ` (${pl.count})` : ""}
            {pl.description ? `: ${pl.description}` : ""}
          </li>
        ))}
        {table.gameValues.length > 0 && <li>Game values: {table.gameValues.join(" · ")}</li>}
      </ul>
    </section>
  );
}

/**
 * the table surface uses the whole width of the page, which is itself the full window width (with its side padding).
 */
export const WIDE_SURFACE = "w-full max-w-none";

export function GenericTableView({ table, view, display, cardFaces, selected, onSelect, heading, popup, playerPick, gridMove, pieceDrop, choicesZone }: { table: GenericTable } & Omit<Shared, "choicesKey"> & { heading?: ReactNode; choicesZone?: string }) {
  const shared: Shared = { view, display, cardFaces, selected, onSelect, popup, playerPick, gridMove, pieceDrop, choicesKey: choicesPlaceKey(table, choicesZone) };
  const others = table.players.filter((p) => !p.self);
  const mine = table.players.filter((p) => p.self);
  // At phone width (480 px) a seat that holds cards only it can see leads the table, then the shared piles it compares them with, then the other
  // seats' blocks. The order is drawn by CSS (order) at that width only; wider screens keep the order a card table reads (others, piles, you), and a
  // table whose controlled seat has no such hand is not reordered at any width.
  const lead = mine.some((p) => p.places.some((pl) => pl.role === "hand"));
  return (
    <Panel data-generic-table className={cn("flex flex-col gap-4", WIDE_SURFACE)}>
      {heading}
      {others.map((p) => (
        <PlayerSection key={p.id} p={p} shared={shared} />
      ))}
      {table.shared.length > 0 && (
        <div data-shared className={cn("flex flex-wrap gap-3", lead && "max-[480px]:order-[-1]")}>
          {table.shared.map((pl) => (
            <Pile key={pl.key} place={pl} shared={shared} />
          ))}
        </div>
      )}
      {mine.map((p) => (
        <PlayerSection key={p.id} p={p} shared={shared} className={lead ? "max-[480px]:order-[-2] max-[480px]:border-t-0 max-[480px]:pt-0" : undefined} />
      ))}
      {!!display?.details && <TableDetails table={table} />}
    </Panel>
  );
}

/** The table drawn for any game: the model built from this seat's view, drawn. Used when a game has no layout (or the layout asks for a readable table). */
export function ReadableTable({
  view,
  seat,
  display,
  cardFaces,
  frames,
  viewSeq,
  prompt,
  turn,
  over,
  selected,
  onSelect,
  popup,
  playerPick,
  gridMove,
  pieceDrop,
  grids,
  choicesZone,
}: {
  /** the layout's choicesZone (an inventory name), when it names one. */
  choicesZone?: string;
  /** The grids the config declares (inventory -> columns, rows, pieces); none draws every place as a row of cards. */
  grids?: GridDecls;
  view: ProjectedState;
  seat: string;
  over?: boolean;
  display?: GameDisplay | null;
  cardFaces?: StandardCardFaces | null;
  /** This seat's own state-change frames (what top-revealed piles are drawn from). */
  frames?: readonly SeatFrame[];
  /** The stateChangeSeq `view` already holds (newer top-changed frames redraw a pile's top). */
  viewSeq?: number;
  prompt?: IssuedPrompt;
  turn?: TurnInfo;
  selected?: string;
  onSelect: (id: string | undefined) => void;
  popup?: PiecePopup;
  playerPick?: PlayerPick;
  /** Direct board moves on the grid the open prompt is about; absent for every other prompt. */
  gridMove?: GridMove;
  /** card drag with no layout (see Shared.pieceDrop). */
  pieceDrop?: PieceDrop;
}) {
  const offered = useMemo(() => (prompt?.awaiting === seat && Array.isArray(prompt.options) ? prompt.options.filter((o): o is string => typeof o === "string" && !!view.gamepieces?.[o]) : []), [prompt, seat, view]);
  const optionIds = useMemo(() => offeredPieceIds(prompt, seat), [prompt, seat]);
  const table = useMemo(
    () => buildGenericTable({ view, seat, display, actors: turn?.actors, holdsPrompt: prompt?.awaiting === seat, over, offered, optionIds, frames, viewSeq, grids }),
    [view, seat, display, turn, prompt, offered, optionIds, over, frames, viewSeq, grids]
  );
  return <GenericTableView table={table} view={view} display={display} cardFaces={cardFaces} selected={selected} onSelect={(id) => onSelect(selected === id ? undefined : id)} popup={popup} playerPick={playerPick} gridMove={gridMove} pieceDrop={pieceDrop} choicesZone={choicesZone} />;
}
