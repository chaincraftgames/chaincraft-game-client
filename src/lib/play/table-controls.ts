// Prompt controls on the table: actions answered from a panel, with
// no piece to select (a bid, a challenge). The layout's promptControls name
// which actions get a button and the inputs the engine asks after each, in
// order. Nothing else is the layout's or the client's: every option shown is
// one the server listed, either on the prompt itself or through the read-only
// query (POST /sessions/:id/query, this seat's own token), and the answers go
// through the card-first send path (use-table-intent.ts pendingStep, nextStep),
// one per prompt actually issued, each revalidated against that prompt.
//
// Pure, so the hook stays React glue and the rules are tested directly.

import type { LayoutPromptControl } from "@/lib/play/layout";
import { planPrompt } from "@/lib/play/prompt";
import { MAX_QUERIES } from "@chaincraftgames/protocol";
import type { QueryResult } from "@chaincraftgames/protocol";
import type { Move } from "@/lib/play/table-intent";
import type { IssuedPrompt } from "@chaincraftgames/protocol";
import type { PromptAnswer } from "@/lib/play/transport";

/** Inputs a control may have and still be answered from the table (deeper ones stay in Moves). */
export const MAX_CONTROL_INPUTS = 2;

/** One control the table can answer now, and where its answers start. */
export interface ReadyControl {
  control: LayoutPromptControl;
  /**
   * 0: this seat holds the action choice, so the action is the first answer.
   * 1: the engine chose the action itself (it was the only one) and already
   * asks for the control's first input.
   */
  startAt: 0 | 1;
  /** Answers before the control's first input, relative to the current prompt ([action] or []). */
  prefix: PromptAnswer[];
}

export type ControlStage =
  /** Nothing for the table: no prompt, another seat's prompt, or no control matches it. */
  | { kind: "none" }
  /** The controls this prompt allows, in the layout's order. */
  | { kind: "ready"; controls: ReadyControl[] }
  /** The prompt is a later input of a control (started in Moves): the table cannot know the earlier answers. */
  | { kind: "midway"; inputId: string };

const act = (actionId: string): PromptAnswer => ({ kind: "act", actionId });

/**
 * Which controls this seat's prompt allows. An action choice offers every
 * control whose action it lists. A value prompt matches a control when its
 * input id is that control's first input and no other control's (the frame
 * names no action, so an ambiguous input id is left to Moves).
 */
export function controlStage(prompt: IssuedPrompt | undefined, seat: string | undefined, controls: readonly LayoutPromptControl[]): ControlStage {
  if (!prompt || !seat || prompt.awaiting !== seat || controls.length === 0) return { kind: "none" };
  const plan = planPrompt(prompt);
  if (plan.kind === "actions") {
    const ready = controls
      .filter((c) => plan.actions.includes(c.action) && (c.inputs?.length ?? 0) <= MAX_CONTROL_INPUTS)
      .map((c): ReadyControl => ({ control: c, startAt: 0, prefix: [act(c.action)] }));
    return ready.length ? { kind: "ready", controls: ready } : { kind: "none" };
  }
  const id = prompt.input.id;
  const first = controls.filter((c) => c.inputs?.[0]?.input === id);
  if (first.length === 1 && (first[0].inputs?.length ?? 0) <= MAX_CONTROL_INPUTS && plan.kind === "options") {
    return { kind: "ready", controls: [{ control: first[0], startAt: 1, prefix: [] }] };
  }
  if (controls.some((c) => c.inputs?.some((i, k) => k > 0 && i.input === id))) return { kind: "midway", inputId: id };
  return { kind: "none" };
}

/** A query sequence's cache key (JSON of the answers). */
export const seqKey = (seq: readonly PromptAnswer[]): string => JSON.stringify(seq);

const offered = (r: QueryResult | undefined, inputId: string): PromptAnswer[] | undefined =>
  r?.kind === "next" && r.input.id === inputId && Array.isArray(r.options)
    ? r.options.filter((o): o is string | number | boolean => typeof o === "string" || typeof o === "number" || typeof o === "boolean")
    : undefined;

/** What the table knows of an input's options: the server's list, still asking, or nothing usable. */
export type InputOptions = PromptAnswer[] | "checking" | "unavailable";

/**
 * The options the server lists for input `k` of a ready control, given the
 * values already chosen for inputs 0..k-1. Input 0 of a control the engine
 * already asks for comes from the prompt itself; everything else from a query
 * result for exactly that sequence. A missing result reads "checking" while it
 * may still come, "unavailable" once its request failed.
 */
