"use client";

// Drag on the card-first table (rules in src/lib/play/table-drag.ts).
//
// One DndContext per seat view, inside Board (the Board keys it by seat, so a
// "View as" switch remounts it). A mouse drag starts after 6 px of movement;
// a touch drag after a 250 ms hold, so a quick swipe still scrolls the rows
//. There is no keyboard sensor: the card buttons keep Enter and
// Space for selecting, and Moves stays the full fallback. The draggable
// attributes (role, tabIndex, aria-roledescription) are never spread onto the
// buttons, so assistive tech announces them as before.
//
// Starting a drag selects the piece as a click does; the existing 
// queries then light its targets, and only lit targets accept a drop. A drop
// calls the same commit a click calls. Everything else is a cancel that sends
// nothing. The ghost is drawn in a portal on document.body so no scrolling
// row or panel crops it; the original stays in place, dimmed.
//
// any of the seat's own visible pieces picks up on its turn,
// before any query has answered; pickup selects it and the queries start
// then. While they run the ghost says "Checking…", and once the server has
// offered the piece nothing it says so in generic words. A release that does
// not commit returns the card and, unless it was Escape, a lost turn or a
// release back over the card's own place, leaves a short line on the card
// (src/lib/play/table-drag.ts NOTICE). Nothing is ever held and sent later.

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  DndContext,
  DragOverlay,
  MeasuringStrategy,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";

import type { PlayLayout } from "@/lib/play/layout";
import { pieceStatsLine, pieceTitle } from "@/lib/play/place";
import {
  dragId,
  dragLost,
  applyOutcome,
  dropOutcome,
  ghostLine,
  inside,
  MOUSE_DISTANCE,
  NOTICE_MS,
  smallestFirst,
  targetOf,
  TOUCH_DELAY,
  TOUCH_TOLERANCE,
  type DragStart,
  type DragStatus,
} from "@/lib/play/table-drag";
import type { Target } from "@/lib/play/table-intent";
import type { ProjectedState } from "@chaincraftgames/protocol";

/** What the page gives the Board for drag. Absent: no drag, the table clicks as before. */
export interface TableDrag {
  /** The seat being viewed. */
  seat: string;
  /** This seat holds its own action choice now and nothing stops it; false mid-drag cancels the drag. */
  live: boolean;
  /** Whether this piece can be picked up now (any of the seat's own visible pieces on its turn). */
  canDrag: (pieceId: string) => boolean;
  /** what the server has said about the dragged piece so far. Absent: lit targets alone decide. */
  status?: (pieceId: string) => DragStatus;
  /** Drag start: select the piece (a set, never the click's toggle). */
  start: (pieceId: string) => void;
  /** A drop on a lit target: the same commit a click makes. True when it committed. */
  drop: (target: Target) => boolean;
  /** Any cancel: forget the selection. Sends nothing. */
  cancel: () => void;
}

/**
 * The Board's drag props for one seat's intent: drag is only offered while
 * this seat holds its turn, and drop is the intent's own commit.
 */
export function boardDrag(
  intent: { canDrag: (pieceId: string) => boolean; turn: boolean; commit: (t: Target) => boolean; dragStatus?: (pieceId: string) => DragStatus },
  seat: string | undefined,
  live: boolean,
  select: (pieceId: string) => void,
  cancel: () => void
): TableDrag | undefined {
  if (!seat) return undefined;
  return { seat, live: live && intent.turn, canDrag: intent.canDrag, status: intent.dragStatus, start: select, drop: intent.commit, cancel };
}

interface DragState {
  /** A draggable piece may register (a provider is present). */
  on: boolean;
  canDrag: (pieceId: string) => boolean;
  /** The piece being dragged now. */
  dragging?: string;
  /** the line left on a card a release returned. */
  notice?: Notice;
}

/** A returned card's line. */
export interface Notice {
  pieceId: string;
  text: string;
}

const DragCtx = createContext<DragState | undefined>(undefined);

/** What a piece or target element binds to while drag is on (undefined while it is off). */
export interface DragBind {
  setNodeRef: (el: HTMLElement | null) => void;
  listeners?: ReturnType<typeof useDraggable>["listeners"];
  /** The piece can be dragged now. */
  draggable: boolean;
  /** The piece is the one being dragged. */
  dragging: boolean;
  /** The element takes a drop now (it is highlighted). */
  droppable: boolean;
  /** A drag is over it now. */
  over: boolean;
  /** the line a returned drop left on this piece. */
  notice?: string;
}

/**
 * The drag hooks run only while the Board has drag on (`on`), so a table
 * without drag (replay, Load state, no seat) renders exactly as before.
 */
