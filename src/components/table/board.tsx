"use client";

// The layout-driven table: the regions placeTable (src/lib/play/place.ts)
// produced, top to bottom, as plain bordered cells. Generic: every game
// choice (which zones, which stats, which short labels) is in the layout.

import { useState } from "react";
import { ChevronDown, ChevronUp, Layers } from "lucide-react";

import { Section } from "@/components/kit/section";
import { cn } from "@/lib/utils";
import { classColorFor, type ClassColors, type CompactZone } from "@/lib/play/appearance";
import type { PlayLayout } from "@/lib/play/layout";
import {
  countOf,
  faceOf,
  isConcealed,
  partialOf,
  pieceStatsLine,
  pieceSubtitle,
  pieceTitle,
  slotsOf,
  unseenOf,
  visibleOf,
  type PlacedRegion,
  type PlacedTable,
  type PlacedZone,
  type StatsRow,
} from "@/lib/play/place";
import type { ProjectedState } from "@chaincraftgames/protocol";
import { ClassBorder } from "./class-border";
import { useSelectionColor } from "@/lib/play/preferences";
import { layoutCardFaces, resolveStandardCard } from "@/lib/play/card-face";
import { PlayingCardFace } from "./playing-card";
import { BoardSurface, FACE_DOWN, FACE_DOWN_SELECTED, faceDownSelectionStyle, REGION_LABEL, RegionBlock, SELECTED_PIECE, selectionStyle } from "./table-parts";
import { targetKey, type Target } from "@/lib/play/table-intent";
import { dropId, pieceClick } from "@/lib/play/table-drag";
import type { LifeMarker } from "@/lib/play/life-markers";
import { pieceStatusView, type PieceStatus } from "@/lib/play/status";
import { PlayerPortrait, TABLE_TARGET } from "./player-portrait";
import { DRAG_SOURCE, DRAGGABLE, DROP_OVER, NoticeBand, TableDnd, WithDrag, WithDrop, type DragBind, type TableDrag } from "./table-dnd";
import { FaceValue } from "./piece-face";
import { ControlsRegion, MessagesRegion, NotesRegion, ValueRegion } from "./table-regions";
import { StripSlot } from "./strip-slot";
import { choicesZoneKey } from "@/lib/play/choices-zone";
import type { TableContext } from "./use-table-intent";
import { useHandRow, type RowDragProps } from "./hand-arrange";
import { groupPieces } from "@/lib/play/zone-groups";
import { pieceMark } from "@/lib/play/handles";

const CELL = "w-28 min-h-14 border-2 p-2 text-xs";
// Inside a highlighted zone panel these keep their own click; everything else commits to the zone.
const KEEPS_OWN_CLICK = "[data-target='true'], [data-portrait-target='true'], [data-selection-strip], [data-pinned-strip], [data-inline-strip], [data-strip-toggle]";
// Hand and field cards: 5:7 portrait at one fixed size, never shrunk.
const CARD = "w-[120px] h-[168px] shrink-0 border-2 p-2 text-xs";
// One non-wrapping row that scrolls sideways inside its zone. The scrollbar is
// styled (same recipe as ChatInput) so it stays visible, which is the cue.
// A card's top in the compact strip: about a third of CARD's height, clipped by the card's own overflow.
const TOP = "w-[120px] h-10 shrink-0 border-2 px-2 py-1 text-xs";
// a zone the layout draws as square cells (dice): the piece's face, or its back.
const SQUARE = "w-14 h-14 shrink-0 border-2 text-xs";
// The strip's row of tops. Padding keeps a selected top's border and glow inside the scroller's box.
const STRIP_TOPS =
  "flex flex-1 min-w-0 flex-nowrap gap-2 overflow-x-auto px-2 py-2 [&::-webkit-scrollbar]:h-2 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-cc-ink/30 [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-cc-ink/50";
const CARD_ROW =
  "flex flex-nowrap gap-2 overflow-x-auto pb-2 max-w-full [&::-webkit-scrollbar]:h-2 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-cc-ink/30 [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-cc-ink/50";
// on a live table, room inside the scrolling row for a target's
// outline (TABLE_TARGET: 2 px wide at a 2 px offset), which the row would
// otherwise crop at its top and sides.
const TARGET_ROOM = "px-2 pt-2";
// how much of each card shows in a stack (its title line), in px.
const STACK_STEP = 28;

/**
 * a muted piece (muted exactly when the layout's
 * pieceStatus mapping says so). Grey under the text, which keeps its own dark
 * color; a lit target's background and outline (TABLE_TARGET) are applied
 * after it and win.
 */
export const MUTED = "bg-cc-line/40";
/** One status label: plain text in a white box, readable on a muted card. */
const STATUS_LABEL = "border border-cc-ink bg-cc-surface px-1 leading-4 text-cc-muted";

