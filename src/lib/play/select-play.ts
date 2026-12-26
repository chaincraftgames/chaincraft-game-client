// Select-then-answer: while a piece prompt
// is open (one the player started from Moves), Properties offers a button
// with the prompt's own label for a piece that prompt lists. The client
// recreates no legality rule: a piece the server does not list gets nothing.
//
// removed the "act" variant (a Properties Play that sent an action
// and could leave the player at "Choose a creature" with a card the server
// would not take). Playing from the table is card-first now: select the piece,
// then a highlighted target, every target read from the server's own lists
// (src/lib/play/table-intent.ts).

import { planPrompt, promptLabel } from "@/lib/play/prompt";
import type { IssuedPrompt } from "@chaincraftgames/protocol";

export type SelectPlay =
  /** The open prompt lists this piece: answer it with the piece's id. */
  | { kind: "answer"; label: string; value: string }
  | { kind: "none" };

const NONE: SelectPlay = { kind: "none" };

export function planSelectPlay(opts: {
  prompt?: IssuedPrompt;
  seat: string;
  pieceId?: string;
  /** Answers are sent only on an open connection. */
  open: boolean;
}): SelectPlay {
  const { prompt, seat, pieceId } = opts;
  if (!opts.open || !pieceId || !prompt || prompt.awaiting !== seat || !prompt.input?.type) return NONE;
  if (prompt.input.type.kind === "action-select") return NONE;
  const plan = planPrompt(prompt);
  if (plan.kind === "options" && plan.options.includes(pieceId)) {
    return { kind: "answer", label: promptLabel(prompt), value: pieceId };
  }
  return NONE;
}
