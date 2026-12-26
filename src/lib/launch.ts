// The launch contract (client-launch-contract.md): everything this client needs to start comes in its launch URL. Parsing, the contract's
// types and fragment stripping come from @chaincraftgames/client-launch; this file adds what is this client's own choice: the refresh recovery
// below and adding the token and grant to the redaction list (redact.ts) the moment they are read.

import { parseLaunch, stripFragment, type LaunchResult } from "@chaincraftgames/client-launch";

import { addSecret } from "./play/redact";

export type { Launch, LaunchMode, LaunchProblem, LaunchResult } from "@chaincraftgames/client-launch";

// ---------------------------------------------------------------------------
// Refresh recovery (best effort)
// ---------------------------------------------------------------------------
// After the fragment is removed, a reload of the same window has no token in its address. This tab's own sessionStorage keeps the token for
// the same session and player so a reload can resume. It is never localStorage (nothing persists across launches), it is cleared when the
// seat is no longer valid or the player leaves, and a launch that carries a fresh token replaces it. Storage may be missing or blocked
// (partitioned iframes, privacy modes): then a reload needs a new launch, and nothing else breaks.

export interface TokenStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The storage key names the session and player only, never the token. */
export const tokenKey = (session: string, player: string): string => `chaincraft.client.seat:${session}:${player}`;

export function readStoredToken(storage: TokenStorage | undefined, session: string, player: string): string | undefined {
  try {
    return storage?.getItem(tokenKey(session, player)) || undefined;
  } catch {
    return undefined;
  }
}

export function keepToken(storage: TokenStorage | undefined, session: string, player: string, token: string): void {
  try {
    storage?.setItem(tokenKey(session, player), token);
  } catch {
    // Storage refused: a reload will need a new launch.
  }
}

export function forgetToken(storage: TokenStorage | undefined, session: string, player: string): void {
  try {
    storage?.removeItem(tokenKey(session, player));
  } catch {
    // Nothing else to do.
  }
}

// ---------------------------------------------------------------------------
// Capturing the launch in the browser
// ---------------------------------------------------------------------------

let captured: LaunchResult | undefined;

/**
 * Reads this window's launch ONCE: parses the address, keeps the token for a refresh (this tab's sessionStorage, best effort), and removes
 * the fragment from the address bar at once. A second call (React strict mode runs effects twice, a remount) returns the same result,
 * because the fragment is already gone by then.
 */
export function captureLaunch(win: Pick<Window, "history" | "location" | "sessionStorage"> = window): LaunchResult {
  if (captured) return captured;
  let storage: TokenStorage | undefined;
  try {
    storage = win.sessionStorage;
  } catch {
    storage = undefined;
  }
  const q = new URLSearchParams(win.location.search);
  const session = q.get("session");
  const player = q.get("player");
  const stored = session && player ? readStoredToken(storage, session, player) : undefined;
  const result = parseLaunch(win.location.search, win.location.hash, { storedToken: stored, onSecret: addSecret });
  // The token is out of the address before anything else runs.
  stripFragment(win);
  if (result.ok) keepToken(storage, result.launch.session, result.launch.player, result.launch.token);
  captured = result;
  return result;
}

/** The window's own sessionStorage, or undefined where the browser refuses it. */
export function windowStorage(win: Pick<Window, "sessionStorage"> = window): TokenStorage | undefined {
  try {
    return win.sessionStorage;
  } catch {
    return undefined;
  }
}

/** For tests only: forget the captured launch. */
export function resetCapturedLaunch(): void {
  captured = undefined;
}