/** The status labels of a piece, all at once, in the layout mapping's order. */
function StatusLabels({ statuses }: { statuses: readonly PieceStatus[] }) {
  if (statuses.length === 0) return null;
  return (
    <span data-statuses className="flex flex-col items-start gap-0.5">
      {statuses.map((s) => (
        <span key={s.key} data-status={s.key} className={STATUS_LABEL}>
          {s.text}
        </span>
      ))}
    </span>
  );
}

/** A piece's tooltip: its full title when clipped, and on a compact top its status labels. */
export function pieceTooltip(title: string, clipped: boolean, statusText: string): string | undefined {
  const parts = [clipped ? title : "", statusText].filter(Boolean);
  return parts.length ? parts.join(" · ") : undefined;
}

/** Compact mode as the zones see it. */
export interface CompactStrips {
  /** The seat being viewed; compactZones owners resolve against it. */
  seat: string;
  /** The appearance file's compactZones: the only zones drawn as a strip. */
  zones: CompactZone[];
  /** Expanded strips by zone key. In memory only. */
  expanded: Record<string, boolean>;
  toggle: (zoneKey: string) => void;
}

interface PieceProps {
  view: ProjectedState;
  layout: PlayLayout | null;
  selected?: string;
  onSelect: (id: string) => void;
  /** Hand and field zones: 5:7 cards in one scrolling row. Other zones keep the wrapping cells. */
  portrait?: boolean;
  /** The game's class colors; a piece the seat view gives an unmapped class, or none, stays grey. */
  classColors?: ClassColors;
  /** The piece property whose value picks a class color (the config's appearance names it). */
  classProperty?: string;
  /** Set while the table is compact; absent otherwise, and the zones draw as before. */
  strip?: CompactStrips;
  /** card-first targets; absent, the table draws and selects as before. */
  targets?: TableTargets;
  /** life-change markers showing now, by player id; absent, portraits draw as before. */
  lifeMarkers?: Record<string, readonly LifeMarker[]>;
  /**
   * these zones are the highlighted target of the selected piece
   * (a creature onto Your field). A click on an unhighlighted piece in them
   * goes to the zone instead of selecting the piece.
   */
  zoneTarget?: boolean;
  /** the Board has drag on; pieces and lit targets bind to it. Off, nothing drag-related renders. */
  dnd?: boolean;
  /** the zone draws square cells (layout `cells: "square"`). */
  square?: boolean;
  /** the key of the zone whose cell holds this seat's choices (src/lib/play/choices-zone.ts); absent, they stay in the bottom bar. */
  choicesKey?: string;
}

/** Card-first play on the table: highlighted targets and the card-local strip. */
export interface TableTargets {
  /** targetKey of every highlighted target. */
  keys: ReadonlySet<string>;
  /** A click on a highlighted target. */
  onTarget: (target: Target) => void;
  /** The selected (armed) piece the highlights belong to; its zone draws the strip, and the strip itself. */
  stripFor?: string;
  strip?: React.ReactNode;
  /** the shown seat's own turn, messages and prompt controls, for the controls and messages regions. */
  context?: TableContext;
}

/**
 * Whether a placed zone matches a compactZones entry: the same
 * inventory id, and its owner role resolved against the viewed seat as
 * layouts resolve it (place.ts ownersOf). Configuration alone decides; what
 * the zone holds, hidden or not, plays no part.
 */
export function isCompactZone(zone: Pick<PlacedZone, "inventory" | "ownerId">, seat: string, zones: readonly CompactZone[]): boolean {
  const role = zone.ownerId === undefined ? "game" : zone.ownerId === seat ? "self" : "opponent";
  return zones.some((z) => z.inventory === zone.inventory && z.owner === role);
}

