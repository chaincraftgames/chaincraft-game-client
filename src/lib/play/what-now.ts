// "What now": one line above the choices, from the current prompt, in the spec's own words where it has
// some (its action labels and input labels, via the game's display file). Pure. The
// choices themselves are still exactly the server's list; this line only says what is being asked.

import type { DeclaredGrids } from "@/lib/play/declared-grid";
import { humanize, type GameDisplay } from "@/lib/play/generic-table";
import { slotsOf } from "@/lib/play/place";
import { planPrompt, promptLabel } from "@/lib/play/prompt";
import type { IssuedPrompt, ProjectedState } from "@chaincraftgames/protocol";

/** An action's button text: the spec's label when it has one, else the id (the engine sends ids only). */
export function actionLabel(display: GameDisplay | null | undefined, id: string): string {
  return display?.actions?.[id]?.label ?? id;
}

/** The spec's description of an action, for a tooltip; undefined when it has none. */
export function actionDescription(display: GameDisplay | null | undefined, id: string): string | undefined {
  return display?.actions?.[id]?.description;
}

/** The spec's label for an input, found by the input's id in the actions that declare it (the first, when several do). */
export function inputLabel(display: GameDisplay | null | undefined, inputId: string): string | undefined {
  for (const a of Object.values(display?.actions ?? {})) if (a.inputs?.[inputId]?.label) return a.inputs[inputId].label;
  return undefined;
}

/** The one action that declares this input id (the prompt frame names no action); undefined when none or several do. */
export function actionOfInput(display: GameDisplay | null | undefined, inputId: string): string | undefined {
  const who = Object.entries(display?.actions ?? {}).filter(([, a]) => a.inputs && inputId in a.inputs);
  return who.length === 1 ? who[0][0] : undefined;
}

/**
 * The words on the button that sends an answer to this prompt: the player-facing label of the action the
 * prompt belongs to, when the spec's display text declares this input for exactly one action ("Ask for a rank");
 * otherwise the prompt's own label, as before. An input several actions declare says nothing about which one is running,
 * so it is never matched by guess.
 */
export function confirmLabel(prompt: IssuedPrompt, display: GameDisplay | null | undefined): string {
  const owner = actionOfInput(display, prompt.input.id);
  const own = owner ? display?.actions?.[owner]?.label : undefined;
  return own && own.trim() ? own : promptLabel(prompt);
}

const list = (items: string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`);

/** What the prompt asks, in the spec's own words: "<action> — <input label>" where the input belongs to one action, else the input's or the prompt's own label. */
export function promptText(prompt: IssuedPrompt, display: GameDisplay | null | undefined): string {
  const owner = actionOfInput(display, prompt.input.id);
  return (owner ? `${actionLabel(display, owner)} — ` : "") + (inputLabel(display, prompt.input.id) ?? promptLabel(prompt));
}

/** what the line may say about where the offered pieces are on the screen and on the table. */
export interface NowContext {
  /** The grids the creator declared (drawn pieces are named by the grid's label). */
  declared?: DeclaredGrids;
  /** No offered piece is in the viewport: they are all below it, or all above it. */
  side?: "below" | "above";
}

/** The label of the place that holds this piece in the seat view: the grid's, when it is drawn on a declared grid; else its inventory's. */
function placeLabel(view: ProjectedState, display: GameDisplay | null | undefined, id: string, declared?: DeclaredGrids): string | undefined {
  const name = (inv: string) => display?.inventories?.[inv]?.label ?? humanize(inv);
  const grid = declared?.onGrid.get(id);
  if (grid) return name(grid);
  const holds = (d: Parameters<typeof slotsOf>[0]) => !!d && !("redacted" in d) && (slotsOf(d) ?? []).some((s) => s.id === id);
  for (const [inv, d] of Object.entries(view.gameInventories ?? {})) if (holds(d)) return name(inv);
  for (const pl of Object.values(view.players ?? {})) for (const [inv, d] of Object.entries(pl.inventories ?? {})) if (holds(d)) return name(inv);
  return undefined;
}

/** "Hand", "Hand and Board", or "several places": where the offered pieces are, in the table's own words. */
export function choicePlaces(view: ProjectedState, display: GameDisplay | null | undefined, ids: readonly string[], declared?: DeclaredGrids): string | undefined {
  const labels = [...new Set(ids.map((id) => placeLabel(view, display, id, declared)))];
  if (labels.length === 0 || labels.includes(undefined)) return undefined;
  return labels.length === 1 ? labels[0] : labels.length === 2 ? `${labels[0]} and ${labels[1]}` : "several places";
}

export function whatNow(prompt: IssuedPrompt, display: GameDisplay | null | undefined, view?: ProjectedState, ctx?: NowContext): string {
  const plan = planPrompt(prompt);
  if (plan.kind === "actions") {
    const labels = plan.actions.map((a) => actionLabel(display, a));
    const choices = plan.canPass ? [...labels, "end your turn"] : labels;
    return choices.length === 0 ? "Your move." : `Your move: ${list(choices)}.`;
  }
  const text = promptText(prompt, display);
  if (plan.kind === "options" && view && plan.options.every((o) => typeof o === "string" && view.gamepieces?.[o])) {
    // "<Action>: <Input label>. <N> choice(s) highlighted in <Place>." Pieces are never called cards; "(below)" or "(above)" when none is on screen.
    // The action is named only where the spec says which one takes this input. An input several actions declare names no action, and its words are the
    // engine's own for this prompt (the first action's label for it could be another action's wording).
    const owner = actionOfInput(display, prompt.input.id);
    const input = owner ? (inputLabel(display, prompt.input.id) ?? promptLabel(prompt)) : promptLabel(prompt);
    const where = choicePlaces(view, display, plan.options as string[], ctx?.declared);
    const n = plan.options.length;
    const stop = /[.?!]$/.test(input.trim()) ? "" : ".";
    return `${owner ? `${actionLabel(display, owner)}: ` : ""}${input.trim()}${stop} ${n} ${n === 1 ? "choice" : "choices"} highlighted${where ? ` in ${where}${ctx?.side ? ` (${ctx.side})` : ""}` : ctx?.side ? ` (${ctx.side})` : ""}.`;
  }
  return `Your move: ${text}`;
}
