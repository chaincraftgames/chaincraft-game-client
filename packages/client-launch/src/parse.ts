// Parses a launch URL (docs/client-launch-contract.md). Pure: no DOM reads except through the arguments, no storage.
//
//   <launch url>?v=1&mode=play|playtest&server=<url>&session=<id>&player=<id>&gameVersion=<id>
//                &config=<url>&definition=<url>&configSave=<url>&assets=<url>&return=<url>
//                #token=<player token>&grant=<config grant>
//
// The token and the grant are secrets: never put them in a URL, a log, a report or an error message.

import {
  LAUNCH_CONTRACT_VERSIONS,
  LAUNCH_FRAGMENT_PARAMS,
  LAUNCH_QUERY_PARAMS,
  type LaunchProblem,
  type LaunchResult,
} from "#lib/contract";

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/** An absolute http(s) URL, or undefined. Anything else (javascript:, data:, a relative path) is refused. */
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

/** The server base without a trailing slash: https anywhere, http only for a loopback host. */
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
  const token = params.get(LAUNCH_FRAGMENT_PARAMS.token) || undefined;
  const grant = params.get(LAUNCH_FRAGMENT_PARAMS.grant) || undefined;
  return { token, grant };
}

export interface ParseLaunchOptions {
  /** Used only when the fragment carries no token (refresh recovery, kept by the caller). */
  storedToken?: string;
  /** Called with the token and the grant, so the caller can add them to its log redaction. */
  onSecret?: (secret: string) => void;
}

/** Reads a launch from the page's query string and fragment. */
export function parseLaunch(search: string, hash: string, opts: ParseLaunchOptions = {}): LaunchResult {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const fail = (problem: LaunchProblem, message: string): LaunchResult => ({ ok: false, problem, message });
  const P = LAUNCH_QUERY_PARAMS;

  const vRaw = q.get(P.version);
  if (vRaw === null) return fail("missing-param", "This link is missing its launch version. Open the game again from ChainCraft.");
  const v = /^\d+$/.test(vRaw) ? Number(vRaw) : NaN;
  if (!LAUNCH_CONTRACT_VERSIONS.includes(v)) {
    return fail("unsupported-version", `This game was opened with launch version ${vRaw.slice(0, 12)}, which this client does not support. Open the game again from ChainCraft.`);
  }
  const mode = q.get(P.mode);
  if (mode !== "play" && mode !== "playtest") return fail("bad-mode", "This link has no valid mode. Open the game again from ChainCraft.");

  const missing = [P.server, P.session, P.player, P.gameVersion].filter((k) => !q.get(k));
  if (missing.length > 0) return fail("missing-param", `This link is incomplete (missing ${missing.join(", ")}). Open the game again from ChainCraft.`);

  const server = serverBase(q.get(P.server));
  if (!server) return fail("insecure-server", "This link points at a game server this client will not connect to. Open the game again from ChainCraft.");

  const session = q.get(P.session)!;
  const player = q.get(P.player)!;
  if (session.length > 200 || player.length > 200) return fail("bad-param", "This link has a value that is too long. Open the game again from ChainCraft.");

  const fragment = parseFragment(hash);
  const token = fragment.token ?? opts.storedToken;
  if (!token) return fail("no-token", "This seat's sign-in is no longer in this window. Open the game again from ChainCraft.");
  opts.onSecret?.(token);
  if (fragment.grant) opts.onSecret?.(fragment.grant);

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
      gameVersion: q.get(P.gameVersion)!,
      ...(optionalUrl(P.config) ? { config: optionalUrl(P.config) } : {}),
      ...(optionalUrl(P.definition) ? { definition: optionalUrl(P.definition) } : {}),
      ...(mode === "playtest" && optionalUrl(P.configSave) ? { configSave: optionalUrl(P.configSave) } : {}),
      ...(mode === "playtest" && optionalUrl(P.assets) ? { assets: optionalUrl(P.assets) } : {}),
      ...(optionalUrl(P.return) ? { return: optionalUrl(P.return) } : {}),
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