function Quiet({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-cc-muted">{children}</p>;
}

/**
 * a zone the layout places always shows, even with nothing in it: a dashed, card-sized area with the zone's name, so it reads as a
 * place a piece can be dropped. (Only the automatic table drops a zone that holds nothing: generic-table.ts.)
 */
function EmptyArea({ label, cell, slim }: { label: string; cell: string; slim?: boolean }) {
  // slim (the layout's slimEmpty): one low bar across the zone. The region around it is still the whole drop target.
  if (slim) {
    return (
      <div data-empty-zone data-slim className="flex min-h-12 w-full items-center justify-center gap-2 border-2 border-dashed border-cc-line text-center text-xs text-cc-muted">
        <span className="font-semibold">{label}</span>
        <span>empty</span>
      </div>
    );
  }
  return (
    <div data-empty-zone className={cn(cell, "flex flex-col items-center justify-center gap-1 border-dashed border-cc-line text-center text-cc-muted")}>
      <span className="font-semibold">{label}</span>
      <span>empty</span>
    </div>
  );
}

/** how many backs a tight stack shows behind its top one. */
const STACK_DEPTH = 3;
/** the room a stack of cells of this size needs: the cell plus the offsets of the backs behind it. */
const STACK_SIZE: Record<"card" | "square", { w: number; h: number }> = { card: { w: 120, h: 168 }, square: { w: 56, h: 56 } };

/** face-down pieces as one tight pile, with the count beside it. */
function BackStack({ n, cell, square }: { n: number; cell: string; square: boolean }) {
  const shown = Math.min(n, STACK_DEPTH + 1);
  const size = STACK_SIZE[square ? "square" : "card"];
  return (
    <div data-stack={n} className="flex items-center gap-2 pl-1 pt-1">
      <div className="relative shrink-0" style={{ width: size.w + STACK_DEPTH * 3 + 2, height: size.h + STACK_DEPTH * 3 + 2 }}>
        {Array.from({ length: shown }, (_, i) => shown - 1 - i).map((i) => (
          <div key={i} aria-hidden className={cn(cell, FACE_DOWN, "absolute")} style={{ left: i * 3, top: i * 3 }} />
        ))}
      </div>
      <span className="text-sm font-semibold">{n}</span>
      <span className="sr-only">{`${n} hidden ${n === 1 ? "piece" : "pieces"}`}</span>
    </div>
  );
}

/** the zone's own choice (pile) only: a face-down zone the layout does not call a stack stays as drawn. */
const stacked = (zone: PlacedZone) => zone.pile === "stack";

/** A piece the seat view hides, drawn face-down: no name, cost, art or id, whatever the engine knows. */
function HiddenPiece({
  id,
  selected,
  onSelect,
  size,
  zoneTarget,
}: {
  id: string;
  selected: boolean;
  onSelect: (id: string) => void;
  size: string;
  zoneTarget?: boolean;
}) {
  const selectionColor = useSelectionColor();
  return (
    <button
      type="button"
      // the id of a piece this seat cannot read never goes into the page (an id can spell the card): a handle stands for it.
      {...pieceMark(id, true)}
      aria-pressed={selected}
      aria-label="Hidden card"
      // inside a highlighted zone the click goes on to the zone.
      onClick={() => pieceClick(false, !!zoneTarget) === "select" && onSelect(id)}
      style={selected ? faceDownSelectionStyle(selectionColor) : undefined}
      className={cn(size, FACE_DOWN, selected && FACE_DOWN_SELECTED, "cursor-pointer")}
    />
  );
}

function PieceCell(props: PieceProps & { id: string; top?: boolean; arrange?: RowDragProps }) {
  const { id, view, targets, dnd } = props;
  const target = { kind: "piece", id } as const;
  const isTarget = !!targets?.keys.has(targetKey(target));
  // a piece this seat can play now drags; a highlighted piece takes a drop.
  return (
    <WithDrag on={!!dnd && !!view.gamepieces?.[id]} pieceId={id} drop={{ id: dropId(target), target, lit: isTarget }}>
      {(bind) => <PieceButton {...props} isTarget={isTarget} bind={bind} />}
    </WithDrag>
  );
}

function PieceButton({
  id,
  view,
  layout,
  selected,
  onSelect,
  portrait,
  classColors,
  classProperty,
  top,
  targets,
  zoneTarget,
  isTarget,
  bind,
  square,
  arrange,
}: PieceProps & { id: string; top?: boolean; isTarget: boolean; bind?: DragBind; arrange?: RowDragProps }) {
  const selectionColor = useSelectionColor();
  const piece = view.gamepieces?.[id];
  // a piece the view omits, or holds with nothing readable on it (face down), is drawn as a back and never named.
  if (!piece || isConcealed(piece)) {
    return (
      <HiddenPiece
        id={id}
        selected={selected === id}
        onSelect={onSelect}
        size={square ? SQUARE : top ? TOP : portrait ? CARD : "w-28 h-14 shrink-0 border-2"}
        zoneTarget={zoneTarget}
      />
    );
  }
  const classColor = classColorFor(classColors, classProperty ? piece?.properties?.[classProperty] : undefined);
  const subtitle = pieceSubtitle(view, id, layout);
  const stats = pieceStatsLine(view, id, layout);
  const title = pieceTitle(view, id, layout);
  // read from this render's seat view only, so each label clears exactly when its property does.
  // which labels, and what mutes, come from the layout's pieceStatus mapping for this piece type.
  const { statuses, muted, meaning } = pieceStatusView(piece.properties, piece.typeId, layout);
  const statusText = statuses.map((s) => s.text).join(", ");
  // the piece's face value exactly as the seat view sends it, drawn the layout's way.
  const faceStyle = layout?.pieceFaces?.[piece.typeId];
  const face = faceStyle ? faceOf(piece) : undefined;
  if (square) {
    return (
      <button
        type="button"
        data-piece={id}
        data-face={face}
        aria-pressed={selected === id}
        aria-label={face !== undefined ? `${title}: ${face}` : title}
        title={title}
        onClick={() => pieceClick(false, !!zoneTarget) === "select" && onSelect(id)}
        style={selected === id ? selectionStyle(selectionColor) : undefined}
        className={cn(
          SQUARE,
          "flex items-center justify-center text-center bg-cc-surface cursor-pointer",
          // a long word on a die fits on one line instead of breaking in the middle.
          typeof face === "string" && /\S{8}/.test(face) && "text-[10px]",
          selected === id ? SELECTED_PIECE : "border-cc-line hover:border-cc-ink"
        )}
      >
        {face !== undefined ? <FaceValue value={face} style={faceStyle} size={40} /> : <span className="line-clamp-2 break-all px-0.5">{title}</span>}
      </button>
    );
  }
  // a piece the layout declares a standard card for, in a full-size cell, draws as that card (same button, handlers and
  // selection look); the compact top and the square cell keep the plain look.
  const std = !top ? resolveStandardCard(piece, layoutCardFaces(layout)) : null;
  return (
    <button
      type="button"
      ref={bind?.setNodeRef}
      {...bind?.listeners}
      {...arrange}
      data-piece={id}
      data-target={isTarget ? "true" : undefined}
      data-draggable={bind?.draggable ? "true" : undefined}
      data-drop-target={bind?.droppable ? "true" : undefined}
      data-muted={muted ? "true" : undefined}
      aria-pressed={selected === id}
      aria-label={std ? [std.name, statusText, isTarget ? "target" : ""].filter(Boolean).join(", ") : isTarget ? [title, statusText, "target"].filter(Boolean).join(", ") : undefined}
      data-card-face={std ? "standard" : undefined}
      onClick={() => {
        const to = pieceClick(isTarget, !!zoneTarget);
        if (to === "target") targets!.onTarget({ kind: "piece", id });
        else if (to === "select") onSelect(id);
        // "zone": the click goes on to the highlighted zone around this piece.
      }}
      title={std ? std.name : pieceTooltip(title, !!(portrait || top) && title.length > 18, top ? statusText : "")}
      style={selected === id ? selectionStyle(selectionColor) : undefined}
      className={cn(
        top ? cn(TOP, "overflow-hidden") : portrait ? cn(CARD, "overflow-hidden") : CELL,
        std && "p-0",
        "flex flex-col items-start gap-1 text-left bg-cc-surface cursor-pointer",
        selected === id ? SELECTED_PIECE : "border-cc-line hover:border-cc-ink",
        (classColor || bind?.notice) && "relative",
        // Before the highlights, so a lit target's own background and outline win over the muted one.
        muted && MUTED,
        isTarget && TABLE_TARGET,
        bind?.draggable && DRAGGABLE,
        bind?.dragging && DRAG_SOURCE,
        bind?.over && DROP_OVER
      )}
    >
      <ClassBorder color={classColor} />
      {bind?.notice && <NoticeBand text={bind.notice} />}
      {std ? (
        <PlayingCardFace card={std} />
      ) : (
        <span className={cn("font-semibold break-words", top ? "line-clamp-1" : portrait && (statuses.length ? "line-clamp-2" : "line-clamp-4"))}>
          {title}
        </span>
      )}
      {!top && !std && subtitle && <span className="break-words">{subtitle}</span>}
      {/* A top has no room: its labels are in the tooltip and read out here. */}
      {top ? statusText && <span className="sr-only">{statusText}</span> : <StatusLabels statuses={statuses} />}
      {meaning && <span className="sr-only">{meaning}</span>}
      {face !== undefined && <FaceValue value={face} style={faceStyle} size={top ? 20 : 32} />}
      {!std && stats && <span className={portrait && !top ? "mt-auto" : undefined}>{stats}</span>}
    </button>
  );
}

/**
 * The compact strip for a zone the appearance file lists in
 * compactZones: the count (always visible), a row of card tops, and
 * a chevron on the right edge that opens the zone as full cards and closes it
 * again. A count-only zone has no pieces to draw, so its strip is the count
 * alone, and opened it is decorative backs drawn from the count. A top that
 * the view sends data for shows only what the view sends; a hidden one is
 * face-down. Opening or closing is display only.
 */
function CompactStrip({ zone, ...piece }: PieceProps & { zone: PlacedZone }) {
  const strip = piece.strip!;
  const open = !!strip.expanded[zone.key];
  const n = countOf(zone.data) ?? 0;
  const part = partialOf(zone.data);
  const slots = part ? visibleOf(part).map((v) => ({ key: String(v.at), id: v.pieceId })) : slotsOf(zone.data);
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <div data-compact-strip={zone.key} data-open={open ? "true" : "false"} className="flex flex-col gap-2">
      <div className={cn("flex items-stretch gap-2", open ? "min-h-8" : "min-h-14")}>
        <span data-strip-count={n} className="shrink-0 self-center text-xs font-semibold">
          {`${n} ${n === 1 ? "piece" : "pieces"}`}
        </span>
        {!open && slots ? (
          <div data-strip-tops className={STRIP_TOPS}>
            {slots.map(({ key, id }) => (id === null ? null : <PieceCell key={key} id={id} {...piece} top />))}
          </div>
        ) : (
          <div className="flex-1" />
        )}
        <button
          type="button"
          data-strip-toggle
          aria-expanded={open}
          aria-label={`${open ? "Collapse" : "Expand"} ${zone.label}`}
          onClick={() => strip.toggle(zone.key)}
          className="shrink-0 w-8 flex items-center justify-center border-2 border-cc-line hover:border-cc-ink bg-cc-surface cursor-pointer"
        >
          <Chevron size={16} aria-hidden />
        </button>
      </div>
      {open && <ZoneCells zone={zone} noStrip backs {...piece} />}
    </div>
  );
}

