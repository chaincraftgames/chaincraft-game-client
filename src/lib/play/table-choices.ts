// Short choices on the table. Pure planner.
//
// The server's current prompt for this seat is the only source. When it is a short, labelled list (the legal actions to choose
// from, or an enum or number prompt that lists about six options or fewer) the table shows them as buttons in its action row;
// anything longer, unlabelled or ambiguous stays in Moves, with one short line on the table saying so. A button sends exactly the
// answer Moves sends for the same prompt (the page's own answer path; nothing is built here that could send). Nothing is matched by
// number, name, rank or word: an option is a button only because the prompt listed it.
//
// Not handled here, because the table already does it from the same prompt: a piece or square choice (click it, then confirm) and, on the readable table, a player choice (click the player). A layout's own controls win: an action a
// layout already gives a control for (promptControls, tableActions, playActions, setupActions) gets no second button.

import type { PlayLayout } from "@/lib/play/layout";
import { controlStage } from "@/lib/play/table-controls";
import { passLabel, planPrompt } from "@/lib/play/prompt";
import type { IssuedPrompt } from "@chaincraftgames/protocol";
import type { PromptAnswer } from "@/lib/play/transport";

/** "About 6 options or fewer". */
export const MAX_TABLE_CHOICES = 6;

export interface TableChoice {
  /** Stable key for the button. */
  key: string;
  label: string;
  /** The spec's description of an action, shown as a tooltip when it has one. */
  title?: string;
  /** Exactly the value Moves sends for this option. */
  answer: PromptAnswer;
}

export type TableChoices =
  /** Nothing for this row: no prompt, another seat's prompt, a piece or player the table lets the player click, or a layout that covers it. */
  | { kind: "none" }
  /** Short labelled options as buttons; `heading` is the prompt's own words (absent for an action choice, whose buttons name themselves). */
  | { kind: "buttons"; heading?: string; choices: TableChoice[] }
  /** The prompt can only be answered from Moves; one short line says which. */
  | { kind: "moves"; text: string };

/** The action ids a layout already gives a control for. */
export function layoutCoveredActions(layout: PlayLayout | null | undefined): Set<string> {
  const out = new Set<string>();
  if (!layout) return out;
  for (const c of layout.promptControls ?? []) out.add(c.action);
  for (const list of Object.values(layout.tableActions ?? {})) for (const a of list) out.add(a.action);
  for (const a of Object.values(layout.playActions ?? {})) out.add(a.action);
  for (const a of layout.setupActions ?? []) out.add(a.action);
  return out;
}

export function planTableChoices(opts: {
  prompt: IssuedPrompt | undefined;
  seat: string | undefined;
  /** The Board layout in use, or null for the readable table (a game with no layout, or a layout that only styles it). */
  layout: PlayLayout | null;
  /** Players this seat's player-select prompt offers (ids the seat view holds), for a table with no player buttons of its own. */
  playersOnTable?: readonly string[];
  /** The label of every listed option, in order (the Moves panel's own wording). */
  optionLabels: (options: (string | number | boolean)[]) => string[];
  actionLabel: (id: string) => string;
  actionDescription?: (id: string) => string | undefined;
  /** What the prompt asks, in its own words (for the heading and the Moves line). */
  promptText: string;
  /** True when this seat's view holds at least one of the listed piece ids (so the table has something to click). */
  holdsOfferedPieces?: boolean;
}): TableChoices {
  const { prompt, seat, layout } = opts;
  if (!prompt || !seat || prompt.awaiting !== seat) return { kind: "none" };
  const plan = planPrompt(prompt);
  const kind = prompt.input.type.kind;
  const toMoves = (): TableChoices => ({ kind: "moves", text: `Choose in Moves: ${opts.promptText}` });

  if (plan.kind === "actions") {
    const covered = layoutCoveredActions(layout);
    const actions = plan.actions.filter((a) => !covered.has(a));
    const choices: TableChoice[] = actions.map((a) => ({ key: `act:${a}`, label: opts.actionLabel(a), title: opts.actionDescription?.(a), answer: { kind: "act", actionId: a } }));
    if (plan.canPass) choices.push({ key: "pass", label: passLabel(prompt), answer: { kind: "pass" } });
    if (choices.length === 0) return covered.size > 0 ? { kind: "none" } : toMoves();
    // Two buttons never share a label (the answers would read the same); that is left to Moves.
    if (choices.length > MAX_TABLE_CHOICES || new Set(choices.map((c) => c.label)).size !== choices.length) return toMoves();
    return { kind: "buttons", choices };
  }

  if (plan.kind === "options") {
    if (kind === "gamepiece-select") return opts.holdsOfferedPieces ? { kind: "none" } : toMoves();
    if (kind === "player-select") {
      if (!layout) return { kind: "none" }; // the readable table draws its own player buttons
      const players = opts.playersOnTable ?? [];
      if (players.length === 0 || players.length > MAX_TABLE_CHOICES) return toMoves();
      return { kind: "buttons", heading: opts.promptText, choices: players.map((p) => ({ key: `player:${p}`, label: p, answer: p })) };
    }
    // A layout control that starts at this value prompt (or continues a control begun in Moves) is the layout's to draw.
    if (layout?.promptControls && controlStage(prompt, seat, layout.promptControls).kind !== "none") return { kind: "none" };
    const options = plan.options;
    // Only named values: a string or number. A boolean reads true or false, which says nothing; an empty string says nothing at all.
    const labelled = options.every((o) => (typeof o === "number" && Number.isFinite(o)) || (typeof o === "string" && o.trim() !== ""));
    if (!labelled || options.length > MAX_TABLE_CHOICES) return toMoves();
    const labels = opts.optionLabels(options);
    if (new Set(labels).size !== labels.length) return toMoves();
    return { kind: "buttons", heading: opts.promptText, choices: options.map((o, i) => ({ key: `opt:${String(o)}`, label: labels[i], answer: o })) };
  }

  if (plan.kind === "number") {
    if (layout?.promptControls && controlStage(prompt, seat, layout.promptControls).kind !== "none") return { kind: "none" };
    return toMoves();
  }
  // No choices offered, or a kind the client cannot answer: Moves says so.
  return toMoves();
}
