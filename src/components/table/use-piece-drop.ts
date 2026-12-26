"use client";

// Dragging a card on a table with no layout: the hook that owns one seat's lift preview. The rules are in src/lib/play/piece-drop.ts.
// Lifting sends nothing: it asks the engine's read-only /query once. A drop on what the engine's answer lit sends ONE frame through the page's
// own send path; anywhere else it only forgets the lift. Never replayed: a frame that is not sent, or is refused, is not retried.

import { useEffect, useMemo, useReducer, useRef } from "react";

import { dropAnswers, dropScope, readDropPreview, type DropPreview } from "@/lib/play/piece-drop";
import { queryResponses, type QueryOutcome } from "@/lib/play/query";
import type { IssuedPrompt, ProjectedState } from "@chaincraftgames/protocol";
import type { PromptAnswer } from "@/lib/play/transport";

export interface PieceDrop {
  /** May this card be lifted now (the open prompt offers it and this seat may answer)? */
  canLift: (id: string) => boolean;
  /** The lifted card, and what the engine said it can be dropped on (absent while its answer is on the way, or when it lit nothing). */
  lifted?: string;
  preview?: DropPreview;
  /** Lift: ask the engine. */
  lift: (id: string) => void;
  /** The release: on a lit piece (by its id), or on the drop strip. Sends one frame or nothing. */
  drop: (at: { confirm: boolean; piece?: string }) => boolean;
  cancel: () => void;
}

export function usePieceDrop(opts: {
  seat?: string;
  sessionId: string;
  token?: string;
  base: string;
  view?: ProjectedState;
  prompt?: IssuedPrompt;
  /** The seat may be asked and may answer now. */
  ready: boolean;
  /** Sends every answer in ONE prompt-response frame, against the prompt it was decided on. */
  sendAll: (responses: PromptAnswer[], decided: IssuedPrompt) => boolean;
  query?: (o: { sessionId: string; token: string; base: string; promptId: number; sequences: PromptAnswer[][] }) => Promise<QueryOutcome>;
}): PieceDrop | undefined {
  const { seat, view, prompt, ready, token } = opts;
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const latest = useRef(opts);
  latest.current = opts;
  const scope = useMemo(() => dropScope(view, seat, prompt), [view, seat, prompt]);
  // One lift at a time: its card, the prompt it was lifted at, and a ticket so an old answer lights nothing.
  const state = useRef<{ card?: string; promptId?: number; preview?: DropPreview; ticket: number }>({ ticket: 0 });
  const forget = () => {
    state.current = { ticket: state.current.ticket + 1 };
    bump();
  };
  // The prompt moved on, or the seat may no longer answer: whatever was lifted is forgotten.
  useEffect(() => {
    if (state.current.card && (!scope || scope.promptId !== state.current.promptId || !ready)) forget();
  }, [scope, ready]);

  if (!scope || !ready || !token) return undefined;
  const s = state.current;
  return {
    canLift: (id) => scope.offered.has(id),
    lifted: s.card,
    preview: s.preview,
    lift: (id) => {
      if (!scope.offered.has(id)) return;
      const ticket = s.ticket + 1;
      state.current = { card: id, promptId: scope.promptId, ticket };
      bump();
      const o = latest.current;
      (o.query ?? ((x) => queryResponses(x)))({ sessionId: o.sessionId, token: token, base: o.base, promptId: scope.promptId, sequences: [[id]] })
        .catch(() => ({ ok: false, code: "failed" }) as QueryOutcome)
        .then((out) => {
          if (state.current.ticket !== ticket || !latest.current.view) return;
          state.current = { ...state.current, preview: readDropPreview(latest.current.view, out) };
          bump();
        });
    },
    drop: (at) => {
      const cur = state.current;
      const decided = latest.current.prompt;
      const answers = cur.card && decided && decided.promptId === cur.promptId ? dropAnswers(cur.preview, cur.card, at) : undefined;
      forget();
      return !!answers && !!decided && latest.current.sendAll(answers, decided);
    },
    cancel: forget,
  };
}
