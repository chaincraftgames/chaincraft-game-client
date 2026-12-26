// Drag on the card-first table. Pure rules; the React glue is
// src/app/play/local/_components/table-dnd.tsx.
//
// Drag is a pointer shortcut over card-first play, never a second way to send:
// starting a drag selects the piece exactly as a click does (so the same
// queries and highlights run), the drop targets are the click targets and
// are enabled only while highlighted, and a drop calls the same commit a
// click calls. Everything else is a cancel, which sends nothing and forgets
// the selection: Escape, a release outside any target, a release on an
// unhighlighted one, a drop while legality is still being checked or after
// it went stale, a seat switch, or the seat losing its turn.

import type { ProjectedState } from "@chaincraftgames/protocol";
import { inPlacedZone, isTablePiece, targetKey, type Armed, type Target, type TableEntry } from "./table-intent";

/** dnd-kit ids: a draggable piece, and a droppable target (its targetKey). */
export const dragId = (pieceId: string) => `drag:${pieceId}`;
export const dropId = (t: Target) => `drop:${targetKey(t)}`;

/** The drag in progress, as recorded at its start. */
export interface DragStart {
  pieceId: string;
  /** The seat the drag started in; a drop in any other seat's view is a cancel. */
  seat: string;
}

/** The table as it is at the drop. */
export interface DropContext {
  /** The seat being viewed now. */
  seat: string;
  /** This seat holds its own action choice now (its turn), and nothing stops it. */
  live: boolean;
  /** The piece the highlights belong to (the armed piece); undefined when nothing is armed. */
  armedPieceId?: string;
  /** targetKey of every highlighted target now. */
  litKeys: ReadonlySet<string>;
}

/** The Target a droppable carries, or undefined for anything else. */
export function targetOf(data: unknown): Target | undefined {
  const t = (data as { target?: unknown } | null | undefined)?.target as Target | undefined;
  if (!t || typeof t !== "object") return undefined;
  if (t.kind === "piece" && typeof t.id === "string") return t;
  if (t.kind === "zone" && typeof t.inventory === "string" && typeof t.ownerId === "string") return t;
  if (t.kind === "portrait" && typeof t.playerId === "string") return t;
  return undefined;
}

/**
 * The target a drop commits to, or undefined for a cancel. Only a target that
 * is highlighted now, for the piece being dragged, in the seat the drag
 * started in, while that seat still holds its turn.
 */
export function resolveDrop(start: DragStart | undefined, over: Target | undefined, now: DropContext): Target | undefined {
  if (!start || !over) return undefined;
  if (now.seat !== start.seat || !now.live) return undefined;
  if (now.armedPieceId !== start.pieceId) return undefined;
  return now.litKeys.has(targetKey(over)) ? over : undefined;
}

/**
 * The drop: the same commit a click on that target makes, or the cancel.
 * A commit that refuses (the status changed between hover and release) is a
 * cancel too. Returns what happened.
 */
export function finishDrop(
  target: Target | undefined,
  actions: { commit: (t: Target) => boolean; cancel: () => void }
): "committed" | "cancelled" {
  if (target && actions.commit(target)) return "committed";
  actions.cancel();
  return "cancelled";
}

/** Whether a drag that started in `start` must end now: another seat is shown, or the seat lost its turn. */
export function dragLost(start: DragStart | undefined, now: Pick<DropContext, "seat" | "live">): boolean {
  return !!start && (now.seat !== start.seat || !now.live);
}

/** A collision candidate: its id and its rectangle's area. */
export interface Hit {
  id: string | number;
  area: number;
}

/**
 * Among the enabled targets under the pointer, the smallest first. A
 * highlighted card or portrait therefore wins over the zone panel around it
 * (a specific card target always takes priority over its zone).
 */
export function smallestFirst<T extends Hit>(hits: readonly T[]): T[] {
  return [...hits].sort((a, b) => a.area - b.area);
}

/**
 * The click side: while a selected piece's highlighted target
 * is the zone that holds an unhighlighted piece, a click on that piece goes
 * to the zone (it commits) instead of selecting the piece. A highlighted
 * piece keeps its own target click; anywhere else a click selects as before.
 */
export function pieceClick(isTarget: boolean, inLitZone: boolean): "target" | "zone" | "select" {
  return isTarget ? "target" : inLitZone ? "zone" : "select";
}

/** Sensor settings: a 6 px mouse move starts a drag; a touch must hold 250 ms first, so a swipe still scrolls. */
export const MOUSE_DISTANCE = 6;
export const TOUCH_DELAY = 250;
export const TOUCH_TOLERANCE = 8;

// ---------------------------------------------------------------------------
// pick up any of this seat's visible pieces; an honest return.
// ---------------------------------------------------------------------------

/**
 * Whether a piece can be picked up now: one of the acting seat's
 * own pieces that its view shows, while the seat holds its turn. Whether it
 * can act is not asked here; that is the server's answer, which arrives after
 * pickup (the read-only queries), so a press never waits on a query.
 */
