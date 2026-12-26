"use client";

// Select-then-answer for one seat (plan in
// src/lib/play/select-play.ts): the Properties button that answers an open
// piece prompt with the selected piece, when that prompt lists it.
//
// every send names the prompt it was decided against, so
// the seat attaches that seat's own promptId or refuses.

import type { RefObject } from "react";

import { planSelectPlay } from "@/lib/play/select-play";
import type { IssuedPrompt } from "@chaincraftgames/protocol";
import type { PromptAnswer, Seat, SeatState } from "@/lib/play/transport";

export function useSelectPlay(opts: {
  seat?: string;
  state?: SeatState;
  seatRef: RefObject<Seat | undefined>;
  pieceId?: string;
  /**
   * The two-seat table sends through its history, and only while
   * `ready` (settled, nothing in flight, not replaying). Default: the seat.
   */
  respond?: (value: PromptAnswer, decided?: IssuedPrompt) => boolean;
  ready?: boolean;
}) {
  const { seat, state, seatRef } = opts;
  const respond = (value: PromptAnswer, decided?: IssuedPrompt) =>
    opts.respond ? opts.respond(value, decided) : (seatRef.current?.respond(value, decided) ?? false);
  const ready = opts.ready ?? state?.connection === "open";
  const plan = seat ? planSelectPlay({ prompt: state?.prompt, seat, pieceId: opts.pieceId, open: ready }) : ({ kind: "none" } as const);

  function play() {
    if (plan.kind === "answer") respond(plan.value, state?.prompt);
  }

  return { action: plan.kind === "none" ? undefined : { label: plan.label, onClick: play } };
}
