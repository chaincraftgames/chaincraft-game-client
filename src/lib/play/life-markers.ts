// Life-change markers on player portraits.
//
// Source of truth: this seat's own state-change frames. A marker is one
// "state:property-changed" event with scope "player" for the property the
// layout's portrait names as health, whose
// oldValue and newValue are both numbers and differ. The words are the
// engine's applied change, "<old> to <new>", the same words the readable log
// already prints ("seatA health 30 to 28", log-lines.ts propertyLine); a
// capped heal therefore shows what was actually gained. maxHealth changes are
// never markers: raising or lowering the maximum alone is neither healing nor
// damage. Nothing is applied to the view; the portrait's number is always the
// latest seat view's.
//
// Once per seat and match, by the server's per-seat state-change seq
// (session-manager.ts pushStateChanges: it advances only on frames this seat
// receives). The first sync with a game state sets the baseline: frames at or
// below its stateChangeSeq are already in the view and never become markers,
// so an initial sync, a reload, a reconnect or a re-delivered frame shows
// nothing again. A frame becomes markers only once a sync has caught up with
// it (seq <= viewSeq), so the marker and the portrait's number agree. A new
// key (another match or seat) clears every marker and the baseline.

import type { PlayLayout } from "@/lib/play/layout";
import type { StateChangeEvent } from "@chaincraftgames/protocol";

/** How long one marker stays on its portrait. */
export const LIFE_MARKER_MS = 3500;

export interface LifeChange {
  /** The state-change frame's seq. */
  seq: number;
  /** The event's index inside its frame. */
  index: number;
  playerId: string;
  from: number;
  to: number;
}

export interface LifeMarker extends LifeChange {
  /** Unique within one seat and match: "<seq>.<index>". */
  id: string;
  direction: "damage" | "heal";
  /** "<from> to <to>". */
  text: string;
  /** Date.now() after which the marker is gone. */
  until: number;
}

/**
 * The player property the layout's portraits show as health (the first
 * stats region with a portrait that names one), or undefined: no portrait,
 * no markers.
 */
export function portraitHealthProperty(layout: PlayLayout | null | undefined): string | undefined {
  for (const region of layout?.regions ?? []) {
    const health = region.stats?.portrait?.health;
    if (health) return health;
  }
  return undefined;
}

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The life changes one frame carries, in the frame's own order. */
export function lifeChanges(frame: { seq: number; events: readonly StateChangeEvent[] }, property: string): LifeChange[] {
  const out: LifeChange[] = [];
  if (!Array.isArray(frame.events)) return out;
  frame.events.forEach((e, index) => {
    if (!e || e.kind !== "state:property-changed" || e.scope !== "player" || e.property !== property) return;
    const { playerId, oldValue, newValue } = e as { playerId?: unknown; oldValue?: unknown; newValue?: unknown };
    if (typeof playerId !== "string" || !playerId || !isNumber(oldValue) || !isNumber(newValue) || oldValue === newValue) return;
    out.push({ seq: frame.seq, index, playerId, from: oldValue, to: newValue });
  });
  return out;
}

export function toMarker(change: LifeChange, now: number): LifeMarker {
  return {
    ...change,
    id: `${change.seq}.${change.index}`,
    direction: change.to < change.from ? "damage" : "heal",
    text: `${change.from} to ${change.to}`,
    until: now + LIFE_MARKER_MS,
  };
}

export interface LifeTracker {
  /** The match and seat these markers belong to. */
  key?: string;
  /** The highest seq already shown or already in the view; undefined until the first sync. */
  consumed?: number;
  /** Showing now, oldest first. */
  markers: LifeMarker[];
}

export function createLifeTracker(): LifeTracker {
  return { markers: [] };
}

export interface LifeInput {
  /** The match and seat ("<session>:<playerId>"). */
  key: string;
  frames: readonly { seq: number; events: readonly StateChangeEvent[] }[];
  /** SeatState.viewSeq. */
  viewSeq?: number;
  /** The layout portrait's health property; absent, no markers. */
  property?: string;
  now: number;
  /** A replay (Load state) is running: its frames advance the baseline and show nothing. */
  quiet?: boolean;
}

/**
 * The tracker after this seat's latest state. Returns the same object when
 * nothing changed, so a caller can skip a render.
 */
export function advanceLifeTracker(t: LifeTracker, input: LifeInput): LifeTracker {
  let next = t;
  if (t.key !== input.key) next = { key: input.key, markers: [] };
  const live = next.markers.filter((m) => m.until > input.now);
  if (live.length !== next.markers.length) next = { ...next, markers: live };
  const { viewSeq, property } = input;
  if (viewSeq === undefined) return next;
  // First sync, or a server count that went backwards (not this session's seq): baseline only.
  if (next.consumed === undefined || viewSeq < next.consumed) {
    return { ...next, consumed: viewSeq, markers: next.consumed === undefined ? next.markers : [] };
  }
  if (viewSeq === next.consumed) return next;
  const from = next.consumed;
  const added: LifeMarker[] = [];
  if (property && !input.quiet) {
    const frames = input.frames.filter((f) => f.seq > from && f.seq <= viewSeq).sort((a, b) => a.seq - b.seq);
    const seen = new Set<number>();
    for (const f of frames) {
      if (seen.has(f.seq)) continue;
      seen.add(f.seq);
      for (const c of lifeChanges(f, property)) added.push(toMarker(c, input.now));
    }
  }
  return { ...next, consumed: viewSeq, markers: [...next.markers, ...added] };
}

/** The markers showing on one player's portrait, oldest first. */
export function markersByPlayer(t: LifeTracker): Record<string, LifeMarker[]> {
  const out: Record<string, LifeMarker[]> = {};
  for (const m of t.markers) (out[m.playerId] ??= []).push(m);
  return out;
}

/** When the next marker goes, or undefined when none is showing. */
export function nextExpiry(t: LifeTracker): number | undefined {
  return t.markers.length ? Math.min(...t.markers.map((m) => m.until)) : undefined;
}
