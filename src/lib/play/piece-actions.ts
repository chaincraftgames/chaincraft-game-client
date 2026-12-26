// Click a piece, pick an action. The pure planner for the small action list that opens on a clicked piece.
//
// What may appear is decided by the server's current prompt alone, never by words:
//   (a) the seat's own open prompt is a piece choice (kind gamepiece-select) and its option list names this piece's id.
//   (b) a declared mapping connecting the prompt to a visible piece property. No such mapping exists in the layout or
//       presentation format today, so nothing is ever offered under (b). The mapping that would be needed
//       is, for Go Fish, "Rank to ask for".
// Matching a number, a name or a word in a prompt's label against a piece is never enough. A die showing 3 during a
// quantity prompt therefore offers nothing: the prompt is not a piece choice, and its options are not piece ids.
// The action list never sends anything by itself; a click on one answers the prompt shown, through the page's own
// answer path (settled, nothing in flight, revalidated against that prompt).

import type { GameDisplay } from "@/lib/play/generic-table";
import { planPrompt } from "@/lib/play/prompt";
import { confirmLabel } from "@/lib/play/what-now";
import type { IssuedPrompt, ProjectedState } from "@chaincraftgames/protocol";

export interface PieceAction {
  key: string;
  /** The action's own player-facing label when the spec names the action for this input, else the prompt's own label. */
  label: string;
  /** The answer sent: the piece's id, exactly as the prompt listed it. */
  value: string;
}

export function pieceActionsFor(opts: {
  prompt: IssuedPrompt | undefined;
  seat: string | undefined;
  pieceId: string | undefined;
  view: ProjectedState | undefined;
  /** the spec's player-facing text; the button says what the action is called when this names it. */
  display?: GameDisplay | null;
}): PieceAction[] {
  const { prompt, seat, pieceId, view } = opts;
  if (!prompt || !seat || !pieceId || !view || prompt.awaiting !== seat) return [];
  // The piece must be one the seat view holds (a piece it cannot see is never named, never offered).
  if (!view.gamepieces?.[pieceId]) return [];
  // (a) only a piece choice: a number, an enum, a boolean or an action choice is never answered by a piece click.
  if (prompt.input?.type?.kind !== "gamepiece-select") return [];
  const plan = planPrompt(prompt);
  if (plan.kind !== "options" || !plan.options.some((o) => o === pieceId)) return [];
  return [{ key: `answer:${prompt.promptId ?? ""}`, label: confirmLabel(prompt, opts.display), value: pieceId }];
}
