// "Follow the turn" on the test page. Pure: which seat the one table should show, from what each seat's server state says.
//
// A seat "holds a turn" while the server's prompt is awaiting it and the match is not over. The page never leaves a seat that holds a
// prompt, never leaves a seat whose person is part-way through a move (a selection, an armed piece, a chosen player, a send in flight),
// and never guesses between several seats that all hold a prompt. A manual switch ends any wait: what the person chose stays shown until
// the seats holding prompts change again. Nothing here sends anything or reads the engine.

import type { SeatState } from "./transport";

/** The slice of a seat's state this rule reads. */
export type SeatTurnState = Pick<SeatState, "prompt" | "outcome"> | undefined;

/** True while this seat is asked to act now. */
export function holdsTurn(state: SeatTurnState, player: string): boolean {
  return !!state?.prompt && state.prompt.awaiting === player && !state.outcome;
}

/** Seat id -> whether it holds a turn. */
export function turnsOf(states: Readonly<Record<string, SeatTurnState>>): Record<string, boolean> {
  return Object.fromEntries(Object.entries(states).map(([id, st]) => [id, holdsTurn(st, id)]));
}

/** A stable key for the set of seats holding a turn: it changes exactly when the follow rule should look again. */
export function holdersKey(turns: Readonly<Record<string, boolean>>): string {
  return Object.keys(turns)
    .filter((id) => turns[id])
    .sort()
    .join(",");
}

export interface FollowInput {
  shown: string;
  turns: Readonly<Record<string, boolean>>;
  /** The shown seat is part-way through a move on this page. */
  busy: boolean;
}

export interface FollowStep {
  /** The seat to show now, when it is not the shown one. */
  to?: string;
  /** Keep looking: the only thing in the way is the shown seat's unfinished move. */
  wait: boolean;
}

/**
 * One look at the table. Stay when the shown seat holds a prompt; wait while it is busy; otherwise go to the one seat that holds a
 * turn. No seat, or several, change nothing (and nothing is left to wait for).
 */
export function followStep({ shown, turns, busy }: FollowInput): FollowStep {
  if (turns[shown]) return { wait: false };
  const holders = Object.keys(turns).filter((id) => turns[id]);
  if (holders.length !== 1) return { wait: false };
  if (busy) return { wait: true };
  return { to: holders[0], wait: false };
}
