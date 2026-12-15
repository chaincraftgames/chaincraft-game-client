// The launch contract (client-launch-contract.md, draft v1): everything this client needs to start comes in its launch URL.
// Pure: no React, no DOM reads except through the arguments, no storage. The page (src/app/play/page.tsx) hands in
// location.search and location.hash, then removes the fragment at once (stripFragment) and never keeps it anywhere else.
//
//   <launch url>?v=1&mode=play|playtest&server=<url>&session=<id>&player=<id>&gameVersion=<id>
//                &config=<url>&definition=<url>&configSave=<url>&assets=<url>&return=<url>
//                #token=<player token>&grant=<config grant>
//
// The token and the grant are secrets: they are read from the fragment, held in memory, added to the redaction list (redact.ts)
// and never put in a URL, a log, a report or an error message. For a refresh of the same window the token is also kept in that window's
// own sessionStorage, until the match completes or the seat is gone (see "Refresh recovery" below).

import { addSecret } from "./play/redact";

/** The launch contract versions this client supports. */
export const SUPPORTED_LAUNCH_VERSIONS: readonly number[] = [1];

export type LaunchMode = "play" | "playtest";

export interface Launch {
  v: number;
  mode: LaunchMode;
  /** Base URL of the game server (REST and WebSocket), no trailing slash. The only place the engine address comes from. */
  server: string;
  session: string;
  /** The player this client instance plays as. */
  player: string;
  gameVersion: string;
  /** URL to GET the client config; absent when the launch gave none. */
  config?: string;
  /** TBD in the contract; carried, not used. */
  definition?: string;
  /** Playtest only; used by the playtest seam, never in this version. */
  configSave?: string;
  assets?: string;
  /** Where to send the player when they leave or the game ends. Always an http(s) URL. */
  return?: string;
  /** The player token. Memory only. */
  token: string;
  /** Playtest only: the config write grant. Memory only; this version never saves. */
  grant?: string;
}

export type LaunchProblem =
  | "missing-param"
  | "bad-param"
  | "unsupported-version"
  | "bad-mode"
  | "insecure-server"
  | "no-token";

export type LaunchResult = { ok: true; launch: Launch } | { ok: false; problem: LaunchProblem; message: string };

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/** An absolute http(s) URL without a trailing slash, or undefined. Anything else (javascript:, data:, a relative path) is refused. */
export function webUrl(raw: string | null | undefined): URL | undefined {
  if (!raw) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  return url.protocol === "https:" || url.protocol === "http:" ? url : undefined;
}

/** The server base: https anywhere, http only for a loopback host (local development). */
export function serverBase(raw: string | null | undefined): string | undefined {
  const url = webUrl(raw);
  if (!url) return undefined;
  if (url.protocol === "http:" && !LOOPBACK.has(url.hostname)) return undefined;
  if (url.username || url.password) return undefined;
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}

/** Reads the fragment's secrets: `token` and `grant` (a missing one is undefined). */
export function parseFragment(hash: string): { token?: string; grant?: string } {
  const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const token = params.get("token") || undefined;
  const grant = params.get("grant") || undefined;
  return { token, grant };
}

/**
 * Reads a launch from the page's query string and fragment. `storedToken` is the best-effort refresh recovery (the page passes what
 * this tab kept for the same session and player, or nothing): it is used only when the fragment carries no token.
 */
export function parseLaunch(search: string, hash: string, storedToken?: string): LaunchResult {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const fail = (problem: LaunchProblem, message: string): LaunchResult => ({ ok: false, problem, message });

  const vRaw = q.get("v");
  if (vRaw === null) return fail("missing-param", "This link is missing its launch version. Open the game again from ChainCraft.");
  const v = /^\d+$/.test(vRaw) ? Number(vRaw) : NaN;
  if (!SUPPORTED_LAUNCH_VERSIONS.includes(v)) {
    return fail("unsupported-version", `This game was opened with launch version ${vRaw.slice(0, 12)}, which this client does not support. Open the game again from ChainCraft.`);
  }
  const mode = q.get("mode");
  if (mode !== "play" && mode !== "playtest") return fail("bad-mode", "This link has no valid mode. Open the game again from ChainCraft.");

  const missing = ["server", "session", "player", "gameVersion"].filter((k) => !q.get(k));
  if (missing.length > 0) return fail("missing-param", `This link is incomplete (missing ${missing.join(", ")}). Open the game again from ChainCraft.`);

  const server = serverBase(q.get("server"));
  if (!server) return fail("insecure-server", "This link points at a game server this client will not connect to. Open the game again from ChainCraft.");

  const session = q.get("session")!;
  const player = q.get("player")!;
  if (session.length > 200 || player.length > 200) return fail("bad-param", "This link has a value that is too long. Open the game again from ChainCraft.");

  const fragment = parseFragment(hash);
  const token = fragment.token ?? storedToken;
  if (!token) return fail("no-token", "This seat's sign-in is no longer in this window. Open the game again from ChainCraft.");
  addSecret(token);
  if (fragment.grant) addSecret(fragment.grant);

  const optionalUrl = (name: string): string | undefined => {
    const url = webUrl(q.get(name));
    return url ? url.toString() : undefined;
  };
  return {
    ok: true,
    launch: {
      v,
      mode,
      server,
      session,
      player,
      gameVersion: q.get("gameVersion")!,
      ...(optionalUrl("config") ? { config: optionalUrl("config") } : {}),
      ...(optionalUrl("definition") ? { definition: optionalUrl("definition") } : {}),
      ...(mode === "playtest" && optionalUrl("configSave") ? { configSave: optionalUrl("configSave") } : {}),
      ...(mode === "playtest" && optionalUrl("assets") ? { assets: optionalUrl("assets") } : {}),
      ...(optionalUrl("return") ? { return: optionalUrl("return") } : {}),
      token,
      ...(mode === "playtest" && fragment.grant ? { grant: fragment.grant } : {}),
    },
  };
}

/** The address with its fragment removed, for history.replaceState: path and query only. */
export function addressWithoutFragment(pathname: string, search: string): string {
  return `${pathname}${search}`;
}

/** Removes the fragment from the address bar at once, without a navigation and without a new history entry. */
export function stripFragment(win: Pick<Window, "history" | "location"> = window): void {
  if (!win.location.hash) return;
  win.history.replaceState(win.history.state, "", addressWithoutFragment(win.location.pathname, win.location.search));
}

// ---------------------------------------------------------------------------
// Refresh recovery (best effort)
// ---------------------------------------------------------------------------
// After the fragment is removed, a reload of the same window has no token in its address. This tab's own sessionStorage keeps the token for
// the same session and player so a reload can resume. It is never localStorage (nothing persists across launches), it is cleared when the
// seat is no longer valid, the match completes or the player leaves, and a launch that carries a fresh token replaces it. Storage may be missing or blocked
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
  const result = parseLaunch(win.location.search, win.location.hash, stored);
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
