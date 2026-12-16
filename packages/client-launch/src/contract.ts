// Constants and types of the client launch contract (docs/client-launch-contract.md in the platform repo).

/** The launch contract versions (`v`) this package supports. */
export const LAUNCH_CONTRACT_VERSIONS: readonly number[] = [1];

/** Query parameter names of a launch URL. Non-secret. */
export const LAUNCH_QUERY_PARAMS = {
  version: "v",
  mode: "mode",
  server: "server",
  session: "session",
  player: "player",
  gameVersion: "gameVersion",
  config: "config",
  definition: "definition",
  configSave: "configSave",
  assets: "assets",
  return: "return",
} as const;

/** Fragment parameter names of a launch URL. Secrets: never sent to a server, never logged. */
export const LAUNCH_FRAGMENT_PARAMS = {
  token: "token",
  grant: "grant",
} as const;

export type LaunchMode = "play" | "playtest";

export interface Launch {
  v: number;
  mode: LaunchMode;
  /** Base URL of the game server (REST and WebSocket), no trailing slash. */
  server: string;
  session: string;
  /** The player this client instance plays as. */
  player: string;
  gameVersion: string;
  /** URL to GET the client config; absent when the launch gave none. */
  config?: string;
  /** TBD in the contract; carried, not used. */
  definition?: string;
  /** Playtest only. */
  configSave?: string;
  /** Playtest only. */
  assets?: string;
  /** Where to send the player when they leave or the game ends, and nothing else (not a post-back target). Always an http(s) URL. */
  return?: string;
  /** The player token. Memory only. */
  token: string;
  /** Playtest only: the config write grant. Memory only. */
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