export function WithDrag(props: { on: boolean; pieceId: string; drop: { id: string; target?: Target; lit: boolean }; children: (b?: DragBind) => React.ReactNode }) {
  return props.on ? <PieceHooks {...props} /> : <>{props.children(undefined)}</>;
}
function PieceHooks({ pieceId, drop: d, children }: { pieceId: string; drop: { id: string; target?: Target; lit: boolean }; children: (b?: DragBind) => React.ReactNode }) {
  const drag = useDragPiece(pieceId);
  const drop = useDropTarget(d.id, d.target, d.lit);
  const setNodeRef = (el: HTMLElement | null) => {
    drag.setNodeRef(el);
    drop.setNodeRef(el);
  };
  return (
    <>
      {children({ setNodeRef, listeners: drag.listeners, draggable: drag.enabled, dragging: drag.dragging, droppable: drop.enabled, over: drop.isOver, notice: drag.notice })}
    </>
  );
}

/** A click target that is only a drop target (a portrait, a zone panel); same on/off rule as WithDrag. */
export function WithDrop(props: { on: boolean; id: string; target?: Target; lit: boolean; children: (b?: DragBind) => React.ReactNode }) {
  return props.on ? <DropHooks {...props} /> : <>{props.children(undefined)}</>;
}
function DropHooks({ id, target, lit, children }: { id: string; target?: Target; lit: boolean; children: (b?: DragBind) => React.ReactNode }) {
  const drop = useDropTarget(id, target, lit);
  return <>{children({ setNodeRef: drop.setNodeRef, draggable: false, dragging: false, droppable: drop.enabled, over: drop.isOver })}</>;
}

/** A piece's drag handle: the node ref and the pointer listeners (never the attributes). */
export function useDragPiece(pieceId: string) {
  const ctx = useContext(DragCtx);
  const enabled = !!ctx?.on && ctx.canDrag(pieceId);
  const { setNodeRef, listeners } = useDraggable({ id: dragId(pieceId), disabled: !enabled, data: { pieceId } });
  const notice = ctx?.notice?.pieceId === pieceId ? ctx.notice.text : undefined;
  return { setNodeRef, listeners: enabled ? listeners : undefined, enabled, dragging: ctx?.dragging === pieceId, notice };
}

/** A click target as a drop target: enabled only while it is highlighted and a drag provider is present. */
export function useDropTarget(id: string, target: Target | undefined, lit: boolean) {
  const ctx = useContext(DragCtx);
  const enabled = !!ctx?.on && lit && !!target;
  const { setNodeRef, isOver } = useDroppable({ id, disabled: !enabled, data: { target } });
  return { setNodeRef, enabled, isOver: enabled && isOver };
}


/** Pointer inside, smallest target first: a lit card or portrait wins over the zone panel around it. */
const collision: CollisionDetection = (args) => {
  const area = (id: string | number) => {
    const r = args.droppableRects.get(id);
    return r ? r.width * r.height : Number.POSITIVE_INFINITY;
  };
  return smallestFirst(pointerWithin(args).map((c) => ({ ...c, area: area(c.id) })));
};

// The selection strip already announces state (role="status"); dnd-kit's own live region stays silent.
const silent: Announcements = {
  onDragStart: () => undefined,
  onDragOver: () => undefined,
  onDragEnd: () => undefined,
  onDragCancel: () => undefined,
};

function Ghost({ pieceId, view, layout, line }: { pieceId: string; view: ProjectedState; layout: PlayLayout | null; line?: string }) {
  const stats = pieceStatsLine(view, pieceId, layout);
  return (
    <div
      data-drag-ghost={pieceId}
      className="w-[120px] h-[168px] border-2 border-cc-ink bg-cc-surface p-2 text-xs flex flex-col gap-1 shadow-cc-sm cursor-grabbing"
    >
      {/* what the server has said so far, while the card is carried. */}
      {line && (
        <span data-ghost-line className="-mx-2 -mt-2 mb-1 border-b-2 border-cc-ink bg-cc-hover px-2 py-1 font-semibold">
          {line}
        </span>
      )}
      <span className="font-semibold break-words line-clamp-4">{pieceTitle(view, pieceId, layout)}</span>
      {stats && <span className="mt-auto">{stats}</span>}
    </div>
  );
}

/** The line a returned card wears for NOTICE_MS. Drawn inside the card, over its top. */
export function NoticeBand({ text }: { text: string }) {
  return (
    <span data-drop-notice className="absolute inset-x-0 top-0 z-10 border-b-2 border-cc-warn bg-cc-surface px-2 py-1 text-left font-semibold text-cc-warn-text">
      {text}
    </span>
  );
}

