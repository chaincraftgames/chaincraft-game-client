// What to do with a frame from the server, before anything reads it. Pure.
//
// The protocol grows by adding: a new frame type or a new optional field keeps the same protocol version (the protocol's
// version.ts), so a frame type this client does not know is ignored (the report says so, once, as information) and a field it does
// not know is never looked at. A frame of a type this client DOES know that is not shaped as the protocol says is a different
// thing: that is reported as an error with the reason, and the frame is not used, so one bad frame cannot throw inside the page.

import { PROTOCOL_VERSION } from "@chaincraftgames/protocol";

/** The frame types this client reads. */
export const KNOWN_FRAMES: ReadonlySet<string> = new Set([
  "sync",
  "prompt",
  "action-forfeited",
  "state-change",
  "message",
  "complete",
  "aborted",
  "player-status-update",
  "turn-start",
  "turn-end",
  "error",
]);

export type FrameCheck = { kind: "ok"; type: string } | { kind: "unknown"; type: string } | { kind: "malformed"; type: string; reason: string };

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Whether a frame is one this client reads, one it does not know (ignored), or a known one that is not shaped as the protocol says. */
export function checkFrame(msg: unknown): FrameCheck {
  if (!isObject(msg)) return { kind: "malformed", type: "?", reason: "the frame is not an object" };
  const type = msg.type;
  if (typeof type !== "string" || type === "") return { kind: "malformed", type: "?", reason: "the frame has no type" };
  if (!KNOWN_FRAMES.has(type)) return { kind: "unknown", type };
  const bad = (reason: string): FrameCheck => ({ kind: "malformed", type, reason });
  const data = msg.data;
  switch (type) {
    case "state-change":
      if (typeof msg.seq !== "number") return bad("seq is not a number");
      return Array.isArray(data) ? { kind: "ok", type } : bad("data is not a list of events");
    case "message":
      if (typeof msg.seq !== "number") return bad("seq is not a number");
      return isObject(data) ? { kind: "ok", type } : bad("data is not an object");
    case "sync":
      if (!isObject(data)) return bad("data is not an object");
      if ("messages" in data && data.messages !== undefined && !Array.isArray(data.messages)) return bad("messages is not a list");
      return { kind: "ok", type };
    case "player-status-update":
      return isObject(data) && typeof data.id === "string" ? { kind: "ok", type } : bad("data has no player id");
    case "error":
      return isObject(data) && typeof data.code === "string" ? { kind: "ok", type } : bad("data has no error code");
    default:
      return isObject(data) ? { kind: "ok", type } : bad("data is not an object");
  }
}

export type VersionCheck = { kind: "match" } | { kind: "absent" } | { kind: "mismatch"; server: unknown };

/** Compares the version a sync carries with the protocol version this client was built for. */
export function checkProtocolVersion(syncData: Record<string, unknown>): VersionCheck {
  const v = syncData.protocolVersion;
  if (v === undefined) return { kind: "absent" };
  return v === PROTOCOL_VERSION ? { kind: "match" } : { kind: "mismatch", server: v };
}

/** The sentence a player (or a developer) reads when the versions differ. */
export function mismatchText(server: unknown): string {
  const said = typeof server === "number" ? `version ${server}` : "a version this client cannot read";
  return `This game server speaks protocol ${said}, and this client was built for version ${PROTOCOL_VERSION}, so it may misread what the server sends. Nothing more will be sent and it will not reconnect. Open the game again from ChainCraft, or ask for a client built for the server's version.`;
}