// backs: an opened strip draws a count-only zone as backs whatever the layout's countOnly.
function ZoneCells({ zone, noStrip, backs, ...piece }: PieceProps & { zone: PlacedZone; noStrip?: boolean; backs?: boolean }) {
  const d = zone.data;
  const { strip } = piece;
  // this seat's own visible hand can be rearranged (drag, sort), but not where the table has its own card drag (dnd),
  // in a compact strip, as square cells, or where a slot is empty.
  const listed = "redacted" in d ? null : slotsOf(d);
  const row = useHandRow({
    inventory: zone.inventory,
    ownerId: zone.ownerId,
    ids: listed?.flatMap((s) => (s.id === null ? [] : [s.id])) ?? [],
    view: piece.view,
    titleOf: (id) => pieceTitle(piece.view, id, piece.layout),
    naming: { layout: piece.layout },
    enabled: !piece.dnd && !piece.strip && zone.cells !== "square" && !!listed && listed.every((s) => s.id !== null),
  });
  // A listed zone with nothing to count (empty, or hidden with no count) stays the quiet text below.
  if (!noStrip && piece.portrait && strip && isCompactZone(zone, strip.seat, strip.zones) && (countOf(d) ?? 0) > 0) {
    return <CompactStrip zone={zone} {...piece} />;
  }
  const square = zone.cells === "square";
  const cell = square ? SQUARE : piece.portrait ? CARD : CELL;
  const rowClass = square ? "flex flex-wrap gap-2" : piece.portrait ? cn(CARD_ROW, piece.targets && TARGET_ROOM) : "flex flex-wrap gap-2";
  // a partial zone: the pieces this view shows, face up and first (a stack's top leads), then the rest as the layout draws a
  // count (backs, or in words), with the zone's count when the view gives one.
  const part = partialOf(d);
  if (part) {
    const shown = visibleOf(part);
    const unseen = unseenOf(part);
    const asBacks = zone.countOnly === "backs" || !!backs;
    return (
      <div data-partial={part.structure} className="flex flex-col gap-1">
        <div className={rowClass}>
          {shown.map((v) => (
            <PieceCell key={v.pieceId} id={v.pieceId} {...piece} square={square} />
          ))}
          {unseen > 0 && asBacks && <span className="sr-only">{`${unseen} hidden ${unseen === 1 ? "piece" : "pieces"}`}</span>}
          {asBacks && Array.from({ length: unseen }, (_, i) => <div key={i} aria-hidden className={cn(cell, FACE_DOWN)} />)}
        </div>
        {part.count !== undefined && (
          <p data-partial-count={part.count} className="text-xs text-cc-muted">
            {`${part.count} ${part.count === 1 ? "piece" : "pieces"}`}
          </p>
        )}
      </div>
    );
  }
  if ("redacted" in d) {
    if (d.redacted !== "count-only") return <Quiet>hidden</Quiet>;
    // a placed zone with nothing in it is still drawn, as a place to drop.
    if (d.count === 0) return <EmptyArea label={zone.label} cell={cell} slim={zone.slimEmpty} />;
    if ((zone.countOnly === "text" && !backs) && !(zone.pile === "stack")) {
      return <Quiet>{`hidden, ${d.count} ${d.count === 1 ? "piece" : "pieces"}`}</Quiet>;
    }
    // pieces of this owner the seat view holds outside any listed zone (revealed to this seat), then the rest as backs.
    const revealed = zone.revealed ?? [];
    const backsLeft = Math.max(0, d.count - revealed.length);
    // a zone drawn as a stack is one tight pile (a zone with revealed pieces keeps its row: those cards are shown).
    if (revealed.length === 0 && stacked(zone) && cell !== CELL) return <BackStack n={backsLeft} cell={cell} square={square} />;
    const row = (
      <div className={rowClass}>
        <span className="sr-only">{`${backsLeft} hidden ${backsLeft === 1 ? "piece" : "pieces"}`}</span>
        {revealed.map((id) => (
          <PieceCell key={id} id={id} {...piece} square={square} />
        ))}
        {Array.from({ length: backsLeft }, (_, i) => (
          <div key={i} aria-hidden className={cn(cell, FACE_DOWN)} />
        ))}
      </div>
    );
    // Nothing revealed: exactly the row as before.
    if (revealed.length === 0) return row;
    return (
      <div className="flex flex-col gap-1">
        {row}
        <p data-revealed-note className="text-xs text-cc-muted">
          {`${revealed.length} shown to you by the game`}
        </p>
      </div>
    );
  }
  const slots = slotsOf(d) ?? [];
  if (slots.length === 0) return <EmptyArea label={zone.label} cell={cell} slim={zone.slimEmpty} />;
  if (row.active) {
    return (
      <div className="flex flex-col gap-1">
        {row.bar}
        <div className={rowClass}>
          {row.ids.map((id) => (
            <PieceCell key={id} id={id} {...piece} square={square} arrange={row.dragProps(id)} />
          ))}
        </div>
      </div>
    );
  }
  // the layout says this zone's pieces draw as stacks by a piece property; every card stays its own button.
  if (zone.groupBy && piece.portrait && !square && slots.every((s) => s.id !== null)) {
    const groups = groupPieces(slots.map((s) => s.id as string), piece.view, zone.groupBy);
    return (
      <div data-grouped={zone.groupBy} className={cn("flex flex-wrap items-start gap-4", piece.targets && TARGET_ROOM)}>
        {groups.map((g) => (
          <div
            key={g.value ?? `solo:${g.ids[0]}`}
            data-group={g.value ?? undefined}
            data-group-size={g.ids.length}
            role="group"
            aria-label={g.value !== undefined ? `${g.ids.length} cards, ${zone.groupBy} ${g.value}` : undefined}
            className="relative shrink-0"
            style={{ width: 120, height: 168 + (g.ids.length - 1) * STACK_STEP }}
          >
            {g.ids.map((id, i) => (
              <div key={id} className="absolute left-0" style={{ top: i * STACK_STEP, zIndex: piece.selected === id ? 20 : i + 1 }}>
                <PieceCell id={id} {...piece} />
              </div>
            ))}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className={rowClass}>
      {slots.map(({ key, id }) =>
        id === null ? (
          <div key={key} className={cn(cell, "border-dashed border-cc-line text-cc-muted")}>
            empty slot
          </div>
        ) : (
          <PieceCell key={key} id={id} {...piece} square={square} />
        )
      )}
    </div>
  );
}

function Zones({
  zones,
  labelled = zones.length > 1,
  ...piece
}: PieceProps & { zones: PlacedZone[]; labelled?: boolean }) {
  // A region with one zone needs no second heading.
  if (!labelled) return <ZoneCells zone={zones[0]} {...piece} />;
  return (
    <div className="flex flex-col gap-3">
      {zones.map((zone) => (
        <div key={zone.key} className="flex flex-col gap-1">
          <h3 className="text-xs font-semibold">{zone.label}</h3>
          <ZoneCells zone={zone} {...piece} />
        </div>
      ))}
    </div>
  );
}

function StatsLine({ row }: { row: StatsRow }) {
  const parts = [`${row.playerId}${row.self ? " (you)" : ""}`, ...row.items, ...(row.eliminated ? ["eliminated"] : [])];
  return <p className="text-xs">{parts.join(" · ")}</p>;
}

/**
 * A stats region drawn inside the hand it is attached to: the
 * player line, then one stat per line beside the cells (md and up), or the
 * same stats wrapped on lines directly above the cells on a phone.
 */
/** A stats row drawn as a portrait, then its remaining items. */
function PortraitRow({
  row,
  classColors,
  targets,
  lifeMarkers,
  dnd,
}: {
  row: StatsRow;
  classColors?: ClassColors;
  targets?: TableTargets;
  lifeMarkers?: Record<string, readonly LifeMarker[]>;
  dnd?: boolean;
}) {
  const target = { kind: "portrait", playerId: row.playerId } as const;
  const isTarget = !!targets?.keys.has(targetKey(target));
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {/* a highlighted portrait takes a drop. */}
      <WithDrop on={!!dnd} id={dropId(target)} target={target} lit={isTarget}>
        {(bind) => (
          <PlayerPortrait
            row={row}
            classColors={classColors}
            target={isTarget}
            onTarget={isTarget ? () => targets!.onTarget(target) : undefined}
            markers={lifeMarkers?.[row.playerId]}
            dropRef={bind?.setNodeRef}
            dropTarget={bind?.droppable}
            dropOver={bind?.over}
          />
        )}
      </WithDrop>
      {row.items.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
          {row.items.map((item) => (
            <span key={item}>{item}</span>
          ))}
        </div>
      )}
    </div>
  );
}

function AttachedStats({
  region,
  classColors,
  targets,
  lifeMarkers,
  dnd,
}: {
  region: Extract<PlacedRegion, { kind: "stats" }>;
  classColors?: ClassColors;
  targets?: TableTargets;
  lifeMarkers?: Record<string, readonly LifeMarker[]>;
  dnd?: boolean;
}) {
  // A player with nothing to show gets no block (a portrait always shows its player).
  const rows = region.rows.filter((row) => row.portrait || row.items.length > 0 || row.eliminated);
  if (rows.length === 0) return null;
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1" data-stats-for={region.attachTo}>
      {rows.map((row) =>
        row.portrait ? (
          <PortraitRow key={row.playerId} row={row} classColors={classColors} targets={targets} lifeMarkers={lifeMarkers} dnd={dnd} />
        ) : (
        <div key={row.playerId} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <p className="text-xs font-semibold">
            {row.playerId}
            {row.self ? " (you)" : ""}
            {row.eliminated ? " · eliminated" : ""}
          </p>
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
            {row.items.map((item) => (
              <span key={item}>{item}</span>
            ))}
          </div>
        </div>
        )
      )}
    </div>
  );
}

/**
 * the players region. One block per player in seat order: the
 * table's name for the player, "(you)" on this seat's own block, "turn" while
 * the server's turn names the player, "out" when the view marks the player
 * eliminated, the piece count, and the player's own zone drawn as any zone is
 * (this seat's pieces, revealed pieces, backs). "You are <name>" heads it.
 */
function PlayersRegion({ region, ...piece }: PieceProps & { region: Extract<PlacedRegion, { kind: "players" }> }) {
  const ctx = piece.targets?.context;
  const me = region.rows.find((r) => r.self);
  const acting = (id: string) => (id === ctx?.seat && ctx?.holdsPrompt) || !!ctx?.turn?.actors.includes(id);
  return (
    <RegionBlock data-players-region className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className={REGION_LABEL}>{region.label}</h2>
        {me && (
          <p data-you-are className="text-sm font-semibold">
            You are {me.label}
          </p>
        )}
      </div>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {region.rows.map((row) => (
          <div
            key={row.playerId}
            data-player-block={row.playerId}
            data-self={row.self ? "true" : undefined}
            className={cn("flex flex-col gap-2 border-2 bg-cc-surface p-2", row.self ? "border-cc-ink" : "border-cc-line", row.eliminated && MUTED)}
          >
            <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
              <span className="text-sm font-semibold">
                {row.label}
                {row.self ? " (you)" : ""}
              </span>
              {row.label !== row.playerId && <span className="text-cc-muted">{row.playerId}</span>}
              {row.count && <span>{row.count}</span>}
              {!row.eliminated && !ctx?.outcome && acting(row.playerId) && (
                <span data-acting className="border border-cc-ink px-1 font-semibold text-cc-ink">
                  turn
                </span>
              )}
              {row.eliminated && <span className="font-semibold">out</span>}
            </div>
            {row.zone && <ZoneCells zone={row.zone} {...piece} />}
            {row.zone && row.zone.key === piece.choicesKey && <StripSlot />}
          </div>
        ))}
      </div>
    </RegionBlock>
  );
}

function Region({
  region,
  attached,
  labels,
  ...piece
}: PieceProps & { region: PlacedRegion; attached: Extract<PlacedRegion, { kind: "stats" }>[]; labels?: Record<string, string> }) {
  // one block per player, in seat order.
  if (region.kind === "players") return <PlayersRegion region={region} {...piece} />;
  // the regions that read game properties, the seat's own context, or the layout's words.
  if (region.kind === "value") return <ValueRegion label={region.label} parts={region.parts} message={region.message} context={piece.targets?.context} />;
  if (region.kind === "controls") {
    const ctx = piece.targets?.context;
    return <ControlsRegion label={region.label} context={ctx} promptKey={ctx?.promptId !== undefined ? String(ctx.promptId) : undefined} labels={labels} />;
  }
  if (region.kind === "messages") return <MessagesRegion label={region.label} count={region.count} context={piece.targets?.context} />;
  if (region.kind === "notes") return <NotesRegion label={region.label} notes={region.notes} />;
  if (region.kind === "stats") {
    return (
      <RegionBlock className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h2 className={REGION_LABEL}>{region.label}</h2>
        <div className="flex flex-col gap-1">
          {region.rows.map((row) =>
            row.portrait ? (
              <PortraitRow
                key={row.playerId}
                row={row}
                classColors={piece.classColors}
                targets={piece.targets}
                lifeMarkers={piece.lifeMarkers}
                dnd={piece.dnd}
              />
            ) : (
              <StatsLine key={row.playerId} row={row} />
            )
          )}
        </div>
      </RegionBlock>
    );
  }
  const heading = <h2 className={REGION_LABEL}>{region.label}</h2>;
  // Zone title and attached player stats share one compact strip above the
  // cards (full width, wrapping on a narrow screen); the card row never wraps.
  const blocks = attached.map((a) => (
    <AttachedStats key={a.id} region={a} classColors={piece.classColors} targets={piece.targets} lifeMarkers={piece.lifeMarkers} dnd={piece.dnd} />
  ));
  // a zone of this region is the place a selected piece goes (a creature onto the field).
  const targets = piece.targets;
  const zoneTarget = targets
    ? region.zones
        .filter((z) => z.ownerId !== undefined)
        .map((z) => ({ kind: "zone", inventory: z.inventory, ownerId: z.ownerId! }) as const)
        .find((t) => targets.keys.has(targetKey(t)))
    : undefined;
  const commitZone = zoneTarget ? () => targets!.onTarget(zoneTarget) : undefined;
  // The card-local strip goes under the zone that holds the selected piece.
  const holdsStrip =
    !!targets?.strip && !!targets.stripFor && region.zones.some((z) => slotsOf(z.data)?.some((s) => s.id === targets.stripFor));
  // the highlighted zone panel takes a drop anywhere inside it (a lit card or portrait inside wins, smallest first).
  return (
    <WithDrop on={!!piece.dnd} id={zoneTarget ? dropId(zoneTarget) : `drop:region:${region.id}`} target={zoneTarget} lit={!!zoneTarget}>
      {(bind) => (
        <RegionBlock
          ref={bind?.setNodeRef}
          className={cn("flex flex-col gap-2", commitZone && TABLE_TARGET, bind?.over && DROP_OVER)}
          data-hand-panel={blocks.length ? region.id : undefined}
          data-zone-target={commitZone ? "true" : undefined}
          data-drop-target={bind?.droppable ? "true" : undefined}
          role={commitZone ? "button" : undefined}
          tabIndex={commitZone ? 0 : undefined}
          aria-label={commitZone ? `${region.label}, target` : undefined}
          onClick={
            commitZone
              ? (e: React.MouseEvent) => {
                  // an unhighlighted piece in the zone passes its click on to the zone, so it commits here.
                  // A highlighted target inside keeps its own click, and the strip's and the zone's own controls keep theirs.
                  if (e.target instanceof Element && e.target.closest(KEEPS_OWN_CLICK)) return;
                  commitZone();
                }
              : undefined
          }
          onKeyDown={
            commitZone
              ? (e: React.KeyboardEvent) => {
                  if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    commitZone();
                  }
                }
              : undefined
          }
        >
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1" data-hand-side={blocks.length ? region.id : undefined}>
            {heading}
            {commitZone && <span className="text-xs font-semibold">Play here</span>}
            {blocks}
          </div>
          <div className="min-w-0" data-hand-cards={blocks.length ? region.id : undefined}>
            <Zones zones={region.zones} portrait {...piece} zoneTarget={!!commitZone} />
          </div>
          {region.zones.some((z) => z.key === piece.choicesKey) && <StripSlot />}
          {holdsStrip && targets!.strip}
        </RegionBlock>
      )}
    </WithDrop>
  );
}

