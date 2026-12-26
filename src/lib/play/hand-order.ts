// Arrange your hand. A per-seat view preference: the order this seat's own visible hand is drawn in. Pure.
//
// Never sent to the engine, never a move. The engine's zone order is untouched; this only decides the left-to-right order
// of the cards drawn for one seat. A card newly drawn is appended after the cards already arranged; a card that left the
// hand drops out of the preference the next time it is rewritten. Nothing here reads a game's rules: sort keys are the
// properties the seat view itself shows for the pieces in the hand.

import { slotsOf } from "@/lib/play/place";
import type { ProjectedState } from "@chaincraftgames/protocol";
import { nameProperty, type NameSource } from "@/lib/play/piece-name";

/** The ids in the seat's preferred order: preferred ids still present first, then every other id in its own order. */
export function orderPieces(ids: readonly string[], pref: readonly string[] | undefined): string[] {
  if (!pref || pref.length === 0) return [...ids];
  const here = new Set(ids);
  const seen = new Set<string>();
  const first = pref.filter((id) => here.has(id) && !seen.has(id) && (seen.add(id), true));
  return [...first, ...ids.filter((id) => !seen.has(id))];
}

/** Moves `id` to the place `targetId` holds (a card dragged forward lands after it, backward lands before it). */
export function moveTo(order: readonly string[], id: string, targetId: string): string[] {
  if (id === targetId || !order.includes(id) || !order.includes(targetId)) return [...order];
  const to = order.indexOf(targetId);
  const rest = order.filter((x) => x !== id);
  rest.splice(to, 0, id);
  return rest;
}

export type SortKey = { kind: "title" } | { kind: "property"; property: string };

const readable = (v: unknown): string | number | undefined => (typeof v === "string" && v.trim() !== "" ? v : typeof v === "number" ? v : undefined);

/**
 * The sort buttons for a hand: by name always, and by each property the seat view shows on these pieces that is not the
 * same on every one of them (sorting by a constant would do nothing). Labels are the caller's (the game's words when it
 * has some, else the property id).
 */
export function sortOptions(ids: readonly string[], view: ProjectedState, labelOf: (property: string) => string, naming?: NameSource | null): { key: SortKey; label: string }[] {
  const props = new Map<string, Set<string>>();
  for (const id of ids) {
    const typeId = view.gamepieces?.[id]?.typeId;
    for (const [k, v] of Object.entries(view.gamepieces?.[id]?.properties ?? {})) {
      const r = readable(v);
      if ((typeId !== undefined && k === nameProperty(typeId, naming)) || r === undefined) continue;
      (props.get(k) ?? props.set(k, new Set()).get(k)!).add(String(r));
    }
  }
  return [
    { key: { kind: "title" } as SortKey, label: "Name" },
    ...[...props].filter(([, vals]) => vals.size > 1).map(([k]) => ({ key: { kind: "property", property: k } as SortKey, label: labelOf(k) })),
  ];
}

const cmp = (a: string | number | undefined, b: string | number | undefined): number => {
  if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? 1 : -1; // a missing value sorts last
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true });
};

/** The ids sorted by a key, stable (equal pieces keep their current order). */
export function sortIds(ids: readonly string[], view: ProjectedState, key: SortKey, titleOf: (id: string) => string): string[] {
  const value = (id: string) => (key.kind === "title" ? titleOf(id) : readable(view.gamepieces?.[id]?.properties?.[key.property]));
  return ids
    .map((id, i) => ({ id, i, v: value(id) }))
    .sort((x, y) => cmp(x.v, y.v) || x.i - y.i)
    .map((x) => x.id);
}

/**
 * Whether this seat's copy of an inventory is its own visible hand: the seat's list shows pieces, and every other
 * player's copy of the same inventory is hidden from this seat (the same test the plain table uses to call a place a
 * hand). A shared pile, books everyone can see or a game-wide zone is not a hand, so it is never rearranged.
 */
export function isOwnHand(view: ProjectedState, seat: string, inventory: string): boolean {
  const mine = view.players?.[seat]?.inventories?.[inventory];
  if (!mine || !slotsOf(mine)) return false;
  const others = Object.entries(view.players ?? {}).filter(([id]) => id !== seat);
  return others.length > 0 && others.every(([, p]) => {
    const inv = p.inventories?.[inventory];
    return !!inv && !slotsOf(inv);
  });
}
