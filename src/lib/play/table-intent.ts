// Card-first play select a piece on
// the table, then click a highlighted target. This file is the pure planner;
// the hook that queries and sends is _components/use-table-intent.ts.
//
// What decides what: the layout's tableActions say which actions are table
// gestures, from which zone, and which gesture ends a no-target action (a
// zone to place on, or the opponent's portrait). Everything else comes from
// the server: which pieces start which action (a read-only query against the
// open action-select), what each next input lists, and, while sending, the
// options of every prompt actually issued. The client recreates no rule: a
// piece the server does not list is "Not playable now", with no reason,
// because the engine gives none.
//
// Sending is step by step ( option A): one answer per prompt the
// server actually issues, and each only if that prompt is the expected input
// and still lists the planned value. Anything else stops the move; nothing
// stale is ever sent.
//
// the layout's setupActions (a mulligan swap) join the same path
// as confirm-on-card entries for any piece type. From the action choice, the
// selected piece must be in the server's list for the action's input; then
// the confirm sends the action and the piece. When the action's piece prompt
// is already open (started in Moves), the confirm answers only that prompt.

import type { LayoutTableAction, PlayLayout } from "@/lib/play/layout";
import { slotsOf } from "@/lib/play/place";
import { planPrompt } from "@/lib/play/prompt";
import type { QueryResult } from "@chaincraftgames/protocol";
import type { IssuedPrompt, ProjectedState } from "@chaincraftgames/protocol";
import type { PromptAnswer } from "@/lib/play/transport";

/** One table gesture: a piece type (any type when absent) and the action it starts. */
export interface TableEntry extends LayoutTableAction {
  type?: string;
  /** setup actions only: the confirm button's words. */
  label?: string;
  /** setup actions only: the id of the action's piece input. */
  setupInput?: string;
}

/** the layout's setup actions as table entries for any piece type, confirmed on the card. */
function setupEntries(layout: PlayLayout): TableEntry[] {
  return (layout.setupActions ?? []).map((s) => ({ action: s.action, label: s.label, setupInput: s.input, ...(s.from ? { from: s.from } : {}) }));
}

/** The table gestures a layout names: tableActions, else (older layouts) playActions, which only ever confirm on the card; then its setup actions. */
export function tableEntries(layout: PlayLayout | null | undefined): TableEntry[] {
  if (!layout) return [];
  if (layout.tableActions) {
    return [...Object.entries(layout.tableActions).flatMap(([type, list]) => list.map((e) => ({ ...e, type }))), ...setupEntries(layout)];
  }
  return [
    ...Object.entries(layout.playActions ?? {}).map(([type, p]) => ({ type, action: p.action, ...(p.from ? { from: p.from } : {}) })),
    ...setupEntries(layout),
  ];
}

/** Whether a table entry applies to a piece of this type (a setup action applies to any). */
const forType = (e: TableEntry, typeId: string) => e.type === undefined || e.type === typeId;

export interface QuerySequence {
  actionId: string;
  responses: PromptAnswer[];
}

const act = (actionId: string): PromptAnswer => ({ kind: "act", actionId });

/** The per-view "starts" query: one sequence per offered action a table entry names. Empty unless the prompt is this seat's action-select. */
export function startsQueries(prompt: IssuedPrompt | undefined, seat: string, entries: TableEntry[]): QuerySequence[] {
  if (!prompt || prompt.awaiting !== seat || prompt.input?.type?.kind !== "action-select") return [];
  const plan = planPrompt(prompt);
  if (plan.kind !== "actions") return [];
  const named = [...new Set(entries.map((e) => e.action))];
  return named.filter((a) => plan.actions.includes(a)).map((a) => ({ actionId: a, responses: [act(a)] }));
}

/** Per action: the first input the server would ask, and the pieces it lists. Only gamepiece-selects with options count. */
export type Starts = Record<string, { inputId: string; options: string[] }>;

export function readStarts(queries: QuerySequence[], results: QueryResult[]): Starts {
  const out: Starts = {};
  queries.forEach((q, i) => {
    const r = results[i];
    if (r?.kind !== "next" || r.input.type.kind !== "gamepiece-select" || !Array.isArray(r.options)) return;
    out[q.actionId] = { inputId: r.input.id, options: r.options.filter((o): o is string => typeof o === "string") };
  });
  return out;
}

