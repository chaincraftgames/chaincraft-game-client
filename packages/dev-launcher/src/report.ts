// What the dev launcher prints: one line per contract event, the closing summary, and the manual checklist.

import type { LaunchMode } from "@chaincraftgames/client-launch";

import type { PlatformEvent } from "#lib/platform";

export function formatEvent(event: PlatformEvent): string {
  switch (event.type) {
    case "config-fetched":
      return event.status === 200 ? "config fetched (200)" : "config fetched (204, no config served)";
    case "save-accepted":
      return `save accepted, new ETag ${event.etag}`;
    case "save-rejected":
      return `save rejected: ${event.reason} (${event.status})`;
    case "return-hit":
      return "return URL hit: the client sent the player back";
    case "leak":
      return `CONTRACT VIOLATION: the ${event.secret} appeared in the ${event.where === "url" ? "URL" : "Referer"} of a ${event.method} request`;
  }
}

export function summarize(events: readonly PlatformEvent[], mode: LaunchMode): { lines: string[]; leaks: number } {
  const count = (type: PlatformEvent["type"]): number => events.filter((e) => e.type === type).length;
  const leaks = count("leak");
  const rejected = events.flatMap((e) => (e.type === "save-rejected" ? [e.reason] : []));

  const lines = [
    "Summary",
    `  config fetched:  ${count("config-fetched")}`,
    `  saves accepted:  ${count("save-accepted")}`,
    `  saves rejected:  ${rejected.length}${rejected.length > 0 ? ` (${[...new Set(rejected)].join(", ")})` : ""}`,
    `  return hits:     ${count("return-hit")}`,
    `  leaks:           ${leaks}`,
  ];
  if (leaks > 0) lines.push("FAIL: a token or grant reached a URL or a Referer header. See the violations above.");
  else lines.push("No leaks seen in the requests that reached the fake platform.");

  const notSeen: string[] = [];
  if (count("config-fetched") === 0) notSeen.push("the client never fetched the config");
  if (mode === "playtest" && count("save-accepted") + rejected.length === 0) notSeen.push("the client never tried to save");
  if (mode === "play" && count("return-hit") === 0) notSeen.push("the client never sent the player to the return URL");
  if (notSeen.length > 0) lines.push(`Not seen: ${notSeen.join("; ")}.`);
  return { lines, leaks };
}

export const CHECKLIST = [
  "Check by hand what the launcher cannot see:",
  "  [ ] The fragment (#token=...) is gone from the address bar once the client has started (use a seat's \"Open in tab\").",
  "  [ ] The client works with no config (run once without --config).",
  "  [ ] Each seat plays as its own player.",
  "  [ ] No token or grant reaches logs, analytics or requests to other origins.",
];
