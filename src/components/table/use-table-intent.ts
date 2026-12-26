"use client";

// Card-first play for one seat (planner and query cache in
// src/lib/play/table-intent.ts).
//
// Selecting a piece sends nothing: it is local inspection. While this seat is
// shown and holds a settled action-select, the hook asks the server, read-only
// and with this seat's own token, which pieces start which named action (one
// "starts" request per view), and for a selected piece what each next input
// would list (one "targets" request per selection). Results are keyed by the
// seat view and prompt together (viewKey), so any state change or a new
// selection discards them and asks again. One request in flight; at most
// MAX_REQUESTS requests and MAX_EVALS sequences per view; no retry.
//
// A click on a highlighted target commits: the answers go one per prompt the
// server actually issues (pendingStep, nextStep), each revalidated against
// that prompt's own options. A refusal, a forfeit, a lost connection, a
// stopped match or an unexpected prompt stops the move, sends nothing more
// and says so plainly. Queries do not make every send succeed: legality can
// change after a query, and the server's word is final.
//
// the layout's setup actions (a mulligan swap) confirm on the
// selected piece from either entry point: the action choice (the confirm
// sends the action, then the piece) or the action's piece prompt already
// opened in Moves (the confirm answers only that prompt). When the setup
// window closes for this seat (swaps used up, the step over, the other
// seat's turn), the selection clears; nothing is sent. No drag while it is open.
//
// the layout's prompt controls (actions answered from a table panel,
// src/lib/play/table-controls.ts) ask the same query endpoint for their input
// lists, keyed by the same view key, within the same one-in-flight rule, and
// commit through the same pending move.

import { useEffect, useMemo, useReducer, useRef, useState } from "react";

import type { PlayLayout } from "@/lib/play/layout";
import { pieceTitle } from "@/lib/play/place";
import { queryResponses, type QueryOutcome } from "@/lib/play/query";
import type { QueryResult } from "@chaincraftgames/protocol";
import { dragStatusFor, pickable, type DragStatus } from "@/lib/play/table-drag";
import {
  nextStep,
  rejectionLine,
  previousOf,
  setupClosed,
  setupOpen,
  stopLine,
  tableEntries,
  TableQueries,
  targetKey,
  trackPrompt,
  viewKey,
  type Armed,
  type Move,
  type SeenPrompts,
  type Target,
} from "@/lib/play/table-intent";
import { controlMove, controlStage, inputOptions, neededSequences, seqKey, type ControlStage, type InputOptions } from "@/lib/play/table-controls";
import type { GameMessage, GameOutcome, IssuedPrompt, ProjectedState, TurnInfo } from "@chaincraftgames/protocol";
import type { PromptAnswer, SeatState } from "@/lib/play/transport";
import { normalizeSeat, viewHash } from "@/lib/play/view-hash";

export type { Armed } from "@/lib/play/table-intent";

/** the table context a Board needs for its controls, messages and turn regions; one seat's own state only. */
export interface TableContext {
  seat: string;
  /** This seat holds a prompt now. */
  holdsPrompt: boolean;
  /** That prompt's id (a new prompt resets the controls' local choices). */
  promptId?: number;
  turn?: TurnInfo;
  outcome?: GameOutcome;
  /** The game messages this seat received, oldest first. */
  messages: readonly GameMessage[];
  stage: ControlStage;
  /** The server's options for input k of a ready control, given the values chosen before it. */
  optionsFor: (action: string, k: number, chosen: readonly PromptAnswer[]) => InputOptions;
  /** Sends a ready control with these values; false sends nothing (and says why in `line`). */
  commitControl: (action: string, values: readonly PromptAnswer[]) => boolean;
  /** A move is being sent, or the seat cannot answer yet. */
  busy: boolean;
  /** The last stopped or refused move's line. */
  line?: string;
}

export type QueryFn = (opts: { sessionId: string; token: string; base: string; promptId: number; sequences: PromptAnswer[][] }) => Promise<QueryOutcome>;

