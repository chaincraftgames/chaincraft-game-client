// Command line arguments of `chaincraft-dev-launcher`.

import { parseArgs } from "node:util";

import { serverBase, webUrl, type LaunchMode } from "@chaincraftgames/client-launch";

export interface CliOptions {
  client: string;
  server: string;
  game: string;
  seats: number;
  mode: LaunchMode;
  config?: string;
  write: boolean;
  port: number;
  open: boolean;
}

export type ParsedArgs = { kind: "run"; options: CliOptions } | { kind: "help" } | { kind: "error"; message: string };

export const USAGE = `Usage: chaincraft-dev-launcher --client <launchUrl> --game <gameId> [options]

A local stand-in for the ChainCraft platform. Creates a session on a game server,
serves and accepts the client config, and opens a playtest shell with one frame per
seat and a live log of what the client does.

Options:
  --client <url>      The client's launch URL (required)
  --game <id>         Game id on the game server (required)
  --server <url>      Game server (default http://127.0.0.1:3790)
  --seats <n>         Number of seats, 1 to 16 (default 2)
  --mode <mode>       playtest or play (default playtest)
  --config <file>     JSON file served as the client's config
  --write             Write configs the client saves back to --config
  --port <n>          Port of the launcher (default 3799)
  --no-open           Don't open the shell in a browser
  -h, --help          Show this help`;

const MAX_SEATS = 16;

export function parseCliArgs(argv: string[]): ParsedArgs {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      allowPositionals: false,
      options: {
        client: { type: "string" },
        server: { type: "string" },
        game: { type: "string" },
        seats: { type: "string" },
        mode: { type: "string" },
        config: { type: "string" },
        write: { type: "boolean" },
        port: { type: "string" },
        "no-open": { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    }));
  } catch (e) {
    return { kind: "error", message: e instanceof Error ? e.message : String(e) };
  }
  if (values.help) return { kind: "help" };
  const fail = (message: string): ParsedArgs => ({ kind: "error", message });

  if (!values.client) return fail("--client is required");
  if (!webUrl(values.client)) return fail("--client must be an absolute http(s) URL");
  if (!values.game) return fail("--game is required");

  const server = serverBase(values.server ?? "http://127.0.0.1:3790");
  if (!server) return fail("--server must be https, or http on a loopback host, without credentials");

  const seatsRaw = values.seats ?? "2";
  const seats = /^\d+$/.test(seatsRaw) ? Number(seatsRaw) : NaN;
  if (!(seats >= 1 && seats <= MAX_SEATS)) return fail(`--seats must be a whole number from 1 to ${MAX_SEATS}`);

  const mode = values.mode ?? "playtest";
  if (mode !== "playtest" && mode !== "play") return fail("--mode must be playtest or play");

  const portRaw = values.port ?? "3799";
  const port = /^\d+$/.test(portRaw) ? Number(portRaw) : NaN;
  if (!(port >= 0 && port <= 65535)) return fail("--port must be a whole number from 0 to 65535");

  if (values.write && !values.config) return fail("--write needs --config");

  return {
    kind: "run",
    options: { client: values.client, server, game: values.game, seats, mode, ...(values.config ? { config: values.config } : {}), write: values.write ?? false, port, open: !values["no-open"] },
  };
}
