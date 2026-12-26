// What the Moves panel can do with a prompt, read from the prompt frame alone.
// The client never invents a choice: it answers only with an
// option the server offered, and sends nothing otherwise.

import type { IssuedPrompt, RequestedInputType } from "@chaincraftgames/protocol";

/**
 * Input kinds the runtime lists choices for (runtime orchestration/options.ts:28-44).
 * For these, absent `options` means the engine offered none. Every other kind
 * is free-form there (options.ts:46-50) and has no list by design.
 */
const LISTED_KINDS = new Set(["enum", "boolean", "player-select", "gamepiece-select"]);

export type PromptPlan =
  /** action-select: one button per action id, plus Pass when allowed (game-step.ts:483-495). */
  | { kind: "actions"; actions: string[]; canPass: boolean }
  /** One button per offered option, each sent as is (game-step.ts:496-503). */
  | { kind: "options"; options: (string | number | boolean)[] }
  /** A choice prompt with absent or empty options: nothing can be sent. */
  | { kind: "no-choices"; issue14: boolean }
  /**
   * A free-form number: one field, sent as a JSON number. Only the
   * frame's declared type is read: min and max inclusive when present, and
   * whole numbers unless `integer` is false (gamedef actions.ts:144 and
   * runtime types.ts NumberInputType, both "defaults to true").
   */
  | { kind: "number"; min?: number; max?: number; integer: boolean }
  /** A free-form kind, or options that cannot survive the JSON round trip. */
  | { kind: "unsupported" };

const isPrimitive = (v: unknown): v is string | number | boolean =>
  typeof v === "string" || typeof v === "number" || typeof v === "boolean";

/**
 * True only for the frame game-server issue #14 documents: a gamepiece-select whose input type gives `fromPlayer` as `{ param }`,
 * with `options` absent. Read from the frame, never guessed from the game.
 */
export function matchesIssue14(prompt: IssuedPrompt): boolean {
  const type = prompt.input?.type;
  // TODO(protocol request 2): `fromPlayer` is not in the protocol (a gamepiece-select names `ownerId`, resolved by the server, which is
  // what game-server issue #14 asked for). Read here only as an untyped field of an older frame; delete this check once the protocol
  // confirms `fromPlayer` is retired.
  const from = (type as { fromPlayer?: unknown } | undefined)?.fromPlayer;
  return (
    type?.kind === "gamepiece-select" &&
    prompt.options === undefined &&
    !!from &&
    typeof from === "object" &&
    !Array.isArray(from) &&
    typeof (from as { param?: unknown }).param === "string"
  );
}

export function planPrompt(prompt: IssuedPrompt): PromptPlan {
  const type = prompt.input.type;
  if (type.kind === "action-select") {
    const actions = type.actions;
    if (!Array.isArray(actions) || !actions.every((a) => typeof a === "string")) return { kind: "unsupported" };
    const canPass = type.canPass === true;
    if (actions.length === 0 && !canPass) return { kind: "no-choices", issue14: false };
    return { kind: "actions", actions, canPass };
  }
  if (prompt.options === undefined && type.kind === "number") return planNumber(type);
  if (prompt.options === undefined) {
    return LISTED_KINDS.has(type.kind) ? { kind: "no-choices", issue14: matchesIssue14(prompt) } : { kind: "unsupported" };
  }
  if (!Array.isArray(prompt.options)) return { kind: "unsupported" };
  if (prompt.options.length === 0) return { kind: "no-choices", issue14: false };
  if (!prompt.options.every(isPrimitive)) return { kind: "unsupported" };
  return { kind: "options", options: prompt.options };
}

const finite = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

function planNumber(type: Extract<RequestedInputType, { kind: "number" }>): PromptPlan {
  const min = finite(type.min);
  const max = finite(type.max);
  if ((type.min !== undefined && min === undefined) || (type.max !== undefined && max === undefined)) return { kind: "unsupported" };
  if (type.integer !== undefined && typeof type.integer !== "boolean") return { kind: "unsupported" };
  return { kind: "number", ...(min !== undefined && { min }), ...(max !== undefined && { max }), integer: type.integer !== false };
}

/**
 * Reads a typed entry against a number plan's declared type. Returns the
 * number to send, or why it cannot be sent. Nothing beyond the declared type
 * is checked; whether the value is legal in the game is the server's call.
 */
export function parseNumberEntry(
  text: string,
  plan: { min?: number; max?: number; integer: boolean },
): { ok: true; value: number } | { ok: false; reason: "empty" | "not-a-number" | "not-whole" | "out-of-range" } {
  const t = text.trim();
  if (t === "") return { ok: false, reason: "empty" };
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return { ok: false, reason: "not-a-number" };
  const value = Number(t);
  if (!Number.isFinite(value)) return { ok: false, reason: "not-a-number" };
  const broken = numberRule(value, plan);
  return broken ? { ok: false, reason: broken } : { ok: true, value };
}

