// The normalized seat view and its hash (same-revision replay).
//
// What is compared: the seat's last settled sync, `{ gameState, prompt }`,
// with prompt being the one this seat owes (or none). It is built from the
// sync frame (game-server src/api-types.ts:214-223, SyncServerMessage) by
// dropping exact protocol envelope paths, never by field name. A field named
// id, seq, time or timestamp inside the game state is game state and is kept.
//
// Serialization is deterministic: object keys sorted, arrays kept in order,
// except the offered set (OFFERED_SET_PATHS), which is compared as a sorted set.
//
// The hash is FNV-1a 64 over the UTF-8 bytes, hand-written here so it runs in
// any browser context, including plain http on a LAN address where Web Crypto
// is missing. It detects differences; it is not a security hash. Files are
// hashed with SHA-256 on the server (src/app/api/play/revision).
//
// No imports beyond types: this file runs under bun test and in the browser.

import type { IssuedPrompt, ProjectedState } from "@chaincraftgames/protocol";
import type { PromptAnswer } from "./transport";

/**
 * Protocol envelope paths dropped from a sync frame before comparing. Each is
 * delivery bookkeeping, not game state. Nothing else is dropped.
 */
export const ENVELOPE_PATHS: readonly { path: string; source: string; reason: string }[] = [
  {
    path: "type",
    source: "game-server src/api-types.ts:215",
    reason: "the frame's discriminator, always \"sync\"",
  },
  {
    path: "data.messages",
    source: "game-server src/api-types.ts:219; session-manager.ts:165-166, 186-189",
    reason:
      "a per-connection delivery queue: messages queued while this socket was away, emptied on every send, so its content depends on when the socket connected",
  },
  {
    path: "data.stateChangeSeq",
    source: "game-server src/api-types.ts:220; session-manager.ts:178",
    reason: "a per-player delivery counter of state-change frames sent",
  },
  {
    path: "data.messageSeq",
    source: "game-server src/api-types.ts:221; session-manager.ts:179",
    reason: "a per-player delivery counter of message frames sent",
  },
  {
    // the only prompt field dropped; every other prompt field is
    // still compared. Absent at the current pins, so their hashes are unchanged.
    path: "data.prompt.promptId",
    source: "game-server 20f9927a src/api-types.ts:200-201, 208, 220; session-manager.ts:434-462",
    reason: "a per-player delivery counter of prompts issued (WirePrompt), restarting at 1 in every session",
  },
];

/**
 * Paths compared as sorted sets: the offered set of the pending prompt. For an
 * action-select it is `input.type.actions` (and pass); for every other kind,
 * `options` (runtime src/orchestration/types.ts:108-136).
 */
export const OFFERED_SET_PATHS: readonly string[] = ["data.prompt.options", "data.prompt.input.type.actions"];

/** The kept part of a sync frame: `data.gameState` and `data.prompt`. */
export interface NormalizedView {
  gameState: ProjectedState | null;
  prompt: IssuedPrompt | null;
}

function dropPath(target: unknown, path: string[]): void {
  let node = target;
  for (let i = 0; i < path.length - 1; i++) {
    if (!node || typeof node !== "object") return;
    node = (node as Record<string, unknown>)[path[i]];
  }
  if (node && typeof node === "object") delete (node as Record<string, unknown>)[path[path.length - 1]];
}

/**
 * The normalized view of one seat: the sync frame minus ENVELOPE_PATHS. A
 * prompt arriving in a `prompt` frame (session-manager.ts:303-317) carries the
 * same suspension a later sync would; only the seat's own prompt counts.
 */
export function normalizeSync(frame: unknown): NormalizedView {
  const copy = JSON.parse(JSON.stringify(frame ?? {})) as Record<string, unknown>;
  for (const { path } of ENVELOPE_PATHS) dropPath(copy, path.split("."));
  const data = (copy.data ?? {}) as Record<string, unknown>;
  return {
    gameState: (data.gameState as ProjectedState | undefined) ?? null,
    prompt: (data.prompt as IssuedPrompt | undefined) ?? null,
  };
}

/** A seat's settled view and prompt, as the transport holds them, in normalized form. */
export function normalizeSeat(view: ProjectedState | undefined, prompt: IssuedPrompt | undefined): NormalizedView {
  return normalizeSync({ type: "sync", data: { gameState: view, prompt } });
}

/** Deterministic JSON: keys sorted, arrays in order, except arrays at a sorted-set path. */
export function canonicalJson(value: unknown, sortedSetPaths: readonly string[] = [], path = ""): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) {
    const items = value.map((v, i) => canonicalJson(v, sortedSetPaths, `${path}[${i}]`));
    if (sortedSetPaths.includes(path)) items.sort();
    return `[${items.join(",")}]`;
  }
  const keys = Object.keys(value as Record<string, unknown>)
    .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
    .sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k], sortedSetPaths, path ? `${path}.${k}` : k)}`)
    .join(",")}}`;
}

/** The normalized view's canonical text (the offered set sorted). */
export function viewText(view: NormalizedView): string {
  return canonicalJson({ data: { gameState: view.gameState, prompt: view.prompt } }, OFFERED_SET_PATHS);
}

/** FNV-1a 64-bit over the UTF-8 bytes of `text`, as 16 hex digits. */
export function fnv1a64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  // Four 16-bit limbs, low first: offset basis 0xcbf29ce484222325.
  let h0 = 0x2325;
  let h1 = 0x8422;
  let h2 = 0x9ce4;
  let h3 = 0xcbf2;
  for (let i = 0; i < bytes.length; i++) {
    h0 ^= bytes[i];
    // Multiply by the FNV prime 0x100000001b3 (limbs 0x01b3, 0, 0x0100, 0), mod 2^64.
    const t0 = h0 * 0x1b3;
    const t1 = h1 * 0x1b3;
    const t2 = h2 * 0x1b3 + h0 * 0x100;
    const t3 = h3 * 0x1b3 + h1 * 0x100;
    const c1 = t1 + (t0 >>> 16);
    const c2 = t2 + Math.floor(c1 / 0x10000);
    const c3 = t3 + Math.floor(c2 / 0x10000);
    h0 = t0 & 0xffff;
    h1 = c1 & 0xffff;
    h2 = c2 & 0xffff;
    h3 = c3 & 0xffff;
  }
  const hex = (n: number) => n.toString(16).padStart(4, "0");
  return `${hex(h3)}${hex(h2)}${hex(h1)}${hex(h0)}`;
}

/** The hash a record stores for a seat's view. */
export function viewHash(view: NormalizedView): string {
  return fnv1a64(viewText(view));
}

/** The answers a prompt offers, as canonical strings, sorted (action-select: each action, then pass). */
export function offeredSet(prompt: IssuedPrompt | undefined | null): string[] {
  if (!prompt) return [];
  const type = prompt.input?.type;
  const offered: PromptAnswer[] =
    type?.kind === "action-select"
      ? [
          ...(Array.isArray(type.actions) ? type.actions : []).map((actionId) => ({ kind: "act" as const, actionId })),
          ...(type.canPass ? [{ kind: "pass" as const }] : []),
        ]
      : Array.isArray(prompt.options)
        ? (prompt.options as PromptAnswer[])
        : [];
  return offered.map((o) => canonicalJson(o)).sort();
}

/** Whether `value` is one of the answers the prompt offers (only offered values). */
export function isOffered(prompt: IssuedPrompt | undefined | null, value: unknown): boolean {
  return offeredSet(prompt).includes(canonicalJson(value));
}
