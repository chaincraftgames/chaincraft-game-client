"use client";

// Short choices on the table: the seat's current prompt as buttons in the table's pinned action row (the one a selection's
// confirm and Cancel use), so a first turn does not need Moves. Planner: src/lib/play/table-choices.ts. A button answers through the
// page's own answer path with exactly the value the Moves panel sends for the same prompt. The row is drawn only while no selection's
// row is open (two rows would sit on the same edge), and never for a prompt the table already answers by a click on a piece or player.

import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import type { PlayLayout } from "@/lib/play/layout";
import type { GameDisplay } from "@/lib/play/generic-table";
import { planTableChoices } from "@/lib/play/table-choices";
import { playerChoices } from "@/lib/play/player-select";
import { actionDescription, actionLabel, promptText } from "@/lib/play/what-now";
import type { IssuedPrompt, ProjectedState } from "@chaincraftgames/protocol";
import type { PromptAnswer } from "@/lib/play/transport";
import type { GridDecls } from "@/lib/play/grid-decl";
import { optionLabels } from "./moves";
import { PinnedStrip } from "./piece-actions";
import { useStripSlot } from "./strip-slot";

export function TableChoicesStrip({
  prompt,
  seat,
  view,
  layout,
  display,
  grids,
  busy,
  onAnswer,
  onNeedMoves,
}: {
  /** the declared grids, so two pieces with one name read apart by where they stand. */
  grids?: GridDecls;
  prompt: IssuedPrompt | undefined;
  seat: string | undefined;
  view: ProjectedState;
  /** The Board layout in use; null for the readable table. */
  layout: PlayLayout | null;
  display?: GameDisplay | null;
  /** A move is being sent, or the seat cannot answer yet: the buttons wait (the selection row's rule). */
  busy: boolean;
  onAnswer: (value: PromptAnswer) => void;
  /** Called when this prompt can only be answered in Moves, so the page can open it. */
  onNeedMoves?: () => void;
}) {
  // in the hand cell the prompt's question is its own short line above the buttons.
  const inCell = !!useStripSlot();
  const needsMoves = !!prompt && planTableChoices({ prompt, seat, layout, playersOnTable: layout ? playerChoices(prompt, seat, view) : undefined, optionLabels: (o) => optionLabels(o, view, layout, display, false, grids), actionLabel: (id) => actionLabel(display, id), actionDescription: (id) => actionDescription(display, id), promptText: promptText(prompt, display), holdsOfferedPieces: (Array.isArray(prompt.options) ? prompt.options : []).some((o) => typeof o === "string" && !!view.gamepieces?.[o]) }).kind === "moves";
  const promptId = prompt?.promptId;
  useEffect(() => {
    if (needsMoves) onNeedMoves?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsMoves, promptId]);
  if (!prompt) return null;
  const options = Array.isArray(prompt.options) ? prompt.options : [];
  const plan = planTableChoices({
    prompt,
    seat,
    layout,
    playersOnTable: layout ? playerChoices(prompt, seat, view) : undefined,
    optionLabels: (o) => optionLabels(o, view, layout, display, false, grids),
    actionLabel: (id) => actionLabel(display, id),
    actionDescription: (id) => actionDescription(display, id),
    promptText: promptText(prompt, display),
    holdsOfferedPieces: options.some((o) => typeof o === "string" && !!view.gamepieces?.[o]),
  });
  if (plan.kind === "none") return null;
  if (plan.kind === "moves") {
    return (
      <PinnedStrip data-table-choices-moves role="status">
        <span>{plan.text}</span>
      </PinnedStrip>
    );
  }
  return (
    <PinnedStrip data-table-choices={prompt.input.id} role="group" aria-label="Your move">
      {inCell ? (
        <span data-choices-question className="basis-full font-semibold">
          {plan.heading ?? promptText(prompt, display)}
        </span>
      ) : (
        plan.heading && <span className="font-semibold">{plan.heading}</span>
      )}
      <span className="flex min-w-0 max-w-full flex-wrap gap-2">
        {plan.choices.map((c) => (
          <Button key={c.key} size="sm" variant="outline" disabled={busy} data-table-choice title={c.title} className="h-auto min-h-8 max-w-full whitespace-normal py-1 text-left" onClick={() => onAnswer(c.answer)}>
            {c.label}
          </Button>
        ))}
      </span>
    </PinnedStrip>
  );
}
