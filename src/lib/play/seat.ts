// The seat this window plays: the player id and token come from the launch URL (src/lib/launch.ts). Nothing here persists anything
// (the launch module keeps the token in this window's sessionStorage for refresh recovery until the match completes or the seat is gone, best effort). The token is never part of a URL, a log or a
// message shown to the player.

import type { SeatState } from "./transport";

export interface SeatIdentity {
  playerId: string;
  token: string;
  /** Set once this window has sent this seat's Ready (markReadyOnce). */
  readySent?: boolean;
}

/**
 * Marks the seat Ready once, as soon as its socket is open and before the match starts. The launcher decides who is in the match, so
 * the client has no Ready button: a seat that was launched is a seat that is ready. `ready` sends the message and says whether it went out.
 */
export function markReadyOnce(
  identity: SeatIdentity,
  state: Pick<SeatState, "started" | "connection" | "statuses">,
  ready: () => boolean | undefined
): void {
  if (identity.readySent || state.started || state.connection !== "open") return;
  if (state.statuses[identity.playerId] === "ready" || ready()) identity.readySent = true;
}