export interface Pending {
  move: Move;
  /** Answers already sent. */
  sent: number;
  /** promptId of the last answer sent; the next step waits for a different prompt. */
  lastPromptId?: number;
  /** The seat's error count and notice at the commit: a new one is the server's refusal or forfeit. */
  errors: number;
  notice?: string;
}

/**
 * One render's decision for a move in progress: stop with a line,
 * wait, done, or send the next answer against the prompt it was checked
 * against. Stops on a stopped match, a new error (a refusal), a new forfeit
 * notice, or a lost connection; otherwise waits for a settled prompt other
 * than the one last answered, and revalidates there (nextStep). After the
 * last answer it waits for the seat to settle, so a refusal of that answer
 * is reported too.
 */
export function pendingStep(
  p: Pending,
  state: Pick<SeatState, "stopped" | "errors" | "notice" | "connection" | "prompt" | "settled">,
  ready: boolean
): { stop: string } | "wait" | "done" | { send: PromptAnswer; decided: IssuedPrompt } {
  if (state.stopped) return { stop: "The match stopped, so nothing more was sent." };
  if (state.errors.length > p.errors) return { stop: rejectionLine(state.errors[state.errors.length - 1], p.sent) };
  if (state.notice && state.notice !== p.notice)
    return { stop: `The server forfeited the move (${state.notice.replace(/^Your action /, "")}). The table shows the result.` };
  if (state.connection === "lost" || state.connection === "closed") return { stop: stopLine("the connection was lost; nothing more was sent", p.sent) };
  // Every answer is out: done once the seat has settled past the last one (a refusal shows above first).
  if (p.sent >= p.move.steps.length)
    return state.connection === "open" && state.settled && state.prompt?.promptId !== p.lastPromptId ? "done" : "wait";
  if (!ready || !state.prompt || state.prompt.promptId === p.lastPromptId) return "wait";
  const next = nextStep(p.move, p.sent, state.prompt);
  if (next === "wait" || next === "done") return next;
  if ("stop" in next) return { stop: stopLine(next.stop, p.sent) };
  return { send: next.send, decided: state.prompt };
}

const hashOf = (v: ProjectedState, p: IssuedPrompt) => viewHash(normalizeSeat(v, p));

