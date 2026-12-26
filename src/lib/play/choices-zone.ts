// Which cell holds a seat's choices. Pure: the answers to the server's prompt, a selection's confirm and Cancel are drawn in
// the seat's own hand cell, directly under its cards. The hand is read from the seat view alone: a zone of this seat that the other seats
// cannot read (their copy of the same inventory is redacted in this seat's view). A layout may name another inventory (choicesZone).
// With no such zone the answer is undefined and the choices stay in the bar at the bottom of the screen. Nothing here knows a game.

import type { Place } from "./generic-table";
import type { PlayLayout } from "./layout";
import { partialOf, slotsOf, type PlacedTable, type PlacedZone } from "./place";
import type { ProjectedState } from "@chaincraftgames/protocol";

/** Every zone a placed table draws, in the order it draws them (region zones, then each player block's own zone). */
export function placedZones(table: Pick<PlacedTable, "regions">): PlacedZone[] {
  const out: PlacedZone[] = [];
  for (const region of table.regions) {
    if (region.kind === "zones") out.push(...region.zones);
    else if (region.kind === "players") for (const row of region.rows) if (row.zone) out.push(row.zone);
  }
  return out;
}

/** True when another seat's copy of this inventory is hidden from this seat's view (so this seat's own copy is a hand). */
function hiddenFromOthers(view: ProjectedState, seat: string, inventory: string): boolean {
  return Object.entries(view.players ?? {}).some(([id, p]) => id !== seat && !!p.inventories?.[inventory] && "redacted" in p.inventories[inventory]);
}

/** The key of the placed zone that holds this seat's choices, or undefined (the bottom bar). */
export function choicesZoneKey(table: Pick<PlacedTable, "regions"> | undefined, view: ProjectedState | undefined, seat: string, layout: PlayLayout | null | undefined): string | undefined {
  if (!table || !view) return undefined;
  // Only a zone this seat can read piece by piece: its own deck, which shows a count, is not a hand.
  const own = placedZones(table).filter((z) => z.ownerId === seat);
  const readable = (z: PlacedZone) => !("redacted" in z.data) && !partialOf(z.data) && !!slotsOf(z.data);
  const named = layout?.choicesZone;
  if (named !== undefined) return own.find((z) => z.inventory === named)?.key;
  return own.find((z) => readable(z) && hiddenFromOthers(view, seat, z.inventory))?.key;
}

/** The same choice on the readable table: its own hand place, or the place of the inventory the layout names. */
export function choicesPlaceKey(table: { players: { self?: boolean; places: Pick<Place, "key" | "inventory" | "role" | "closed">[] }[] }, named?: string): string | undefined {
  for (const p of table.players) {
    if (!p.self) continue;
    const place = named !== undefined ? p.places.find((pl) => pl.inventory === named) : p.places.find((pl) => pl.role === "hand" && !pl.closed);
    if (place) return place.key;
  }
  return undefined;
}
