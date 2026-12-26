#!/usr/bin/env node
// chaincraft-dev-launcher: a local stand-in for the ChainCraft platform's side of the launch contract.

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

import { buildLaunchUrl, LAUNCH_CONTRACT_VERSIONS } from "@chaincraftgames/client-launch";

import { parseCliArgs, USAGE } from "#lib/args";
import { startFakePlatform, type FakePlatform, type PlatformEvent } from "#lib/platform";
import { CHECKLIST, formatEvent, summarize } from "#lib/report";
import { createAndJoin, type SessionInfo } from "#lib/session";

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function openBrowser(url: string): void {
  const [command, args] =
    process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  const child = spawn(command, args, { stdio: "ignore", detached: true });
  child.on("error", () => console.log(`Could not open a browser. Open ${url} yourself.`));
  child.unref();
}

async function run(argv: string[]): Promise<number> {
  const parsed = parseCliArgs(argv);
  if (parsed.kind === "help") {
    console.log(USAGE);
    return 0;
  }
  if (parsed.kind === "error") {
    console.error(`${parsed.message}\n\n${USAGE}`);
    return 2;
  }
  const o = parsed.options;

  let configText: string | undefined;
  if (o.config) {
    try {
      configText = await readFile(o.config, "utf8");
      JSON.parse(configText);
    } catch (e) {
      console.error(`Cannot use --config ${o.config}: ${message(e)}`);
      return 2;
    }
  }

  let session: SessionInfo;
  try {
    session = await createAndJoin(o.server, o.game, o.seats);
  } catch (e) {
    console.error(message(e));
    return 1;
  }

  const grant = randomBytes(24).toString("base64url");
  let platform: FakePlatform | undefined;
  const onEvent = (event: PlatformEvent): void => {
    console.log(`[${new Date().toLocaleTimeString()}] ${formatEvent(event)}`);
    if (event.type === "save-accepted" && o.write && o.config && platform) {
      writeFile(o.config, platform.config() ?? "").catch((e: unknown) => console.error(`Could not write ${o.config}: ${message(e)}`));
    }
  };
  try {
    platform = await startFakePlatform({
      port: o.port,
      grant,
      secrets: [...session.seats.map((s) => ({ label: `token of seat ${s.player}`, value: s.token })), { label: "config grant", value: grant }],
      config: configText,
      onEvent,
    });
  } catch (e) {
    console.error(`Could not start the launcher on port ${o.port}: ${message(e)}`);
    return 1;
  }

  const urls: string[] = [];
  try {
    for (const seat of session.seats) {
      urls.push(
        buildLaunchUrl(o.client, {
          v: Math.max(...LAUNCH_CONTRACT_VERSIONS),
          mode: o.mode,
          server: o.server,
          session: session.sessionId,
          player: seat.player,
          gameVersion: `local:${o.game}`,
          config: `${platform.origin}/config`,
          token: seat.token,
          // As on the platform: a framed playtest seat has no return; the shell ends the playtest.
          ...(o.mode === "playtest" ? { configSave: `${platform.origin}/config`, grant } : { return: `${platform.origin}/return` }),
        }),
      );
    }
  } catch (e) {
    console.error(`Could not build a launch URL: ${message(e)}`);
    await platform.close();
    return 2;
  }

  platform.setShell({
    title: o.game,
    mode: o.mode,
    clientOrigin: new URL(o.client).origin,
    seats: session.seats.map((seat, i) => ({ label: `Seat ${seat.player}`, url: urls[i]! })),
  });
  const shellUrl = `${platform.origin}/`;

  console.log(`Session ${session.sessionId} of ${o.game} on ${o.server}: ${o.seats} seat(s), ${o.mode} mode.`);
  console.log(`Shell: ${shellUrl}\n`);
  console.log(`${CHECKLIST.join("\n")}\n`);
  if (o.open) openBrowser(shellUrl);
  console.log("Waiting for the client. Press Ctrl-C to end and see the summary.");

  await new Promise<void>((resolve) => {
    process.once("SIGINT", resolve);
    process.once("SIGTERM", resolve);
  });
  await platform.close();
  const { lines, leaks } = summarize(platform.events, o.mode);
  console.log(`\n${lines.join("\n")}`);
  return leaks > 0 ? 1 : 0;
}

run(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (e: unknown) => {
    console.error(message(e));
    process.exitCode = 1;
  },
);