export interface Candidate {
  entry: TableEntry;
  /** The input the piece answers (from the starts query). */
  firstInput: string;
}

/** Whether the seat's inventory `from` lists the piece (any zone when `from` is absent). */
function inZone(view: ProjectedState, seat: string, from: string | undefined, pieceId: string): boolean {
  if (!from) return true;
  const inv = view.players?.[seat]?.inventories?.[from];
  const slots = inv ? slotsOf(inv) : null;
  return !!slots?.some((s) => s.id === pieceId);
}

/** Whether a selected piece is one a table entry could start from: this seat's, of a named type, in a named zone. */
export function isTablePiece(view: ProjectedState | undefined, seat: string, entries: TableEntry[], pieceId: string | undefined): boolean {
  const piece = pieceId ? view?.gamepieces?.[pieceId] : undefined;
  if (!view || !piece || !pieceId || piece.ownerId !== seat) return false;
  return entries.some((e) => forType(e, piece.typeId) && inZone(view, seat, e.from, pieceId));
}

/**
 * whether the piece sits in a zone a table entry places pieces into
 * (a creature already on the field). Layout words only, for picking feedback
 * wording; it decides nothing about legality.
 */
export function inPlacedZone(view: ProjectedState | undefined, seat: string, entries: TableEntry[], pieceId: string): boolean {
  return !!view && entries.some((e) => !!e.place && inZone(view, seat, e.place, pieceId));
}

/** The actions the server says this piece can start now. */
export function candidatesFor(
  pieceId: string,
  view: ProjectedState,
  seat: string,
  entries: TableEntry[],
  starts: Starts
): Candidate[] {
  const piece = view.gamepieces?.[pieceId];
  if (!piece || piece.ownerId !== seat) return [];
  return entries
    .filter((e) => forType(e, piece.typeId) && inZone(view, seat, e.from, pieceId))
    .filter((e) => starts[e.action]?.options.includes(pieceId))
    // a setup action counts only when the server asks the input the layout names.
    .filter((e) => e.setupInput === undefined || starts[e.action].inputId === e.setupInput)
    .map((e) => ({ entry: e, firstInput: starts[e.action].inputId }));
}

/**
 * One request's sequences for a selected piece: for each candidate, the action
 * and the piece, and the same followed by each player in the view (the
 * answer to a player-select such as defenderOwner, when there is one).
 */
export function targetQueries(candidates: Candidate[], pieceId: string, view: ProjectedState): QuerySequence[] {
  const players = Object.keys(view.players ?? {});
  return candidates.flatMap((c) => [
    { actionId: c.entry.action, responses: [act(c.entry.action), pieceId] },
    ...players.map((p) => ({ actionId: c.entry.action, responses: [act(c.entry.action), pieceId, p] })),
  ]);
}

export type Target =
  | { kind: "piece"; id: string }
  | { kind: "zone"; inventory: string; ownerId: string }
  | { kind: "portrait"; playerId: string }
  /** The card-local Play confirmation: the action asks for nothing more and no gesture target is named. */
  | { kind: "confirm" };

export const targetKey = (t: Target): string =>
  t.kind === "piece" ? `piece:${t.id}` : t.kind === "zone" ? `zone:${t.ownerId}:${t.inventory}` : t.kind === "portrait" ? `portrait:${t.playerId}` : "confirm";

export interface Move {
  actionId: string;
  target: Target;
  /** Every answer, in order: the action, then each input's value. */
  steps: PromptAnswer[];
  /** The input id each answer after the action is for (steps[k] answers inputs[k - 1]). */
  inputs: string[];
  /** The table entry's zone the piece came from (the confirmation's words). */
  from?: string;
  /** the confirm button's words, from the layout's setup action. */
  label?: string;
  /** The confirm button's words, from the layout's table action (confirmLabel). */
  confirmLabel?: string;
  /** answers already sent before this confirm (1: the action was started in Moves). */
  startAt?: number;
}

