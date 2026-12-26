// Dragging a card on a table with no layout. Pure; the hook (components/table/use-piece-drop.ts) and the cards only draw it.
//
// A drag is the tap flow at a different speed: lifting a card is tapping it, and the drop is the tap that follows. Lifting asks the engine,
// read-only (POST /sessions/:id/query, one request, nothing applied), what this seat's open piece choice would ask NEXT for that piece:
//   - another choice of pieces: those pieces are lit, and a drop on one sends [the card, that piece] as ONE frame;
//   - nothing more (the choice would complete): the pinned drop strip lights, and a drop on it sends [the card], exactly what the Confirm
//     button sends for a tapped card;
//   - anything else, or an answer that does not read: nothing is lit, and a drop anywhere sends nothing.
// The lists are the engine's own. Nothing here judges legality or knows a game; the engine re-checks the frame when it arrives.
// The tap, the Confirm button and the Moves panel stay exactly as they were.

import type { QueryOutcome } from "@/lib/play/query";
import type { IssuedPrompt, ProjectedState } from "@chaincraftgames/protocol";
import type { PromptAnswer } from "@/lib/play/transport";

/** What a lifted card can be dropped on, from the engine's answer. */
export type DropPreview =
  /** The next input is a choice of these pieces (ids the seat view holds). */
  | { kind: "pieces"; targets: ReadonlySet<string>; label?: string }
  /** The card alone completes the choice: drop on the strip. */
  | { kind: "confirm" };

export interface DropScope {
  promptId: number;
  offered: ReadonlySet<string>;
}

/**
 * A card may be lifted when this seat's own open prompt is a piece choice (with a prompt id) whose options are all piece ids the view holds.
 * Any other prompt (an action choice, a number, a player) keeps its own controls: a card is not an answer to it.
 */
export function dropScope(view: ProjectedState | undefined, seat: string | undefined, prompt: IssuedPrompt | undefined): DropScope | undefined {
  if (!view || !seat || !prompt || prompt.awaiting !== seat || prompt.promptId === undefined) return undefined;
  if (prompt.input?.type?.kind !== "gamepiece-select") return undefined;
  const options = prompt.options;
  if (!Array.isArray(options) || options.length === 0 || !options.every((o): o is string => typeof o === "string" && !!view.gamepieces?.[o])) return undefined;
  return { promptId: prompt.promptId, offered: new Set(options) };
}

/** The engine's answer to "what would the next input be after this card", as something a drop can land on, or undefined. */
export function readDropPreview(view: ProjectedState, out: QueryOutcome): DropPreview | undefined {
  if (!out.ok || out.results.length !== 1) return undefined;
  const r = out.results[0];
  if (r.kind === "complete") return { kind: "confirm" };
  if (r.kind !== "next" || r.input.type.kind !== "gamepiece-select") return undefined;
  const o = r.options;
  if (!Array.isArray(o) || o.length === 0 || !o.every((x): x is string => typeof x === "string" && !!view.gamepieces?.[x])) return undefined;
  return { kind: "pieces", targets: new Set(o), ...(r.input.label ? { label: r.input.label } : {}) };
}

/** The frame a drop sends, or undefined when the preview does not allow it: the card alone, or the card and the piece it was dropped on. */
export function dropAnswers(preview: DropPreview | undefined, card: string, dropped: { confirm: boolean; piece?: string }): PromptAnswer[] | undefined {
  if (!preview) return undefined;
  if (preview.kind === "confirm") return dropped.confirm ? [card] : undefined;
  return dropped.piece && dropped.piece !== card && preview.targets.has(dropped.piece) ? [card, dropped.piece] : undefined;
}
