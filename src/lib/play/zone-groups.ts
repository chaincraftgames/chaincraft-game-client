// Stacks from a zone's pieces, drawn only where the layout's zone says groupBy. Pure.
// The engine decides what is in the zone; this only partitions what the seat view shows by one visible piece property.

import type { ProjectedState } from "@chaincraftgames/protocol";

export interface PieceGroup {
  /** The property's value as the view shows it; undefined for a piece whose view lacks it (its own stack). */
  value?: string;
  ids: string[];
}

/** Groups in order of first appearance; pieces keep the zone's order inside a group. */
export function groupPieces(ids: readonly string[], view: ProjectedState, property: string): PieceGroup[] {
  const groups: PieceGroup[] = [];
  const byValue = new Map<string, PieceGroup>();
  for (const id of ids) {
    const v = view.gamepieces?.[id]?.properties?.[property];
    const value = typeof v === "string" || typeof v === "number" ? String(v) : undefined;
    if (value === undefined) {
      groups.push({ ids: [id] });
      continue;
    }
    const g = byValue.get(value);
    if (g) g.ids.push(id);
    else {
      const made = { value, ids: [id] };
      byValue.set(value, made);
      groups.push(made);
    }
  }
  return groups;
}