/**
 * The single other player when there are exactly two: the
 * only case where a recipient portrait is honoured. Undefined otherwise.
 */
export function soleOpponent(view: ProjectedState, seat: string): string | undefined {
  const players = Object.keys(view.players ?? {});
  return players.length === 2 && players.includes(seat) ? players.find((p) => p !== seat) : undefined;
}

const listed = (r: QueryResult | undefined, kind: string): string[] | undefined =>
  r?.kind === "next" && r.input.type.kind === kind && Array.isArray(r.options)
    ? r.options.filter((o): o is string => typeof o === "string")
    : undefined;

/**
 * The moves a selected piece can make, from the target query's results
 * (targetQueries' order). The target decides the action: a target two
 * actions share is left to Moves.
 */
export function movesFrom(
  candidates: Candidate[],
  pieceId: string,
  results: QueryResult[],
  view: ProjectedState,
  seat: string
): Move[] {
  const players = Object.keys(view.players ?? {});
  const per = 1 + players.length;
  const moves: Move[] = [];
  candidates.forEach((c, ci) => {
    const a = act(c.entry.action);
    const first = results[ci * per];
    if (first?.kind === "complete") {
      const opponent = soleOpponent(view, seat);
      const target: Target = c.entry.place
        ? { kind: "zone", inventory: c.entry.place, ownerId: seat }
        : c.entry.recipient === "opponent" && opponent
          ? { kind: "portrait", playerId: opponent }
          : { kind: "confirm" };
      moves.push({
        actionId: c.entry.action,
        target,
        steps: [a, pieceId],
        inputs: [c.firstInput],
        from: c.entry.from,
        ...(c.entry.label ? { label: c.entry.label } : {}),
        ...(c.entry.confirmLabel ? { confirmLabel: c.entry.confirmLabel } : {}),
      });
      return;
    }
    if (first?.kind !== "next") return; // boundary, illegal, or missing: not a table move
    const pieces = listed(first, "gamepiece-select");
    if (pieces) {
      for (const id of pieces) {
        if (view.gamepieces?.[id]) moves.push({ actionId: c.entry.action, target: { kind: "piece", id }, steps: [a, pieceId, id], inputs: [c.firstInput, first.input.id], from: c.entry.from });
      }
      return;
    }
    const owners = listed(first, "player-select");
    if (!owners) return;
    players.forEach((p, pi) => {
      if (!owners.includes(p)) return;
      const second = results[ci * per + 1 + pi];
      const ids = listed(second, "gamepiece-select");
      if (!ids || second?.kind !== "next") return;
      for (const id of ids) {
        // The clicked piece's owner answers the player input; only pieces that player owns.
        if (view.gamepieces?.[id]?.ownerId !== p) continue;
        moves.push({ actionId: c.entry.action, target: { kind: "piece", id }, steps: [a, pieceId, p, id], inputs: [c.firstInput, first.input.id, second.input.id], from: c.entry.from });
      }
    });
  });
  // The target decides the action: drop any target that two different actions share.
  const actionsBy = new Map<string, Set<string>>();
  for (const m of moves) actionsBy.set(targetKey(m.target), (actionsBy.get(targetKey(m.target)) ?? new Set()).add(m.actionId));
  return moves.filter((m) => actionsBy.get(targetKey(m.target))!.size === 1);
}

export type StepDecision = { send: PromptAnswer } | { stop: string } | "wait" | "done";

const sameAnswer = (a: unknown, b: unknown) => a === b;

/**
 * The step-by-step rule. `sent` answers of `move` are already out; `prompt`
 * is this seat's actual pending prompt (undefined while none is open). The
 * next answer goes only if this prompt is the one expected and still lists it.
 */
export function nextStep(move: Move, sent: number, prompt: IssuedPrompt | undefined): StepDecision {
  if (sent >= move.steps.length) return "done";
  if (!prompt) return "wait";
  const plan = planPrompt(prompt);
  if (sent === 0) {
    if (plan.kind !== "actions" || !plan.actions.includes(move.actionId)) return { stop: `${move.actionId} is no longer offered` };
    return { send: move.steps[0] };
  }
  if (plan.kind === "actions") return { stop: "the server did not ask for the next answer" };
  if (prompt.input.id !== move.inputs[sent - 1]) return { stop: `the server asked for ${prompt.input.id}, not ${move.inputs[sent - 1]}` };
  const value = move.steps[sent];
  if (plan.kind !== "options" || !plan.options.some((o) => sameAnswer(o, value))) return { stop: "the planned choice is no longer offered" };
  return { send: value };
}