export function Board({
  table,
  compact = false,
  compactZones,
  seat,
  drag,
  ...piece
}: Omit<PieceProps, "strip" | "zoneTarget" | "dnd"> & {
  table: PlacedTable;
  compact?: boolean;
  compactZones?: CompactZone[];
  seat?: string;
  /** drag on the card-first path; absent (replay, Load state, no seat), the table only clicks. */
  drag?: TableDrag;
}) {
  // Which compact strips are open, by zone key. In memory only.
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  // No compactZones: compact only tightens the spacing and nothing collapses.
  const strip: CompactStrips | undefined =
    compact && seat !== undefined
      ? { seat, zones: compactZones ?? [], expanded, toggle: (key) => setExpanded((e) => ({ ...e, [key]: !e[key] })) }
      : undefined;
  // the cell that holds this seat's choices (its own hand, or the zone the layout names).
  const choicesKey = seat !== undefined ? choicesZoneKey(table, piece.view, seat, piece.layout) : undefined;
  const attachedTo = (id: string) =>
    table.regions.filter((r): r is Extract<PlacedRegion, { kind: "stats" }> => r.kind === "stats" && r.attachTo === id);
  const regions = table.regions
    // A stats region attached to a hand is drawn inside that hand, not again here.
    .filter((region) => !(region.kind === "stats" && region.attachTo))
    .map((region) => <Region key={region.id} region={region} attached={attachedTo(region.id)} strip={strip} choicesKey={choicesKey} {...piece} dnd={!!drag} labels={table.labels} />);
  // One surface around every region (flat regions with a thin rule between them); compact only marks it and tightens nothing else.
  const board = (
    <BoardSurface data-compact-board={strip ? "" : undefined}>{regions}</BoardSurface>
  );
  if (!drag) return board;
  // One drag context per seat view: keyed by seat, so "View as" remounts it.
  return (
    <TableDnd
      key={drag.seat}
      drag={drag}
      armedPieceId={piece.targets?.stripFor}
      litKeys={piece.targets?.keys ?? NO_KEYS}
      view={piece.view}
      layout={piece.layout}
    >
      {board}
    </TableDnd>
  );
}

const NO_KEYS: ReadonlySet<string> = new Set();

/** What the layout does not place: never removed, shown collapsed after the log. */
export function OtherZones({ table, ...piece }: PieceProps & { table: PlacedTable }) {
  const { otherZones, otherProperties } = table;
  if (otherZones.length === 0 && otherProperties.length === 0) return null;
  const meta = [
    otherZones.length ? `${otherZones.length} ${otherZones.length === 1 ? "zone" : "zones"}` : "",
    otherProperties.length ? `${otherProperties.length} with properties` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Section icon={Layers} title="Other zones" meta={meta} defaultOpen={false}>
      <div className="flex flex-col gap-3">
        {otherZones.length > 0 && <Zones zones={otherZones} labelled {...piece} />}
        {otherProperties.length > 0 && (
          <ul className="flex flex-col gap-1 text-xs">
            {otherProperties.map((p, i) => (
              <li key={`${i}:${p.owner}`}>
                <span className="font-semibold">{p.owner}</span>: {p.text}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Section>
  );
}
