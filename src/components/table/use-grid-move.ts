"use client";

// Direct board moves on a grid: the hook that owns one seat's pickup preview. The model and the rules are in
// src/lib/play/grid-move.ts; this only connects it to the page's selection, the seat's own token, and the one frame it may send.
//
// Pickup sends nothing: it asks the engine's read-only /query (one request) what the next choice would list. A drop or tap on a lit
// cell sends ONE all-or-nothing prompt-response carrying [piece, cell] through the page's own send path (the seat's transport, or the
// two-seat table's history), and the page's selection clears. Never replayed: a frame that is not sent, or is refused, is not retried.

import { useEffect, useMemo, useReducer, useRef, useState } from "react";

import type { GridDecls } from "@/lib/play/grid-decl";
import { buildDeclaredGrids } from "@/lib/play/declared-grid";
import type { GameDisplay } from "@/lib/play/generic-table";
import { GridMoveController, declaredMoveScope, declaredNote, gridMoveScope, positionCandidate, positionScope, readPositionNext, toPositionScope, type DropResult, type Preview } from "@/lib/play/grid-move";
import { queryResponses, type QueryOutcome } from "@/lib/play/query";
import type { IssuedPrompt, ProjectedState } from "@chaincraftgames/protocol";
import type { PromptAnswer } from "@/lib/play/transport";
import { actionLabel, confirmLabel } from "@/lib/play/what-now";

export interface GridMove {
  /** The grid inventory the move happens on. */
  inventory: string;
  /** the grid was declared in Arrange (pieces stand on its cells; a hand card or a unit is picked up, the engine says where it may go). */
  declared?: boolean;
  /** whether the table may pick this piece up now (the open prompt's own list, or any readable piece at an action choice). */
  canPick?: (id: string) => boolean;
  /** The cells (piece ids) the engine's preview lit; absent until it arrives, and when it gave no destinations. For a (column, row) answer, cell keys. */
  lit?: ReadonlySet<string>;
  /** this pickup's lit cells are (column, row) answers, named by cell key (not by the piece on the cell). */
  litByKey?: boolean;
  /** A pickup is waiting for the engine's preview. */
  loading: boolean;
  /** The engine's preview for the picked piece (its label for the choice), once it arrived. */
  preview?: Preview;
  /** Picks a piece up (drag start): selects it without toggling. */
  pick: (id: string) => void;
  /** A drop or a tap on a cell: one frame on a lit cell, nothing anywhere else. The selection clears in every case. */
  finish: (cellPieceId: string | undefined) => DropResult;
  /** Forgets the pickup and the selection; sends nothing. */
  cancel: () => void;
}