/** The plain line for a refused or stopped move: what happened, never a guess at why. */
export function stopLine(reason: string, sent: number): string {
  return sent > 0
    ? `The move stopped part way: ${reason}. Finish it in Moves, or use Undo there.`
    : `The move was not sent: ${reason}.`;
}

/** The line for a server rejection after a send, from the transport's error text ("<code>: <message>"). */
export function rejectionLine(errorText: string | undefined, sent: number): string {
  const code = errorText?.split(":")[0];
  const what =
    code === "illegal-action"
      ? "the server refused it as not allowed now"
      : code === "stale-prompt"
        ? "the game had moved on, so the server did not take it"
        : "the server refused it";
  return sent > 1
    ? `The move stopped part way: ${what}. Finish it in Moves, or use Undo there.`
    : `The move did not go through: ${what}. Nothing changed.`;
}

// ---------------------------------------------------------------------------
// Query cache and budget. Pure, so the hook stays React glue.
// ---------------------------------------------------------------------------

/** Requests per view. */
export const MAX_REQUESTS = 8;
/** Sequences evaluated per view. */
export const MAX_EVALS = 32;

/** The key query results belong to: this seat's promptId and its whole view with that prompt (viewHash). Any state change gives a new key. */
export function viewKey(view: ProjectedState | undefined, prompt: IssuedPrompt | undefined, hash: (v: ProjectedState, p: IssuedPrompt) => string): string | undefined {
  return view && prompt?.promptId !== undefined ? `${prompt.promptId}:${hash(view, prompt)}` : undefined;
}

/**
 * the setup action whose piece prompt is open now, or undefined.
 * The prompt frame names no action, so this reads the authoritative prompt
 * sequence: this seat's prompt just before (promptId one lower; ids are
 * per-seat and consecutive) was its action choice offering exactly one
 * action, a setup action, and the open prompt is a piece choice for the input
 * that setup action names. Anything else is not a setup prompt.
 */
export function setupChoice(
  prompt: IssuedPrompt | undefined,
  previous: IssuedPrompt | undefined,
  seat: string | undefined,
  entries: TableEntry[]
): TableEntry | undefined {
  if (!seat || !prompt || prompt.awaiting !== seat || prompt.input?.type?.kind !== "gamepiece-select") return undefined;
  if (!previous || previous.awaiting !== seat || previous.promptId === undefined || prompt.promptId !== previous.promptId + 1) return undefined;
  if (previous.input?.type?.kind !== "action-select") return undefined;
  const plan = planPrompt(previous);
  if (plan.kind !== "actions" || plan.actions.length !== 1) return undefined;
  return entries.find((e) => e.setupInput !== undefined && e.action === plan.actions[0] && e.setupInput === prompt.input.id);
}

/** whether this seat's prompt now is a setup action's choice or piece prompt (the mulligan's window). */
export function setupOpen(
  prompt: IssuedPrompt | undefined,
  previous: IssuedPrompt | undefined,
  seat: string | undefined,
  entries: TableEntry[]
): boolean {
  if (!seat || !prompt || prompt.awaiting !== seat) return false;
  if (prompt.input?.type?.kind === "action-select") {
    const plan = planPrompt(prompt);
    return plan.kind === "actions" && entries.some((e) => e.setupInput !== undefined && plan.actions.includes(e.action));
  }
  return !!setupChoice(prompt, previous, seat, entries);
}

/** this seat's last two distinct prompts, as its own frames delivered them. */
export interface SeenPrompts {
  current?: IssuedPrompt;
  previous?: IssuedPrompt;
}

/** records `prompt` when it is a new one (another promptId); an absent prompt changes nothing. */
export function trackPrompt(seen: SeenPrompts, prompt: IssuedPrompt | undefined): SeenPrompts {
  return prompt && prompt.promptId !== seen.current?.promptId ? { previous: seen.current, current: prompt } : seen;
}