/** The declared type's whole-number and min/max rules for a finite number, or which one it breaks. */
function numberRule(value: number, plan: { min?: number; max?: number; integer: boolean }): "not-whole" | "out-of-range" | undefined {
  if (plan.integer && !Number.isInteger(value)) return "not-whole";
  if ((plan.min !== undefined && value < plan.min) || (plan.max !== undefined && value > plan.max)) return "out-of-range";
  return undefined;
}

/**
 * Whether `value` may be sent as the answer to a number prompt: the
 * prompt plans as a number (declared kind number, no options, a well-formed
 * declared type), the value is a finite JSON number (never a numeric string,
 * NaN or Infinity), and it keeps the declared whole-number and min/max rules.
 * False for any other prompt. Like the field, this reads the declared type
 * only; it does not stand in for the server's validation of the move.
 */
export function acceptsNumber(prompt: IssuedPrompt, value: unknown): boolean {
  const plan = planPrompt(prompt);
  return plan.kind === "number" && typeof value === "number" && Number.isFinite(value) && numberRule(value, plan) === undefined;
}

/** An offered integer string in canonical form: no leading zeros, no plus, optional minus, never "-0". */
const CANONICAL_INTEGER = /^(0|-?[1-9]\d*)$/;

/**
 * An options plan whose offered values are all canonical integer strings
 *, drawn as a number field. `offered` is exactly the offered set;
 * min and max are its smallest and largest values. The answer is always one of
 * the offered strings.
 */
export type IntegerListPlan = { kind: "integer-list"; offered: string[]; min: number; max: number };

/**
 * Derives the integer-list plan from an options plan, or null when any option
 * is not a string holding a canonical safe integer. Only the Moves panel's
 * drawing uses it; planPrompt and every path that reads it are unchanged.
 */
export function integerListPlan(plan: PromptPlan): IntegerListPlan | null {
  if (plan.kind !== "options") return null;
  const values: number[] = [];
  for (const o of plan.options) {
    if (typeof o !== "string" || !CANONICAL_INTEGER.test(o) || !Number.isSafeInteger(Number(o))) return null;
    values.push(Number(o));
  }
  return { kind: "integer-list", offered: plan.options as string[], min: Math.min(...values), max: Math.max(...values) };
}

/**
 * Reads a typed entry against an integer-list plan with the number field's own
 * rules (parseNumberEntry, whole numbers within min and max), then writes it
 * canonically and returns the offered string equal to it. A whole number
 * inside the range that was not offered is "not-offered". Nothing else is sent.
 */
export function pickIntegerOption(
  text: string,
  plan: IntegerListPlan,
): { ok: true; value: string } | { ok: false; reason: "empty" | "not-a-number" | "not-whole" | "out-of-range" | "not-offered" } {
  const parsed = parseNumberEntry(text, { min: plan.min, max: plan.max, integer: true });
  if (!parsed.ok) return parsed;
  const canonical = String(parsed.value);
  const offered = plan.offered.find((o) => o === canonical);
  return offered === undefined ? { ok: false, reason: "not-offered" } : { ok: true, value: offered };
}

/** The range a number plan declares, as "1–30", "≥ 1", "≤ 30" or "" when it declares none. */
export function numberRange(plan: { min?: number; max?: number }): string {
  if (plan.min !== undefined && plan.max !== undefined) return `${plan.min}–${plan.max}`;
  if (plan.min !== undefined) return `≥ ${plan.min}`;
  if (plan.max !== undefined) return `≤ ${plan.max}`;
  return "";
}

/**
 * The words on the button that sends {kind:"pass"}. "End turn" only
 * where the pass ends the acting player's turn: the passable action choice of
 * a turn. At runtime 1810f9a1 canPass is true only on an action-select from a
 * passable choice or a repeat (grammar.ts resolveLegalActions), and a pass
 * there always completes the player's grammar at that turn node, so their turn
 * ends (grammar.ts advanceGrammarCursor). Any other pass keeps "Pass". Wording
 * only: the value sent, the log, the report and replay records keep "pass".
 */
export function passLabel(prompt: IssuedPrompt): "End turn" | "Pass" {
  const type = prompt.input.type;
  return type.kind === "action-select" && type.canPass === true ? "End turn" : "Pass";
}

/** The prompt's label. action-select carries none of its own (runtime orchestration/types.ts:108-110). */
export function promptLabel(prompt: IssuedPrompt): string {
  const type = prompt.input.type;
  return prompt.label ?? prompt.input.label ?? (type.kind === "action-select" ? "Choose an action" : prompt.input.id);
}