export function useTableIntent(opts: {
  seat?: string;
  sessionId: string;
  /** This seat's bearer token; used only in the query's Authorization header. */
  token?: string;
  /** The game server's base URL (the launch URL's `server`). */
  base: string;
  state?: SeatState;
  layout: PlayLayout | null;
  /** The selected piece, when this seat is the one shown. */
  pieceId?: string;
  /** This seat is the one shown: only then does it query or arm. A move in progress continues either way. */
  active: boolean;
  /** May an answer be sent for this seat now (open, settled, nothing in flight, not replaying). */
  ready: boolean;
  respond: (value: PromptAnswer, decided: IssuedPrompt) => boolean;
  /** Clears the table selection (local only). */
  deselect: () => void;
  query?: QueryFn;
}) {
  const { seat, state, layout, pieceId, active, ready } = opts;
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const entries = useMemo(() => tableEntries(layout), [layout]);
  const prompt = state?.prompt;
  const view = state?.view;
  const key = useMemo(() => viewKey(view, prompt, hashOf), [view, prompt]);
  const queries = useRef(new TableQueries());
  // prompt-control query results for the current view key only.
  const controls = layout?.promptControls ?? NO_CONTROLS;
  const controlResults = useRef<{ key?: string; results: Map<string, QueryResult | "failed">; inFlight: boolean; requests: number }>({
    results: new Map(),
    inFlight: false,
    requests: 0,
  });
  if (controlResults.current.key !== key) controlResults.current = { key, results: new Map(), inFlight: false, requests: 0 };
  const stage = controlStage(prompt, seat, controls);
  const pending = useRef<Pending | undefined>(undefined);
  const [line, setLine] = useState<string>();
  const keyRef = useRef(key);
  keyRef.current = key;
  // this seat's last two distinct prompts, from its own frames (setupChoice reads the one before).
  const prompts = useRef<SeenPrompts>({});
  prompts.current = trackPrompt(prompts.current, prompt);
  const previous = previousOf(prompts.current, prompt);
  const inSetup = setupOpen(prompt, previous, seat, entries);
  const wasSetup = useRef(false);

  // Results for any other view are discarded.
  useEffect(() => queries.current.keep(key), [key]);

  // Queries: only for the shown seat, at its own settled prompt, while nothing is being sent.
  useEffect(() => {
    const q = queries.current;
    if (!active || !ready || pending.current || !opts.token || prompt?.promptId === undefined) return;
    const before = q.starts.size + q.targets.size;
    const req = q.next({ key, seat, view, prompt, pieceId, entries });
    if (!req) {
      // An entry settled without a request (no gesture on this prompt, nothing listed) still needs a render.
      if (q.starts.size + q.targets.size !== before) bump();
      return;
    }
    q.inFlight = true;
    const ask: QueryFn = opts.query ?? ((o) => queryResponses(o));
    ask({ sessionId: opts.sessionId, token: opts.token, base: opts.base, promptId: prompt.promptId, sequences: req.sequences.map((s) => s.responses) })
      .then((out) => q.finish(req, keyRef.current, out.ok ? out.results : undefined))
      .catch(() => q.finish(req, keyRef.current, undefined))
      .finally(bump);
  });

  // prompt-control lists, for the shown seat at its own settled prompt, one request at a time.
  useEffect(() => {
    const c = controlResults.current;
    if (!active || !ready || pending.current || !opts.token || prompt?.promptId === undefined) return;
    if (c.inFlight || queries.current.inFlight || c.requests >= MAX_CONTROL_REQUESTS) return;
    const seqs = neededSequences(stage, prompt, c.results);
    if (seqs.length === 0) return;
    c.inFlight = true;
    c.requests += 1;
    const ask: QueryFn = opts.query ?? ((o) => queryResponses(o));
    const forKey = key;
    ask({ sessionId: opts.sessionId, token: opts.token, base: opts.base, promptId: prompt.promptId, sequences: seqs })
      .then((out) => {
        if (controlResults.current !== c || keyRef.current !== forKey) return;
        seqs.forEach((seq, i) => c.results.set(seqKey(seq), out.ok && out.results[i] ? out.results[i] : "failed"));
      })
      .catch(() => {
        if (controlResults.current === c) for (const seq of seqs) c.results.set(seqKey(seq), "failed");
      })
      .finally(() => {
        c.inFlight = false;
        bump();
      });
  });

  // the setup window closed for this seat (judged on a settled, open seat only): forget the selection, send nothing.
  useEffect(() => {
    const step = setupClosed(wasSetup.current, inSetup, !!state && state.connection === "open" && state.settled);
    if (step.deselect && active) opts.deselect();
    wasSetup.current = step.was;
  });

  // A new selection clears the last line.
  useEffect(() => {
    if (pieceId) setLine(undefined);
  }, [pieceId]);

  // The move in progress: one answer per actual prompt, each revalidated.
  useEffect(() => {
    const p = pending.current;
    if (!p || !state) return;
    const stop = (text: string) => {
      pending.current = undefined;
      setLine(text);
      opts.deselect();
      bump();
    };
    const step = pendingStep(p, state, ready);
    if (step === "wait") return;
    if (step === "done") {
      pending.current = undefined;
      bump();
      return;
    }
    if ("stop" in step) return stop(step.stop);
    if (!opts.respond(step.send, step.decided)) return stop(stopLine("it could not be sent", p.sent));
    p.sent += 1;
    p.lastPromptId = step.decided.promptId;
  });

  const armed: Armed | undefined =
    active && view && pieceId && !pending.current
      ? queries.current.armed({ key, seat, view, prompt, previous, pieceId, entries, ready, name: pieceTitle(view, pieceId, layout) })
      : undefined;

  /** A click on a table target. True when it committed a move; false sends nothing. */
  function commit(target: Target): boolean {
    if (!armed || armed.status !== "targets" || pending.current || !ready || !state?.prompt) return false;
    const move = armed.moves.find((m) => targetKey(m.target) === targetKey(target));
    if (!move) return false;
    pending.current = { move, sent: move.startAt ?? 0, errors: state.errors.length, notice: state.notice };
    setLine(undefined);
    opts.deselect();
    bump();
    return true;
  }

  // this seat holds its own action choice now, open and not stopped (a drag needs it throughout).
  const turn =
    active &&
    !!seat &&
    prompt?.awaiting === seat &&
    prompt.input?.type?.kind === "action-select" &&
    state?.connection === "open" &&
    !state.stopped;

  /**
   * whether a drag may start on this piece now: any of this seat's
   * visible pieces on its turn. No query has to finish first; what the piece
   * can do is the server's answer after pickup (dragStatus).
   */
  function canDrag(id: string): boolean {
    // no drag while a setup action is offered; its confirm is click only.
    return pickable(view, seat, turn && !inSetup, id);
  }

  /** what the server has said about the dragged piece so far (the selected one), never a guess. */
  function dragStatus(id: string): DragStatus {
    return dragStatusFor({ sending: !!pending.current, seat, view, entries, armed }, id);
  }

  const readyControl = (action: string) => (stage.kind === "ready" ? stage.controls.find((rc) => rc.control.action === action) : undefined);
  /** commit a prompt control with these values, through the same pending move as a table target. */
  function commitControl(action: string, values: readonly PromptAnswer[]): boolean {
    const rc = readyControl(action);
    if (!rc || pending.current || !ready || !state?.prompt) return false;
    const move = controlMove(rc, values, state.prompt, controlResults.current.results);
    if ("refuse" in move) {
      setLine(`The move was not sent: ${move.refuse}.`);
      return false;
    }
    pending.current = { move, sent: move.startAt ?? 0, errors: state.errors.length, notice: state.notice };
    setLine(undefined);
    bump();
    return true;
  }
  // Only a layout with a controls, messages or message-showing value region reads it; for any other the Board's props stay as they were.
  const wantsContext = !!layout?.regions.some((r) => r.controls || r.messages !== undefined || [r.value?.empty ?? []].flat().some((e) => e.message));
  const context: TableContext | undefined =
    seat && state && wantsContext
      ? {
          seat,
          holdsPrompt: !!prompt && prompt.awaiting === seat,
          promptId: prompt?.awaiting === seat ? prompt.promptId : undefined,
          turn: state.turn,
          outcome: state.outcome,
          messages: state.messages,
          stage: active ? stage : { kind: "none" },
          optionsFor: (action, k, chosen) => {
            const rc = readyControl(action);
            return rc && prompt ? inputOptions(rc, k, chosen, prompt, controlResults.current.results) : "unavailable";
          },
          commitControl,
          busy: !!pending.current || !ready,
          line,
        }
      : undefined;

  const moves = armed?.status === "targets" ? armed.moves : [];
  return {
    armed,
    /** Highlighted targets, by targetKey. */
    targetKeys: new Set(moves.map((m) => targetKey(m.target))),
    commit,
    /** The last stopped or refused move's line, until the next selection or commit. */
    line,
    sending: !!pending.current,
    turn,
    canDrag,
    dragStatus,
    /** what the Board's controls, messages and turn regions read; this seat's own state only. */
    context,
  };
}

const NO_CONTROLS: readonly NonNullable<PlayLayout["promptControls"]>[number][] = [];
/** prompt-control query requests per view (the same order as MAX_REQUESTS for pieces). */
const MAX_CONTROL_REQUESTS = 8;