/** the prompt seen just before `prompt`, when `prompt` is the one last recorded. */
export const previousOf = (seen: SeenPrompts, prompt: IssuedPrompt | undefined): IssuedPrompt | undefined =>
  prompt && prompt.promptId === seen.current?.promptId ? seen.previous : undefined;

/**
 * whether the setup window just closed for this seat, judged only
 * on a settled, open seat (a send's gap between prompts is not a close).
 * Returns the deselect decision and the window state to remember.
 */
export function setupClosed(was: boolean, now: boolean, settledOpen: boolean): { deselect: boolean; was: boolean } {
  if (!settledOpen) return { deselect: false, was };
  return { deselect: was && !now, was: now };
}

/** What the card-local strip shows for the selected piece. */
export type Armed =
  | { pieceId: string; name: string; status: "checking" | "not-playable" | "paused" }
  | {
      pieceId: string;
      name: string;
      status: "targets";
      moves: Move[];
      /** The opponent named by a recipient move, for the strip's words. */
      recipient?: string;
    };

type Status = "pending" | "done" | "failed";

export interface QueryContext {
  key?: string;
  seat?: string;
  view?: ProjectedState;
  prompt?: IssuedPrompt;
  pieceId?: string;
  entries: TableEntry[];
  /** this seat's prompt just before `prompt` (for setupChoice). */
  previous?: IssuedPrompt;
}

export interface QueryRequest {
  key: string;
  sequences: QuerySequence[];
  /** Records the results (undefined: failed, refused or unreachable). */
  apply(results: QueryResult[] | undefined): void;
}

/**
 * One seat's query results, keyed by view (viewKey) and, for targets, by
 * view and selected piece. One request in flight; at most MAX_REQUESTS
 * requests and MAX_EVALS sequences per view; a failed request is not retried
 * for that view.
 */
export class TableQueries {
  readonly starts = new Map<string, { status: Status; starts?: Starts }>();
  readonly targets = new Map<string, { status: Status; candidates?: Candidate[]; moves?: Move[] }>();
  readonly budget = new Map<string, { requests: number; evals: number }>();
  inFlight = false;

  /** Forgets every result and budget not for `key` (a new view, or none). */
  keep(key: string | undefined): void {
    for (const map of [this.starts, this.targets, this.budget] as Map<string, unknown>[]) {
      for (const k of [...map.keys()]) if (!key || (k !== key && !k.startsWith(`${key}|`))) map.delete(k);
    }
  }

  private spend(key: string, n: number): boolean {
    const b = this.budget.get(key) ?? { requests: 0, evals: 0 };
    if (b.requests + 1 > MAX_REQUESTS || b.evals + n > MAX_EVALS) return false;
    this.budget.set(key, { requests: b.requests + 1, evals: b.evals + n });
    return true;
  }

  spent(key: string | undefined): boolean {
    const b = key ? this.budget.get(key) : undefined;
    return !!b && (b.requests >= MAX_REQUESTS || b.evals >= MAX_EVALS);
  }

  /**
   * The next request to send for this view and selection, or undefined.
   * Settles without a request what needs none (no table gesture on this
   * prompt, a piece the server listed for no action), and marks a request
   * the budget refuses as failed.
   */
  next(ctx: QueryContext): QueryRequest | undefined {
    const { key, seat, view, pieceId, entries } = ctx;
    if (this.inFlight || !key || !seat || !view || entries.length === 0) return undefined;
    const s = this.starts.get(key);
    if (!s) {
      const qs = startsQueries(ctx.prompt, seat, entries);
      if (qs.length === 0) {
        this.starts.set(key, { status: "done", starts: {} });
        return undefined;
      }
      if (!this.spend(key, qs.length)) {
        this.starts.set(key, { status: "failed" });
        return undefined;
      }
      this.starts.set(key, { status: "pending" });
      return {
        key,
        sequences: qs,
        apply: (results) => this.starts.set(key, results ? { status: "done", starts: readStarts(qs, results) } : { status: "failed" }),
      };
    }
    if (s.status !== "done" || !pieceId) return undefined;
    const tk = `${key}|${pieceId}`;
    if (this.targets.has(tk)) return undefined;
    const candidates = candidatesFor(pieceId, view, seat, entries, s.starts!);
    if (candidates.length === 0) {
      this.targets.set(tk, { status: "done", candidates, moves: [] });
      return undefined;
    }
    const qs = targetQueries(candidates, pieceId, view);
    if (!this.spend(key, qs.length)) {
      this.targets.set(tk, { status: "failed", candidates });
      return undefined;
    }
    this.targets.set(tk, { status: "pending", candidates });
    return {
      key,
      sequences: qs,
      apply: (results) =>
        this.targets.set(
          tk,
          results ? { status: "done", candidates, moves: movesFrom(candidates, pieceId, results, view, seat) } : { status: "failed", candidates }
        ),
    };
  }

