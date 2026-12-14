"use client";

// A player's portrait: name (the player id), class, and health
// over maximum health, drawn where the layout's stats row for that player
// was. Every value is the seat view's own (place.ts reads the properties the
// layout's `portrait` names); a portrait never reads cards. The icon is one
// neutral placeholder tinted with the appearance file's class color; an empty
// or unmapped class keeps the neutral grey.
//
// While the selected piece's move ends on this player (an attack on the
// player, or a no-target spell whose recipient the layout names), the
// portrait is a highlighted target: clicking it, or Enter or Space on it,
// commits. Otherwise it is plain, and a click on it is like a click on empty
// table space. One element per player (data-portrait); while highlighted it
// is also a drop target.
//
// when this seat's frames carry a life change for this player, a
// short-lived marker ("30 to 28", the engine's applied change) sits beside
// the health, damage and heal in different colours, oldest first, one per
// change (src/lib/play/life-markers.ts). The health number itself is always
// the seat view's current value; a marker never holds it back.

import { UserRound } from "lucide-react";

import { cn } from "@/lib/utils";
import { DEFAULT_CLASS_COLOR, type ClassColors } from "@/lib/play/appearance";
import type { LifeMarker } from "@/lib/play/life-markers";
import type { StatsRow } from "@/lib/play/place";

/** The table target look: a dashed outline, distinct from the selection border. */
export const TABLE_TARGET = "outline-2 outline-dashed outline-offset-2 outline-cc-purple bg-cc-purple/10 cursor-pointer";

/** The class value with its first letter capitalised; undefined for an empty value. */
export function classLabel(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/** The class color when the appearance file maps this value; the neutral grey otherwise. */
export function portraitColor(value: string | undefined, classColors: ClassColors | undefined): { color: string; known: boolean } {
  const known = !!value && !!classColors && Object.prototype.hasOwnProperty.call(classColors, value);
  return { color: known ? classColors![value!] : DEFAULT_CLASS_COLOR, known };
}

/** damage and heal looks, from the theme tokens. */
export const LIFE_MARKER_LOOK = {
  damage: "border-cc-warn bg-cc-tint text-cc-warn-text",
  heal: "border-cc-green bg-cc-green/10 text-cc-ink",
} as const;

/** `label` is the layout's own word for the health value (its stats item's label); the property name when it gave none. */
export function LifeMarkers({ markers, label }: { markers: readonly LifeMarker[]; label?: string }) {
  return (
    <span data-life-markers aria-live="polite" className="flex flex-col items-end gap-0.5">
      {markers.map((m) => (
        <span
          key={m.id}
          data-life-marker={m.direction}
          aria-label={`${label ?? "Health"} ${m.text}`}
          className={cn("border px-1 font-semibold leading-4 whitespace-nowrap", LIFE_MARKER_LOOK[m.direction])}
        >
          {m.text}
        </span>
      ))}
    </span>
  );
}

export function PlayerPortrait({
  row,
  classColors,
  target = false,
  onTarget,
  markers,
  dropRef,
  dropTarget = false,
  dropOver = false,
}: {
  row: StatsRow;
  classColors?: ClassColors;
  target?: boolean;
  onTarget?: () => void;
  /** this player's life-change markers showing now, oldest first. */
  markers?: readonly LifeMarker[];
  /** the drop target registration, and whether it takes a drop now / the drag is over it. */
  dropRef?: (el: HTMLElement | null) => void;
  dropTarget?: boolean;
  dropOver?: boolean;
}) {
  const p = row.portrait ?? {};
  const label = classLabel(p.classValue);
  const { color, known } = portraitColor(p.classValue, classColors);
  const health = p.health === undefined ? undefined : p.maxHealth === undefined ? p.health : `${p.health} / ${p.maxHealth}`;
  const name = `${row.playerId}${row.self ? " (you)" : ""}`;
  const commit = target && onTarget ? onTarget : undefined;
  return (
    <div
      ref={dropRef}
      data-portrait={row.playerId}
      data-portrait-target={commit ? "true" : undefined}
      data-drop-target={dropTarget ? "true" : undefined}
      data-portrait-class={known ? p.classValue : "neutral"}
      role={commit ? "button" : undefined}
      tabIndex={commit ? 0 : undefined}
      aria-label={commit ? `${name}, target` : undefined}
      onClick={commit}
      onKeyDown={
        commit
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                commit();
              }
            }
          : undefined
      }
      className={cn(
        "flex min-h-11 items-center gap-3 border-2 border-cc-line bg-cc-surface px-2 py-1 text-xs",
        commit && TABLE_TARGET,
        dropOver && "outline-solid"
      )}
    >
      <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center border-2" style={{ borderColor: color, color }}>
        <UserRound size={22} />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-semibold break-words">
          {name}
          {row.eliminated ? " · eliminated" : ""}
        </span>
        {label && <span data-portrait-class-label>{label}</span>}
      </span>
      {(health !== undefined || !!markers?.length) && (
        <span className="ml-auto flex items-center gap-2">
          {!!markers?.length && <LifeMarkers markers={markers} label={p.healthLabel} />}
          {health !== undefined && (
            <span data-portrait-health className="whitespace-nowrap font-semibold">
              {p.healthLabel ? `${p.healthLabel} ` : ""}
              {health}
            </span>
          )}
        </span>
      )}
    </div>
  );
}