export function useGridMove(opts: {
  seat?: string;
  sessionId: string;
  token?: string;
  /** The game server's base URL (the launch URL's `server`). */
  base: string;
  view?: ProjectedState;
  prompt?: IssuedPrompt;
  /** The seat may be asked and may answer now. */
  ready: boolean;
  /** This seat is the one shown. */
  active: boolean;
  /** The table's selected piece (this seat's). */
  selected?: string;
  /** Sets the table's selection (not a toggle). */
  select: (id: string | undefined) => void;
  /** Sends every answer in ONE prompt-response frame, against the prompt it was decided on. */
  sendAll: (responses: PromptAnswer[], decided: IssuedPrompt, preview: Preview) => boolean;
  query?: (o: { sessionId: string; token: string; base: string; promptId: number; sequences: PromptAnswer[][] }) => Promise<QueryOutcome>;
  /** the grids the creator declared in Arrange (none: nothing extra is ever asked), and the spec's own text for naming. */
  grids?: GridDecls;
  display?: GameDisplay | null;
}): GridMove | undefined {
  const { seat, view, prompt, ready, active, selected, token, grids, display } = opts;
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const latest = useRef(opts);
  latest.current = opts;
  const ctl = useRef<GridMoveController | undefined>(undefined);
  if (!ctl.current) {
    ctl.current = new GridMoveController({
      query: (promptId, responses) => {
        const o = latest.current;
        if (!o.token) return Promise.resolve({ ok: false, code: "no-token" } as QueryOutcome);
        return (o.query ?? ((x) => queryResponses(x)))({ sessionId: o.sessionId, token: o.token, base: o.base, promptId, sequences: [responses] });
      },
      queryMany: (promptId, sequences) => {
        const o = latest.current;
        if (!o.token) return Promise.resolve({ ok: false, code: "no-token" } as QueryOutcome);
        return (o.query ?? ((x) => queryResponses(x)))({ sessionId: o.sessionId, token: o.token, base: o.base, promptId, sequences });
      },
      send: (responses, decided, preview) => latest.current.sendAll(responses, decided, preview),
      changed: bump,
    });
  }
  const c = ctl.current;
  // only a table with a declared grid ever builds the declared scope, so a game with none sends no extra query.
  const models = useMemo(() => (view && grids && Object.keys(grids).length > 0 ? buildDeclaredGrids(view, grids, display).models : undefined), [view, grids, display]);
  // a piece choice held off the board may be the first half of a placement. Whether it is, is the engine's to say: ONE read-only
  // query per prompt (its first option), and only when its answer is a position on the board does picking a piece light cells.
  const canAsk = ready && !!token;
  const candidate = useMemo(() => (active ? positionCandidate(view, seat, prompt) : undefined), [active, view, seat, prompt]);
  const [probe, setProbe] = useState<{ promptId: number; ok: boolean }>();
  const probeKey = candidate && token ? `${candidate.promptId}|${candidate.inventory}|${candidate.options[0]}` : undefined;
  useEffect(() => {
    if (!candidate || !probeKey || !canAsk) return;
    let live = true;
    ctl.current!.ask(candidate.promptId, [candidate.options[0]])
      .catch(() => ({ ok: false, code: "failed" }) as QueryOutcome)
      .then((out) => live && setProbe({ promptId: candidate.promptId, ok: !!readPositionNext(candidate, out) }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [probeKey, canAsk]);
  const scope = useMemo(
    () =>
      active
        ? (gridMoveScope(view, seat, prompt) ??
          declaredMoveScope(view, seat, prompt, models, grids) ??
          positionScope(view, seat, prompt) ??
          (candidate && probe?.ok && probe.promptId === candidate.promptId ? toPositionScope(candidate) : undefined))
        : undefined,
    [active, view, seat, prompt, models, grids, candidate, probe]
  );
  c.scope = scope;
  c.prompt = prompt;
  c.ready = ready && !!token;

  // The page's selection drives the pickup: an offered piece starts the one preview, anything else forgets it.
  useEffect(() => {
    c.sync(selected);
  }, [c, selected, scope, prompt?.promptId, c.ready]);
  // Leaving this seat (another seat shown) forgets any pickup.
  useEffect(() => () => c.cancel(), [c]);

  if (!scope) return undefined;
  const s = c.status;
  return {
    inventory: scope.inventory,
    declared: !!scope.declared,
    canPick: scope.declared?.pickable ?? (scope.toPosition ? (id) => scope.offered.has(id) : undefined),
    lit: c.lit(),
    litByKey: !!scope.positions || (c.status.phase === "targets" && (!!c.status.preview.position || [...c.status.preview.choices?.values() ?? []].some((x) => !!x.answer))),
    loading: s.phase === "loading",
    preview: s.phase === "targets" ? s.preview : undefined,
    pick: (id) => latest.current.select(id),
    finish: (cellPieceId) => {
      const r = c.finish(cellPieceId);
      latest.current.select(undefined);
      return r;
    },
    cancel: () => {
      c.cancel();
      latest.current.select(undefined);
    },
  };
}

/**
 * The one line the pinned strip shows while a piece is picked up and the engine has said where it may land: the action's own label and the
 * engine's own words for the next choice ("Move: Square to move to"). Nothing of ours; absent until the preview arrived.
 */
export function gridMoveNote(gm: GridMove | undefined, prompt: IssuedPrompt | undefined, display: GameDisplay | null | undefined): string | undefined {
  if (!gm?.lit || !gm.preview || !prompt) return undefined;
  // on a declared grid the engine's own action label and input label for each choice that lit a cell.
  if (gm.declared) return declaredNote(gm.preview, (id) => actionLabel(display, id));
  const action = confirmLabel(prompt, display);
  return gm.preview.label ? `${action}: ${gm.preview.label}` : action;
}