  /**
   * A request came back. Results for a view that is no longer current are
   * discarded (false), and that request's entry is dropped so the current
   * view asks again; otherwise they are recorded (true).
   */
  finish(req: QueryRequest, currentKey: string | undefined, results: QueryResult[] | undefined): boolean {
    this.inFlight = false;
    if (req.key !== currentKey) return false;
    req.apply(results);
    return true;
  }

  /**
   * whether a piece could start a table gesture now, from this
   * view's settled starts result (the server listed it for an action). False
   * while that result is pending, failed or for another view.
   */
  startable(ctx: Pick<QueryContext, "key" | "seat" | "view" | "entries"> & { pieceId: string }): boolean {
    const { key, seat, view, entries, pieceId } = ctx;
    if (!key || !seat || !view) return false;
    const s = this.starts.get(key);
    return s?.status === "done" && candidatesFor(pieceId, view, seat, entries, s.starts!).length > 0;
  }

  /** What the strip shows for the selected piece; undefined when the piece is not one a table gesture could start, or the prompt is not this seat's action choice. */
  armed(ctx: QueryContext & { ready: boolean; name: string }): Armed | undefined {
    const { key, seat, view, prompt, pieceId, entries, name } = ctx;
    // a setup action's piece prompt is open (started in Moves): the confirm answers it with this piece, nothing else.
    const choice = setupChoice(prompt, ctx.previous, seat, entries);
    if (choice) {
      const piece = view && pieceId ? view.gamepieces?.[pieceId] : undefined;
      if (!seat || !view || !pieceId || !piece || piece.ownerId !== seat || !inZone(view, seat, choice.from, pieceId)) return undefined;
      if (!ctx.ready) return { pieceId, name, status: "checking" };
      const plan = planPrompt(prompt!);
      if (plan.kind !== "options" || !plan.options.includes(pieceId)) return { pieceId, name, status: "not-playable" };
      const move: Move = {
        actionId: choice.action,
        target: { kind: "confirm" },
        steps: [act(choice.action), pieceId],
        inputs: [choice.setupInput!],
        from: choice.from,
        ...(choice.label ? { label: choice.label } : {}),
        startAt: 1,
      };
      return { pieceId, name, status: "targets", moves: [move] };
    }
    const atActionSelect = !!prompt && prompt.awaiting === seat && prompt.input?.type?.kind === "action-select";
    if (!seat || !view || !pieceId || !atActionSelect || !isTablePiece(view, seat, entries, pieceId)) return undefined;
    const s = key ? this.starts.get(key) : undefined;
    const t = key ? this.targets.get(`${key}|${pieceId}`) : undefined;
    if (!ctx.ready || !s || s.status === "pending" || t?.status === "pending") return { pieceId, name, status: "checking" };
    if (s.status === "failed" || t?.status === "failed") return { pieceId, name, status: "paused" };
    if (!t) return this.spent(key) ? { pieceId, name, status: "paused" } : { pieceId, name, status: "checking" };
    if (!t.moves || t.moves.length === 0) return { pieceId, name, status: "not-playable" };
    const portrait = t.moves.find((m) => m.target.kind === "portrait");
    return {
      pieceId,
      name,
      status: "targets",
      moves: t.moves,
      ...(portrait?.target.kind === "portrait" ? { recipient: portrait.target.playerId } : {}),
    };
  }
}
