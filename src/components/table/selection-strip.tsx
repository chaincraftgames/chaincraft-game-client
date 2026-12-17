"use client";

// The card-local strip: one line under the zone that holds the
// selected piece, shown only while a table piece is selected at this seat's
// action choice. It says what the selection can do now, offers the Play
// confirmation only for a move that has no target to click, and Cancel,
// which forgets the selection locally and sends nothing (server Undo stays in
// Moves). The confirmation and Cancel follow the text on the left, next to the cards. boardTargets also carries the seat's table context (turn,
// messages, prompt controls) when the layout places regions that read it.

import { Button } from "@/components/ui/button";
import { humanize } from "@/lib/play/generic-table";
import type { Target } from "@/lib/play/table-intent";
import type { TableTargets } from "./board";
import type { Armed, TableContext } from "./use-table-intent";
import { PieceActionStrip, PinnedStrip, type PiecePopup } from "./piece-actions";

export function SelectionStrip({
  armed,
  confirm,
  onCancel,
}: {
  armed: Armed;
  /** Present when the selected piece's move has no target to click: the card-local confirmation. */
  confirm?: { label: string; onClick: () => void; setup?: boolean };
  onCancel: () => void;
}) {
  let text: string;
  if (armed.status === "checking") text = "Checking…";
  else if (armed.status === "not-playable") text = "Not playable now";
  else if (armed.status === "paused") text = "Use Moves for this card";
  else if (confirm?.setup) text = "";
  else if (confirm) text = "No target to choose";
  else if (armed.status === "targets" && armed.recipient && armed.moves.length === 1) text = `Recipient: ${armed.recipient}`;
  else {
    const n = armed.status === "targets" ? armed.moves.length : 0;
    text = `${n} ${n === 1 ? "target" : "targets"}`;
  }
  return (
    <PinnedStrip data-selection-strip={armed.pieceId} role="status">
      <span className="font-semibold">{armed.name}</span>
      {text && <span>· {text}</span>}
      <span className="flex gap-2">
        {confirm && (
          <Button size="sm" onClick={confirm.onClick}>
            {confirm.label}
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </span>
    </PinnedStrip>
  );
}

/**
 * The Board's card-first props for one seat's intent: the
 * highlighted targets, the commit, and the card-local strip under the
 * selected piece. `cancel` forgets the selection locally.
 */
export function boardTargets(
  intent: { armed?: Armed; targetKeys: ReadonlySet<string>; commit: (t: Target) => boolean; context?: TableContext },
  cancel: () => void,
  /** the clicked piece's action list; drawn in the strip's place only while no card-first strip is (never both). */
  popup?: PiecePopup
): TableTargets | undefined {
  const { armed, context } = intent;
  if (!armed && popup && popup.actions.length > 0) {
    return { keys: NO_KEYS, onTarget: () => undefined, stripFor: popup.pieceId, strip: <PieceActionStrip popup={popup} />, ...(context ? { context } : {}) };
  }
  // a layout with controls or messages regions gets its seat's context with nothing armed.
  if (!armed) return context ? { keys: NO_KEYS, onTarget: () => undefined, context } : undefined;
  const confirmMove = armed.status === "targets" ? armed.moves.find((m) => m.target.kind === "confirm") : undefined;
  const confirm = confirmMove
    ? confirmMove.label
      ? // a setup action's confirm, worded by the layout.
        { label: confirmMove.label, onClick: () => void intent.commit({ kind: "confirm" }), setup: true }
      : { label: confirmMove.confirmLabel ?? `Confirm ${humanize(confirmMove.actionId).toLowerCase()}`, onClick: () => void intent.commit({ kind: "confirm" }) }
    : undefined;
  return {
    keys: intent.targetKeys,
    onTarget: (t) => void intent.commit(t),
    stripFor: armed.pieceId,
    strip: <SelectionStrip armed={armed} confirm={confirm} onCancel={cancel} />,
    ...(context ? { context } : {}),
  };
}

const NO_KEYS: ReadonlySet<string> = new Set();
