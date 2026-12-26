// "What just happened". Pure: the lines for the newest update this seat received, from this seat's own
// projected state-change events and nothing else.
//
// Seat-safe by construction: a piece the server hid from this seat arrives as "__redacted__" and stays "a hidden piece";
// no other seat's view, hand or log is read, and no outcome is worked out from what is absent. The words come from the
// events (a piece moved between two zones; a property went from one value to another) and from the spec's own labels
// where the game's display file has them, else the ids. What a game's rule calls the event ("a miss", "a flip") is
// not in the events, so it is not said: where the events cannot tell two outcomes apart the caller sees the same lines
// and the gap goes to the spec author or the engine, not into this file.

import { REDACTED_PIECE_ID } from "@chaincraftgames/protocol";
import { pieceName, humanize, type GameDisplay } from "@/lib/play/generic-table";
import type { ProjectedState, StateChangeEvent } from "@chaincraftgames/protocol";

/** The pieceId the server sends for a piece this seat may not see (runtime state/projection.ts). */
const MAX_LINES = 6;
const MAX_NAMES = 4;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const show = (v: unknown): string => (typeof v === "string" ? v : v === undefined ? "?" : typeof v === "object" ? JSON.stringify(v) : String(v));

function zone(side: unknown, display?: GameDisplay | null): string {
  const inv = isObj(side) && isObj(side.inventory) ? side.inventory : undefined;
  const id = inv ? str(inv.inventoryId) : undefined;
  if (!id) return "somewhere";
  const label = display?.inventories?.[id]?.label ?? humanize(id);
  const owner = inv ? str(inv.ownerId) : undefined;
  return owner ? `${owner}'s ${label.toLowerCase()}` : label;
}

function nameOf(id: unknown, view: ProjectedState | undefined, display?: GameDisplay | null): string {
  if (id === REDACTED_PIECE_ID) return "a hidden piece";
  const pid = str(id);
  if (!pid) return "a piece";
  return pieceName(pid, view?.gamepieces?.[pid], display);
}

const names = (list: string[]) => (list.length <= MAX_NAMES ? list.join(", ") : `${list.slice(0, MAX_NAMES).join(", ")} +${list.length - MAX_NAMES}`);

/** The lines for one update's events (every one a plain statement of what the event says; unchanged values say nothing). */
export function updateLines(events: readonly StateChangeEvent[], view: ProjectedState | undefined, display?: GameDisplay | null): string[] {
  const moves: string[] = [];
  const pieceChanges = new Map<string, string[]>();
  const changed: string[] = [];
  const other: string[] = [];
  for (const raw of events as readonly unknown[]) {
    if (!isObj(raw)) continue;
    switch (str(raw.kind)) {
      case "piece:moved":
        moves.push(`${nameOf(raw.pieceId, view, display)}: ${zone(raw.from, display)} → ${zone(raw.to, display)}`);
        break;
      case "piece:property-changed": {
        if (raw.oldValue === raw.newValue) break;
        const prop = str(raw.property) ?? "a value";
        const key = `${humanize(prop)} ${show(raw.oldValue)} → ${show(raw.newValue)}`;
        (pieceChanges.get(key) ?? pieceChanges.set(key, []).get(key)!).push(nameOf(raw.pieceId, view, display));
        break;
      }
      case "state:property-changed": {
        if (raw.oldValue === raw.newValue) break;
        const who = raw.scope === "player" ? `${str(raw.playerId) ?? "a player"} ` : "";
        changed.push(`${who}${humanize(str(raw.property) ?? "a value")} ${show(raw.oldValue)} → ${show(raw.newValue)}`);
        break;
      }
      case "piece:flipped":
        other.push(`${nameOf(raw.pieceId, view, display)} turned ${raw.faceUp === true ? "face up" : "face down"}`);
        break;
      default:
        break;
    }
  }
  const lines: string[] = [];
  // Identical consecutive moves ("a hidden piece: A's hand → B's hand" twice) read once, with a count.
  for (const m of moves) {
    const last = lines[lines.length - 1];
    const base = last?.replace(/ ×\d+$/, "");
    if (base === m) lines[lines.length - 1] = `${m} ×${(Number(/ ×(\d+)$/.exec(last)?.[1]) || 1) + 1}`;
    else lines.push(m);
  }
  lines.push(...other);
  for (const [text, ids] of pieceChanges) lines.push(`${text}: ${names(ids)}`);
  if (changed.length > 0) lines.push(`Changed: ${changed.join(" · ")}`);
  return lines;
}

/** The newest update this seat received that has something to say, and its lines (at most a few, with a count of the rest). */
export function justHappened(frames: readonly { seq: number; events: readonly StateChangeEvent[] }[], view: ProjectedState | undefined, display?: GameDisplay | null): { seq: number; lines: string[] } | null {
  const newest = [...frames].sort((a, b) => b.seq - a.seq);
  for (const f of newest) {
    const lines = updateLines(f.events, view, display);
    if (lines.length === 0) continue;
    return { seq: f.seq, lines: lines.length > MAX_LINES ? [...lines.slice(0, MAX_LINES), `+${lines.length - MAX_LINES} more`] : lines };
  }
  return null;
}