export function TableDnd({
  drag,
  armedPieceId,
  litKeys,
  view,
  layout,
  children,
}: {
  drag: TableDrag;
  /** The piece the highlights belong to. */
  armedPieceId?: string;
  litKeys: ReadonlySet<string>;
  view: ProjectedState;
  layout: PlayLayout | null;
  children: React.ReactNode;
}) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: MOUSE_DISTANCE } }),
    useSensor(TouchSensor, { activationConstraint: { delay: TOUCH_DELAY, tolerance: TOUCH_TOLERANCE } })
  );
  const [dragging, setDragging] = useState<string>();
  const [notice, setNotice] = useState<Notice>();
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(undefined), NOTICE_MS);
    return () => clearTimeout(t);
  }, [notice]);
  const started = useRef<DragStart | undefined>(undefined);
  // The table as it is now, for a drop that lands later than this render.
  const now = useRef({ drag, armedPieceId, litKeys });
  now.current = { drag, armedPieceId, litKeys };
  // A handler of an unmounted context (a seat switch mid-drag) does nothing.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [portal, setPortal] = useState<HTMLElement | null>(null);
  useEffect(() => setPortal(document.body), []);

  // Losing the turn mid-drag ends the drag: nothing more is drawn and the release sends nothing.
  useEffect(() => {
    if (!dragLost(started.current, drag)) return;
    started.current = undefined;
    setDragging(undefined);
    drag.cancel();
  }, [drag]);

  /** How a status reads when the page gives none (tests, older wiring): lit targets alone. */
  const statusOf = (pieceId: string): DragStatus => {
    const { drag: d, armedPieceId: armed, litKeys: lit } = now.current;
    return d.status ? d.status(pieceId) : armed === pieceId && lit.size > 0 ? { kind: "targets" } : { kind: "checking" };
  };

  function end(over: unknown, how: { escaped?: boolean; home?: boolean }) {
    if (!mounted.current) return;
    const s = started.current;
    started.current = undefined;
    setDragging(undefined);
    const { drag: d, armedPieceId: armed, litKeys: lit } = now.current;
    if (!s) return; // already cancelled (turn lost)
    const out = dropOutcome(s, targetOf(over), { seat: d.seat, live: d.live, armedPieceId: armed, litKeys: lit, status: statusOf(s.pieceId) }, how);
    const line = applyOutcome(out, { commit: d.drop, cancel: d.cancel });
    if (line) setNotice({ pieceId: s.pieceId, text: line });
  }

  return (
    <DragCtx.Provider value={{ on: true, canDrag: drag.canDrag, dragging, notice }}>
      <DndContext
        sensors={sensors}
        collisionDetection={collision}
        measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
        accessibility={{ announcements: silent, screenReaderInstructions: { draggable: "" } }}
        onDragStart={(e: DragStartEvent) => {
          const pieceId = (e.active.data.current as { pieceId?: string } | undefined)?.pieceId;
          const d = now.current.drag;
          if (!mounted.current || !pieceId || !d.live || !d.canDrag(pieceId)) return;
          started.current = { pieceId, seat: d.seat };
          setNotice(undefined);
          setDragging(pieceId);
          d.start(pieceId);
        }}
        onDragEnd={(e: DragEndEvent) => {
          // A release with the ghost's centre back over the card's own place is a change of mind: no line.
          const r = e.active.rect.current;
          const from = r.initial;
          const at = r.translated ? { x: r.translated.left + r.translated.width / 2, y: r.translated.top + r.translated.height / 2 } : undefined;
          end(e.over?.data.current, { home: !!at && inside(at, from) });
        }}
        onDragCancel={() => end(undefined, { escaped: true })}
      >
        {children}
        <span className="sr-only" role="status" data-drop-notice-live>
          {notice?.text ?? ""}
        </span>
        {portal &&
          createPortal(
            <DragOverlay dropAnimation={null} zIndex={1000}>
              {dragging && view.gamepieces?.[dragging] ? (
                <Ghost pieceId={dragging} view={view} layout={layout} line={ghostLine(statusOf(dragging))} />
              ) : null}
            </DragOverlay>,
            portal
          )}
      </DndContext>
    </DragCtx.Provider>
  );
}

/** Classes for a piece that can be dragged now: no text selection or touch callout on a hold. */
export const DRAGGABLE = "select-none [-webkit-touch-callout:none]";
/** The original while its ghost is dragged. */
export const DRAG_SOURCE = "opacity-50";
/** A lit target under the pointer during a drag. */
export const DROP_OVER = "outline-solid";
