"use client";

// The small action list under the zone that holds the clicked piece, the same place and look as the Board's
// card-local strip (selection-strip.tsx). Planner: src/lib/play/piece-actions.ts. It shows what the server's current prompt
// offers for this piece; with nothing offered, a plain-table click says so once and points at Moves. Cancel forgets the
// selection locally and sends nothing.

import { handleFor } from "@/lib/play/handles";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import type { PieceAction } from "@/lib/play/piece-actions";
import { cn } from "@/lib/utils";
import { useStripSlot } from "./strip-slot";

/**
 * The confirm and Cancel row for a selection, pinned to the bottom edge of the screen while a selection is open. It keeps its place in the
 * page's flow as a blank spacer of its own height, so nothing below it jumps when it appears. `rootProps` carries the row's data attribute and role.
 */
export function PinnedStrip({ children, className, ...rootProps }: React.ComponentProps<"div">) {
  return (
    <PinnedFrame className={className} {...rootProps}>
      {children}
    </PinnedFrame>
  );
}

/** The pinned row itself: drawn at the bottom edge of the screen, with a spacer of its own height left in the page. */
export function PinnedFrame({ children, className, ...rootProps }: React.ComponentProps<"div">) {
  // on a screen wider than a phone, with a hand cell to hold it, the row is drawn there, under the cards (strip-slot.tsx).
  const slot = useStripSlot();
  const ref = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      setH((cur) => (cur === el.offsetHeight ? cur : el.offsetHeight));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  });
  // A table panel has a backdrop filter, which makes it the containing block of anything fixed inside it; so the row is drawn at the end of
  // <body> (a portal: its events still reach the same React parents) and the spacer is what stays in the page. With no document (server rendering, tests) the row is drawn in place.
  if (slot) {
    return createPortal(
      <div data-inline-strip className="mt-1 border-t-2 border-cc-line pt-2 font-cc">
        <div {...rootProps} className={cn("flex w-full flex-wrap items-center gap-2 text-xs", className)}>
          {children}
        </div>
      </div>,
      slot
    );
  }
  const row = (
    <div ref={ref} data-pinned-strip className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-cc-line bg-cc-surface font-cc shadow-cc-up">
      <div {...rootProps} className={cn("mx-auto flex w-full flex-wrap items-center gap-2 px-4 py-2 text-xs sm:px-6", className)}>
        {children}
      </div>
    </div>
  );
  return (
    <>
      <div aria-hidden data-pinned-spacer style={{ height: h }} />
      {typeof document === "undefined" ? row : createPortal(row, document.body)}
    </>
  );
}

export interface PiecePopup {
  pieceId: string;
  name: string;
  actions: PieceAction[];
  /** A move is being sent, or the seat cannot answer yet: the buttons wait. */
  busy: boolean;
  /** Answers the prompt shown with this action; false sends nothing. */
  run: (action: PieceAction) => void;
  cancel: () => void;
  /** Words shown when no action is offered; absent, the list is not drawn at all with nothing to offer. */
  noneText?: string;
}

export function PieceActionStrip({ popup }: { popup: PiecePopup }) {
  const { actions } = popup;
  if (actions.length === 0 && !popup.noneText) return null;
  return (
    <PinnedStrip data-piece-actions={handleFor(popup.pieceId)} role="status">
      <span className="font-semibold">{popup.name}</span>
      {actions.length === 0 ? (
        <span data-piece-actions-none>· {popup.noneText}</span>
      ) : (
        <span className="flex min-w-0 max-w-full flex-wrap gap-2">
          {actions.map((a) => (
            <Button key={a.key} size="sm" disabled={popup.busy} data-piece-action className="h-auto min-h-8 max-w-full whitespace-normal py-1 text-left" onClick={() => popup.run(a)}>
              {a.label}
            </Button>
          ))}
        </span>
      )}
      <span className="ml-auto">
        <Button size="sm" variant="outline" onClick={popup.cancel}>
          Cancel
        </Button>
      </span>
    </PinnedStrip>
  );
}
