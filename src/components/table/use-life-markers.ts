"use client";

// One seat's life-change markers: src/lib/play/life-markers.ts,
// advanced on every seat state and once more when the oldest marker expires.
// Memory only; a remount starts from the next sync's baseline.

import { useEffect, useRef, useState } from "react";

import { advanceLifeTracker, createLifeTracker, markersByPlayer, nextExpiry, type LifeMarker } from "@/lib/play/life-markers";
import type { SeatState } from "@/lib/play/transport";

const NONE: Record<string, LifeMarker[]> = {};

export function useLifeMarkers({
  key,
  state,
  property,
  quiet,
}: {
  /** "<session>:<playerId>"; undefined before the seat exists. */
  key: string | undefined;
  state: SeatState | undefined;
  /** The layout portrait's health property. */
  property: string | undefined;
  quiet?: boolean;
}): Record<string, LifeMarker[]> {
  const tracker = useRef(createLifeTracker());
  // Tagged with its key, so another match's or seat's markers are never returned, not even for one render.
  const [shown, setShown] = useState<{ key?: string; byPlayer: Record<string, LifeMarker[]> }>({ byPlayer: NONE });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!key) return;
    const next = advanceLifeTracker(tracker.current, {
      key,
      frames: state?.frames ?? [],
      viewSeq: state?.viewSeq,
      property,
      now: Date.now(),
      quiet,
    });
    if (next === tracker.current) return;
    tracker.current = next;
    setShown({ key, byPlayer: next.markers.length ? markersByPlayer(next) : NONE });
  }, [key, state, property, quiet, tick]);

  // Wake when the oldest marker is due to go.
  useEffect(() => {
    const due = nextExpiry(tracker.current);
    if (due === undefined) return;
    const timer = setTimeout(() => setTick((n) => n + 1), Math.max(0, due - Date.now()) + 20);
    return () => clearTimeout(timer);
  }, [shown]);

  return key && shown.key === key ? shown.byPlayer : NONE;
}
