// Pure: which piece is the face-up top of a pile the spec declares `top-revealed`, from this seat's OWN data only.
//
// What a seat receives (traced on Crazy Eights and Gin Rummy): the pile's inventory entry is a bare count, and the
// view's `gamepieces` lists every card the seat has ever been shown, with `ownerId` the LAST owner (a card played from a hand to the
// discard keeps its player as owner), so neither the view nor an owner filter says which card is on top. The one thing that does is the
// seat's own state-change frames: a `piece:moved` event whose `to` is the pile, with the card's id, in order (seq).
//
// So the top is the card of the newest frame that moved a card onto the pile, and it stays the top only while no later event touches
// the pile in any other way. Anything else is "unknown" and the pile stays a back and a count:
//   - no frame yet (a fresh or reloaded tab: the sync carries no order, only the cards),
//   - a gap in the frame sequence (an update this seat did not receive),
//   - a card moved off the pile (the opponent's draw reaches this seat with the id redacted, so which card is now on top is not known),
//   - the moved card's id redacted, any other event that names the pile, or a card the view does not hold face up.
// Never read: another seat's frames or view, the full game state, a discard seen earlier "that may have moved", or the rules of the game.

import { countOf, isConcealed, partialOf } from "@/lib/play/place";
import { REDACTED_PIECE_ID } from "@chaincraftgames/protocol";
import type { ProjectedInventory, ProjectedState, StateChangeEvent } from "@chaincraftgames/protocol";

export interface SeatFrame {
  seq: number;
  events: readonly StateChangeEvent[];
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The pile an event side names: its inventory id and owner ("" for a shared pile), or undefined when the side is no inventory. */
function side(v: unknown): { inventory: string; owner: string } | undefined {
  const inv = isObj(v) && isObj(v.inventory) ? v.inventory : undefined;
  if (!inv || typeof inv.inventoryId !== "string") return undefined;
  return { inventory: inv.inventoryId, owner: typeof inv.ownerId === "string" ? inv.ownerId : "" };
}

/** An `inventory:top-changed` event (runtime 28fd2b0): the pile and its final top (null: empty; "__redacted__": not shown to this seat). */
function topChange(ev: unknown): { inventory: string; owner: string; pieceId: string | null } | undefined {
  if (!isObj(ev) || ev.kind !== "inventory:top-changed" || !isObj(ev.inventory) || typeof ev.inventory.inventoryId !== "string") return undefined;
  if (ev.pieceId !== null && typeof ev.pieceId !== "string") return undefined;
  return { inventory: ev.inventory.inventoryId, owner: typeof ev.inventory.ownerId === "string" ? ev.inventory.ownerId : "", pieceId: ev.pieceId };
}

/** The pile's entry once the server has said its top changed: only what the event and the held view say; the count stays the view's. */
function redrawn(data: ProjectedInventory, pieceId: string | null, view: ProjectedState): ProjectedInventory {
  if (!("redacted" in data)) return data;
  if (pieceId === null) return { redacted: "count-only", count: 0 };
  const part = partialOf(data);
  const count = countOf(data) || undefined; // a count of 0 is out of date once there is a top: no number until the sync
  if (pieceId !== REDACTED_PIECE_ID && !isConcealed(view.gamepieces?.[pieceId])) {
    return { redacted: "partial", structure: "stack", ...(count !== undefined ? { count } : {}), visible: [{ at: 0, pieceId }] };
  }
  // The new top is not one this view can read: the old one is taken off, and nothing is named in its place.
  if (!part) return data;
  return count !== undefined ? { redacted: "count-only", count } : { redacted: "partial", structure: "stack", visible: [] };
}

/**
 * the view as the table draws its piles between a state-change frame and the re-sync: for each pile that an
 * `inventory:top-changed` event newer than the view (`seq` above `viewSeq`) names, the entry redrawn from that event. With no such
 * event, or no `viewSeq`, the view itself (the same object). The next sync replaces all of it.
 */
export function withTopChanges(view: ProjectedState, frames: readonly SeatFrame[] | undefined, viewSeq: number | undefined): ProjectedState {
  if (viewSeq === undefined) return view;
  const said = new Map<string, { inventory: string; owner: string; pieceId: string | null }>();
  for (const frame of frames ?? []) {
    if (frame.seq <= viewSeq) continue;
    for (const ev of frame.events) {
      const t = topChange(ev);
      if (t) said.set(`${t.owner}|${t.inventory}`, t);
    }
  }
  let out = view;
  for (const { inventory, owner, pieceId } of said.values()) {
    const held = owner ? out.players?.[owner]?.inventories : out.gameInventories;
    const data = held?.[inventory];
    if (!held || !data) continue;
    const next = redrawn(data, pieceId, view);
    if (next === data) continue;
    const inventories = { ...held, [inventory]: next };
    out = owner ? { ...out, players: { ...out.players, [owner]: { ...out.players[owner], inventories } } } : { ...out, gameInventories: inventories };
  }
  return out;
}

/**
 * The id of the pile's top card, or undefined when this seat's own frames do not establish it. `view` is the seat's current view: the
 * card must be in it, face up, with nothing hidden about it.
 */
export function topCardOf(
  frames: readonly SeatFrame[] | undefined,
  view: ProjectedState,
  pile: { inventory: string; ownerId?: string },
): string | undefined {
  let top: string | undefined;
  let last: number | undefined;
  const owner = pile.ownerId ?? "";
  for (const frame of frames ?? []) {
    // An update this seat did not receive may have changed the pile: whatever was known before it is not known now.
    if (last !== undefined && frame.seq !== last + 1) top = undefined;
    last = frame.seq;
    for (const ev of frame.events) {
      // the server's own statement of this pile's top (runtime 28fd2b0) is taken as said.
      const said = topChange(ev);
      if (said) {
        if (said.inventory === pile.inventory && said.owner === owner) top = said.pieceId && said.pieceId !== REDACTED_PIECE_ID ? said.pieceId : undefined;
        continue;
      }
      const from = isObj(ev) ? side(ev.from) : undefined;
      const to = isObj(ev) ? side(ev.to) : undefined;
      const mentions = !!ev && JSON.stringify(ev).includes(`"inventoryId":${JSON.stringify(pile.inventory)}`);
      const fromHere = !!from && from.inventory === pile.inventory && from.owner === owner;
      const toHere = !!to && to.inventory === pile.inventory && to.owner === owner;
      if (!mentions && !fromHere && !toHere) continue;
      const id = "pieceId" in ev && typeof ev.pieceId === "string" ? ev.pieceId : undefined;
      if (ev.kind === "piece:moved" && toHere && !fromHere && id && id !== REDACTED_PIECE_ID) top = id;
      else top = undefined; // any other way the pile changed, or an id this seat was not given
    }
  }
  if (!top) return undefined;
  const piece = view.gamepieces?.[top];
  if (!piece || piece.faceUp === false) return undefined;
  return top;
}