export function inputOptions(
  rc: ReadyControl,
  k: number,
  chosen: readonly PromptAnswer[],
  prompt: IssuedPrompt,
  results: ReadonlyMap<string, QueryResult | "failed">
): InputOptions {
  const input = rc.control.inputs?.[k];
  if (!input) return "unavailable";
  if (k === 0 && rc.startAt === 1) {
    const plan = planPrompt(prompt);
    return plan.kind === "options" ? plan.options : "unavailable";
  }
  const seq = [...rc.prefix, ...chosen.slice(0, k)];
  const r = results.get(seqKey(seq));
  if (r === undefined) return "checking";
  if (r === "failed") return "unavailable";
  return offered(r, input.input) ?? "unavailable";
}

/**
 * The query sequences still needed for these controls, at most MAX_QUERIES:
 * each control's own prefix (its first input's list), then, for a control with
 * a second input, one sequence per option of the first (its second input's
 * list), so changing the first value never waits for the network.
 */
export function neededSequences(
  stage: ControlStage,
  prompt: IssuedPrompt | undefined,
  results: ReadonlyMap<string, QueryResult | "failed">
): PromptAnswer[][] {
  if (stage.kind !== "ready" || !prompt) return [];
  const out: PromptAnswer[][] = [];
  const want = (seq: PromptAnswer[]) => {
    if (seq.length >= 1 && !results.has(seqKey(seq)) && !out.some((s) => seqKey(s) === seqKey(seq))) out.push(seq);
  };
  for (const rc of stage.controls) {
    const n = rc.control.inputs?.length ?? 0;
    if (n === 0) continue;
    if (rc.startAt === 0) want(rc.prefix);
    if (n < 2) continue;
    const firsts = inputOptions(rc, 0, [], prompt, results);
    if (Array.isArray(firsts)) for (const v of firsts) want([...rc.prefix, v]);
  }
  return out.slice(0, MAX_QUERIES);
}

/**
 * The move a control commits with these values, or why it cannot. Every
 * value must be one the server listed for that input on this path; the send
 * path revalidates each again against the prompt actually issued.
 */
export function controlMove(
  rc: ReadyControl,
  values: readonly PromptAnswer[],
  prompt: IssuedPrompt,
  results: ReadonlyMap<string, QueryResult | "failed">
): Move | { refuse: string } {
  const inputs = rc.control.inputs ?? [];
  if (values.length !== inputs.length) return { refuse: "choose every value first" };
  for (let k = 0; k < inputs.length; k++) {
    const opts = inputOptions(rc, k, values, prompt, results);
    if (!Array.isArray(opts)) return { refuse: opts === "checking" ? "still checking with the server" : "the server lists no choices here" };
    if (!opts.some((o) => o === values[k])) return { refuse: `${inputs[k].label} ${String(values[k])} is not offered` };
  }
  return {
    actionId: rc.control.action,
    target: { kind: "confirm" },
    steps: [act(rc.control.action), ...values],
    inputs: inputs.map((i) => i.input),
    startAt: rc.startAt,
  };
}

/**
 * The turn line: who acts now, from this seat's own frames only
 * (its prompt, the server's turn, the match outcome). Never a guess: with
 * nothing to go on it says nothing.
 */
export function turnLine(opts: {
  seat: string;
  holdsPrompt: boolean;
  actors?: readonly string[];
  winners?: readonly string[];
  /** the table's name for a player (Player N); the id when absent. */
  label?: (playerId: string) => string;
}): string | undefined {
  const { seat, holdsPrompt, actors, winners } = opts;
  const name = opts.label ?? ((id: string) => id);
  if (winners) {
    if (winners.length === 0) return "Game over";
    const named = winners.map((w) => (w === seat ? "you" : name(w)));
    return `Game over · ${named.join(" and ")} ${winners.length === 1 && winners[0] === seat ? "win" : winners.length === 1 ? "wins" : "win"}`;
  }
  if (holdsPrompt) return "Your turn";
  if (!actors || actors.length === 0) return undefined;
  if (actors.includes(seat)) return "Your turn";
  return `Waiting for ${actors.map(name).join(", ")}`;
}

/**
 * what the default Moves panel adds when the layout does not already draw a controls region (turn
 * line) or a messages region: whose turn it is, from this seat's own frames, and the latest game messages this
 * seat received, newest last, so the result of the last action is in view without opening the Report.
 */
export function movesStatus(opts: {
  layoutRegions?: readonly { controls?: true; messages?: number }[];
  seat?: string;
  holdsPrompt: boolean;
  actors?: readonly string[];
  winners?: readonly string[];
  messages?: readonly { content: string }[];
  count?: number;
}): { turn?: string; latest: string[] } {
  const regions = opts.layoutRegions ?? [];
  const hasControls = regions.some((r) => r.controls);
  const hasMessages = regions.some((r) => typeof r.messages === "number");
  const turn = !hasControls && opts.seat ? turnLine({ seat: opts.seat, holdsPrompt: opts.holdsPrompt, actors: opts.actors, winners: opts.winners }) : undefined;
  const latest = hasMessages ? [] : (opts.messages ?? []).slice(-(opts.count ?? 3)).map((m) => m.content);
  return { turn, latest };
}
