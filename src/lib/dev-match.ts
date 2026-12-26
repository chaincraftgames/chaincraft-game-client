// The test page's match, kept in this tab's sessionStorage so a refresh keeps the match and every seat. Pure: storage is passed in.
//
// The seat tokens live under their OWN key (chaincraft.dev.match), never under the single-seat client's per-seat keys
// (chaincraft.client.seat:<session>:<player>, src/lib/launch.ts). A standalone launch opened from this page therefore starts with no
// storage of its own (a new tab does not inherit the opener's sessionStorage when it is opened without an opener) and with only the one
// seat its link names. Every token is added to the redaction list (redact.ts) the moment it is read or stored, so no report or log can hold one.

import { buildLaunchUrl } from "@chaincraftgames/client-launch";

import { addSecret } from "./play/redact";

export interface DevSeat {
  player: string;
  token: string;
}

export interface DevMatch {
  server: string;
  session: string;
  gameId: string;
  /** The `config` URL of every seat's launch, fixed when the match started. */
  config?: string;
  /** The line that says which layout is in use. */
  layout: string;
  seats: DevSeat[];
}

export const DEV_MATCH_KEY = "chaincraft.dev.match";

export interface DevStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Every token of a match goes on the redaction list. Safe to call again. */
export function registerSecrets(match: Pick<DevMatch, "seats">): void {
  for (const seat of match.seats) addSecret(seat.token);
}

const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;

function parseMatch(raw: unknown): DevMatch | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const m = raw as Record<string, unknown>;
  if (!isStr(m.server) || !isStr(m.session) || !isStr(m.gameId) || typeof m.layout !== "string" || !Array.isArray(m.seats) || m.seats.length === 0) return undefined;
  const seats: DevSeat[] = [];
  for (const s of m.seats) {
    if (!s || typeof s !== "object" || !isStr((s as DevSeat).player) || !isStr((s as DevSeat).token)) return undefined;
    seats.push({ player: (s as DevSeat).player, token: (s as DevSeat).token });
  }
  return { server: m.server, session: m.session, gameId: m.gameId, ...(isStr(m.config) ? { config: m.config } : {}), layout: m.layout, seats };
}

export function saveMatch(storage: DevStorage | undefined, match: DevMatch): void {
  registerSecrets(match);
  try {
    storage?.setItem(DEV_MATCH_KEY, JSON.stringify(match));
  } catch {
    // Storage refused: a refresh will need a new match.
  }
}

export function loadMatch(storage: DevStorage | undefined): DevMatch | undefined {
  let raw: string | null | undefined;
  try {
    raw = storage?.getItem(DEV_MATCH_KEY);
  } catch {
    return undefined;
  }
  if (!raw) return undefined;
  try {
    const match = parseMatch(JSON.parse(raw));
    if (match) registerSecrets(match);
    return match;
  } catch {
    return undefined;
  }
}

/** A new match (or a seat that is gone) forgets the old one's tokens. */
export function clearMatch(storage: DevStorage | undefined): void {
  try {
    storage?.removeItem(DEV_MATCH_KEY);
  } catch {
    // Nothing else to do.
  }
}

/**
 * The launch URL for one seat (contract v1): the query holds what is not secret, the fragment holds the token. Always playtest.
 * `returnTo` is the page a framed seat posts its turn to; it is left out for a standalone tab, which has no page to tell.
 * TODO(chaincraft-seat): `return` should mean only "leave"; the post-back needs its own mechanism (client-launch-package-plan.md, step 10).
 */
export function launchUrlFor(origin: string, match: DevMatch, seat: DevSeat, opts: { returnTo?: string } = {}): string {
  return buildLaunchUrl(`${origin}/play`, {
    v: 1,
    mode: "playtest",
    server: match.server,
    session: match.session,
    player: seat.player,
    gameVersion: match.gameId,
    token: seat.token,
    ...(match.config ? { config: match.config } : {}),
    ...(opts.returnTo ? { return: opts.returnTo } : {}),
  });
}
