"use client";

// The plain-column table used when a game has no layout, and the Properties
// panel both tables share. The layout-driven table is board.tsx.

import { useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

import { Panel } from "@/components/kit/panel";
import { cn } from "@/lib/utils";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { DEFAULT_SELECTION_COLOR } from "@/lib/play/preferences";

/**
 * The selected card: a wider, brighter border with a soft outer
 * glow, from the theme tokens. Unselected, hover and focus styles are as before.
 */
export const SELECTED_PIECE = "border-[3px] border-cc-select shadow-[0_0_6px_1px_var(--cc-select)]";

/**
 * The viewer's selection color over SELECTED_PIECE: the border in
 * that color, the glow the same color at reduced opacity. Nothing while it is
 * still the default, so the default look is SELECTED_PIECE exactly.
 */
export function selectionStyle(color: string): CSSProperties | undefined {
  return color === DEFAULT_SELECTION_COLOR
    ? undefined
    : { borderColor: color, boxShadow: `0 0 6px 1px color-mix(in srgb, ${color} 60%, transparent)` };
}

/** The back's colors: the grey is --cc-card-back, used in FACE_DOWN. */
const BACK_WHITE = "var(--cc-card-paper)";
const BACK_BLACK = "var(--cc-card-ink)";
/** White band (6px) with a 1px black line on its inner edge; the outer black line is the element's 1px border. */
const BACK_BAND = `inset 0 0 0 6px ${BACK_WHITE}, inset 0 0 0 7px ${BACK_BLACK}`;

/**
 * A card the seat view hides: the one face-down
 * look. Light grey body, the faint diagonal line pattern from CSS alone, a white
 * band with a thin black line on both its edges. It renders no text of any kind;
 * what a hidden card is stays with the engine.
 */
export const FACE_DOWN =
  "face-down border border-cc-ink bg-[var(--cc-card-back)] bg-[repeating-linear-gradient(45deg,var(--cc-card-back-lines)_0_2px,transparent_2px_9px)] shadow-[inset_0_0_0_6px_var(--cc-card-paper),inset_0_0_0_7px_var(--cc-card-ink)]";

/**
 * A selected face-down card: a second ring drawn inside the white band (an
 * inset outline with an inner glow), so the selection reads apart from the white
 * back border even when the chosen color is white, and no parent's overflow can
 * clip it.
 */
export const FACE_DOWN_SELECTED =
  "outline outline-[3px] outline-offset-[-7px] outline-cc-select shadow-[inset_0_0_0_6px_var(--cc-card-paper),inset_0_0_0_7px_var(--cc-card-ink),inset_0_0_8px_2px_var(--cc-select)]";

/** The viewer's selection color over FACE_DOWN_SELECTED: nothing while it is the default. */
export function faceDownSelectionStyle(color: string): CSSProperties | undefined {
  return color === DEFAULT_SELECTION_COLOR
    ? undefined
    : { outlineColor: color, boxShadow: `${BACK_BAND}, inset 0 0 8px 2px color-mix(in srgb, ${color} 60%, transparent)` };
}

/** The Moves and Properties panels while the game's mode property is true: one tint token for both. */
export const MODE_TINT = "bg-cc-tint";

/** A panel's heading, with "<mode> on" beside it while a mode is active. */
/**
 * The fallback panels (Moves, Properties, Rules) sit closed as slim one-line toggles in the table's bottom row, one tap away, so the table
 * leads. A closed one is as wide as its label (the row never changes size as a selection changes); an open one takes the whole row below
 * its siblings. `meta` is the longer description: a tooltip and an accessible description, not drawn in the toggle. `open` lets the page open
 * one when the table cannot answer a prompt by itself.
 */
export function FallbackPanel({
  title,
  meta,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  meta?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const [inner, setInner] = useState(false);
  const isOpen = open ?? inner;
  const Chevron = isOpen ? ChevronUp : ChevronDown;
  return (
    <div data-fallback-panel={title} className="min-w-0 has-[[data-state=open]]:basis-full">
      <Panel className="p-0 font-cc">
        <Collapsible
          open={isOpen}
          onOpenChange={(next) => {
            setInner(next);
            onOpenChange?.(next);
          }}
        >
          <CollapsibleTrigger
            title={meta}
            className="flex min-h-10 w-full cursor-pointer items-center justify-between gap-2 px-3 text-left text-sm font-semibold hover:bg-cc-surface/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cc-focus focus-visible:ring-offset-2"
          >
            <span>{title}</span>
            <Chevron className="shrink-0" size={16} aria-hidden />
          </CollapsibleTrigger>
          <CollapsibleContent className="px-3 pb-3">
            <div className="flex flex-col gap-2 border-t-2 border-cc-ink pt-3">
              {children}
            </div>
          </CollapsibleContent>
        </Collapsible>
      </Panel>
    </div>
  );
}

/**
 * A region of the layout-driven table (board.tsx, table-regions.tsx): flat, with no border or shadow of its own. The Board draws ONE surface
 * around all its regions (BoardSurface) with a thin rule between them, so the table reads as one playing area. The region stays the whole
 * drop target and keeps its own outline while lit or dragged over (those classes are put on it by the caller).
 */
export function RegionBlock({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="region" className={cn("px-3 py-2", className)} {...props} />;
}

/** The small inset label of a region (its layout label). */
export const REGION_LABEL = "text-xs font-semibold text-cc-muted";

/** The one surface around a Board's regions: the house panel look, a thin rule between regions. */
export function BoardSurface({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-board-surface className={cn("flex flex-col divide-y-2 divide-cc-line border-2 border-cc-ink bg-cc-surface/80 shadow-cc-sm backdrop-blur-sm", className)} {...props} />;
}

/** The game's own rules text (the config's `rules`), as the third toggle of the bottom row. */
export function RulesPanel({ rules }: { rules: string }) {
  return (
    <FallbackPanel title="Rules">
      <p data-rules-text className="whitespace-pre-line text-sm">
        {rules}
      </p>
    </FallbackPanel>
  );
}

export function PanelHeading({ title, mode }: { title: string; mode?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <h2 className="text-sm font-semibold text-cc-ink">{title}</h2>
      {mode && (
        <span data-mode={mode} className="text-xs font-semibold text-cc-warn-text">
          {mode} on
        </span>
      )}
    </div>
  );
}