export function pickable(view: { gamepieces?: Record<string, { ownerId?: string } | undefined> } | undefined, seat: string | undefined, turn: boolean, pieceId: string): boolean {
  return turn && !!seat && view?.gamepieces?.[pieceId]?.ownerId === seat;
}

/**
 * What the table knows about the dragged piece's moves now. Every value comes
 * from the server's own answers (the starts and targets queries); the client
 * judges no rule.
 * - checking: legality is not known yet (a query pending, the seat settling, a move being sent).
 * - paused: the queries failed or ran out of budget, so the table cannot tell.
 * - cannot: the server offered this piece no table move now (or it starts none); `where` picks the words.
 * - targets: the server listed targets; they are lit.
 */
export type DragStatus =
  | { kind: "checking" }
  | { kind: "paused" }
  | { kind: "cannot"; where: "play" | "act" }
  | { kind: "targets" };

/** feedback. Generic on purpose: the engine sends no reason, so none is invented. */
export const NOTICE = {
  checking: "Still checking. Try again",
  paused: "Couldn't check this card. Use Moves",
  play: "Can't play that now",
  act: "That card can't act right now",
  target: "Drop it on a highlighted target",
  notSent: "Not sent. Try again",
} as const;

/** The dragged piece's status line on the ghost while it is carried; undefined when its targets are lit. */
export function ghostLine(status: DragStatus): string | undefined {
  if (status.kind === "checking") return "Checking…";
  if (status.kind === "paused") return NOTICE.paused;
  if (status.kind === "cannot") return status.where === "play" ? NOTICE.play : NOTICE.act;
  return undefined;
}

/**
 * How a release ends. A commit only for a lit target of the piece
 * being dragged, in the seat the drag started in, while that seat still holds
 * its turn (resolveDrop). Everything else returns the card and sends nothing:
 * silently for Escape, a lost turn or seat, or a release back over the card's
 * own place; with a line otherwise, so a refused drop never looks like a
 * missed one. A release before legality is known is never held for later.
 */
export function dropOutcome(
  start: DragStart | undefined,
  over: Target | undefined,
  now: DropContext & { status: DragStatus },
  how: { escaped?: boolean; home?: boolean } = {}
): { commit: Target } | { back: string | undefined } {
  if (!start || how.escaped) return { back: undefined };
  if (now.seat !== start.seat || !now.live) return { back: undefined };
  const target = resolveDrop(start, over, now);
  if (target) return { commit: target };
  if (how.home) return { back: undefined };
  const s = now.armedPieceId === start.pieceId ? now.status : { kind: "checking" as const };
  if (s.kind === "checking") return { back: NOTICE.checking };
  if (s.kind === "paused") return { back: NOTICE.paused };
  if (s.kind === "cannot") return { back: s.where === "play" ? NOTICE.play : NOTICE.act };
  return { back: NOTICE.target };
}

/**
 * The dragged piece's status from what the server has said: the
 * armed result of the read-only queries for the selected piece, read as is.
 * A piece no table gesture can start from reads as "cannot", with no query.
 */
export function dragStatusFor(
  ctx: { sending: boolean; seat?: string; view?: ProjectedState; entries: TableEntry[]; armed?: Armed },
  pieceId: string
): DragStatus {
  const { sending, seat, view, entries, armed } = ctx;
  if (sending || !seat) return { kind: "checking" };
  const where = inPlacedZone(view, seat, entries, pieceId) ? "act" : "play";
  if (!isTablePiece(view, seat, entries, pieceId)) return { kind: "cannot", where };
  if (!armed || armed.pieceId !== pieceId || armed.status === "checking") return { kind: "checking" };
  if (armed.status === "paused") return { kind: "paused" };
  if (armed.status === "not-playable") return { kind: "cannot", where };
  return { kind: "targets" };
}

/**
 * Carries out a release's outcome: a commit through the click's own commit
 * (a refused commit returns the card with NOTICE.notSent), or a return, which
 * only forgets the selection. Returns the line to leave on the card, if any.
 * Never sends anything but the one commit.
 */
export function applyOutcome(
  out: { commit: Target } | { back: string | undefined },
  actions: { commit: (t: Target) => boolean; cancel: () => void }
): string | undefined {
  if ("commit" in out) return finishDrop(out.commit, actions) === "committed" ? undefined : NOTICE.notSent;
  actions.cancel();
  return out.back;
}

/** Whether a point lies inside a rectangle (the release over the card's own place). */
export function inside(p: { x: number; y: number }, r: { left: number; top: number; width: number; height: number } | null | undefined): boolean {
  return !!r && p.x >= r.left && p.x <= r.left + r.width && p.y >= r.top && p.y <= r.top + r.height;
}

/** How long a returned card's line stays (ms). */
export const NOTICE_MS = 3000;
