// Builds a launch URL for a client (docs/client-launch-contract.md). The inverse of parseLaunch.
// A bad input is a platform bug, so this throws instead of returning a result. Messages never contain the token or grant.

import {
  LAUNCH_CONTRACT_VERSIONS,
  LAUNCH_FRAGMENT_PARAMS,
  LAUNCH_QUERY_PARAMS,
  type Launch,
} from "#lib/contract";
import { serverBase, webUrl } from "#lib/parse";

/** What the platform supplies for one seat. `return` is only where the player goes when leaving. */
export type LaunchParams = Launch;

const MAX_ID_LENGTH = 200;

/** `launchUrl` is the client's registered launch URL; its own query parameters are kept and its fragment is replaced. */
export function buildLaunchUrl(
  launchUrl: string,
  params: LaunchParams,
): string {
  const P = LAUNCH_QUERY_PARAMS;
  const F = LAUNCH_FRAGMENT_PARAMS;

  const url = webUrl(launchUrl);
  if (!url) throw new Error("launchUrl must be an absolute http(s) URL");

  if (!LAUNCH_CONTRACT_VERSIONS.includes(params.v))
    throw new Error(`unsupported launch version ${String(params.v)}`);
  if (params.mode !== "play" && params.mode !== "playtest")
    throw new Error(`invalid mode ${String(params.mode)}`);

  for (const name of [
    "server",
    "session",
    "player",
    "gameVersion",
    "token",
  ] as const) {
    if (!params[name]) throw new Error(`missing required field ${name}`);
  }
  if (
    params.session.length > MAX_ID_LENGTH ||
    params.player.length > MAX_ID_LENGTH
  ) {
    throw new Error(
      `session and player must be at most ${MAX_ID_LENGTH} characters`,
    );
  }

  if (params.mode === "play") {
    for (const name of ["grant", "configSave", "assets"] as const) {
      if (params[name] !== undefined)
        throw new Error(`${name} is only allowed in playtest mode`);
    }
  }

  const server = serverBase(params.server);
  if (!server)
    throw new Error(
      "server must be an https URL, or http on a loopback host, without credentials",
    );

  const query = url.searchParams;
  query.delete(F.token);
  query.delete(F.grant);
  query.set(P.version, String(params.v));
  query.set(P.mode, params.mode);
  query.set(P.server, server);
  query.set(P.session, params.session);
  query.set(P.player, params.player);
  query.set(P.gameVersion, params.gameVersion);
  for (const name of [
    "config",
    "definition",
    "configSave",
    "assets",
    "return",
  ] as const) {
    const value = params[name];
    if (value === undefined) continue;
    const valid = webUrl(value);
    if (!valid) throw new Error(`${name} must be an absolute http(s) URL`);
    query.set(P[name], valid.toString());
  }

  const fragment = new URLSearchParams({ [F.token]: params.token });
  if (params.grant !== undefined) fragment.set(F.grant, params.grant);
  url.hash = fragment.toString();

  return url.toString();
}
