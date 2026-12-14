"use client";

// The Moves panel: the prompt this seat holds, with one button per offered
// option, or "Waiting". A prompt reaches only the awaited seat
// (game-server session-manager.ts:163-165, 303-317) and no frame names that
// seat to the others, so a waiting seat cannot say whom it waits for.

import { useEffect, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { PlayLayout } from "@/lib/play/layout";
import { isConcealed, pieceLines, pieceName, type GameDisplay } from "@/lib/play/generic-table";
import { ownerOf } from "@/lib/play/declared-grid";
import type { GridDecls } from "@/lib/play/grid-decl";
import { actionDescription, actionLabel, whatNow } from "@/lib/play/what-now";
import type { DeclaredGrids } from "@/lib/play/declared-grid";
import { pieceStatsLine, pieceSubtitle, pieceTitle } from "@/lib/play/place";
import {
  integerListPlan,
  numberRange,
  parseNumberEntry,
  passLabel,
  pickIntegerOption,
  planPrompt,
  promptLabel,
  type IntegerListPlan,
} from "@/lib/play/prompt";
import { movesStatus } from "@/lib/play/table-controls";
import type { GameMessage, GameOutcome, IssuedPrompt, ProjectedState, TurnInfo } from "@chaincraft/protocol";
import type { PromptAnswer, SeatState } from "@/lib/play/transport";
import { FallbackPanel } from "./table-parts";

/** at phone width every button in Moves is at least 44 css px each way; wider screens keep the compact size. */
const TOUCH = "max-sm:h-auto max-sm:max-w-full max-sm:shrink max-sm:text-left max-sm:min-h-11 max-sm:min-w-11 max-sm:whitespace-normal max-sm:py-2";

/** a choice button never runs past its panel: a long label wraps inside the button at every width. */
const OPTION = "sm:h-auto sm:min-h-8 sm:max-w-full sm:min-w-0 sm:whitespace-normal sm:break-words sm:py-1 sm:text-left";

/** What the number field says when an entry cannot be sent. */
export const NUMBER_PROBLEM = {
  "not-a-number": () => "Enter a number.",
  "not-whole": () => "Enter a whole number.",
  "out-of-range": (range: string) => `Out of range: ${range}.`,
  "not-offered": () => "Choose one of the offered values.",
} as const;

type NumberRead = ReturnType<typeof parseNumberEntry> | ReturnType<typeof pickIntegerOption>;

// A number prompt: one field and Send. Sends the typed number once
// it reads as the frame's declared type; the server decides whether it is legal.
// An integer option list passes its own `read`, which yields the
// offered string equal to the typed value, so only an offered option is sent.
function NumberEntry({
  label,
  plan,
  read = (text) => parseNumberEntry(text, plan),
  onAnswer,
}: {
  label: string;
  plan: { min?: number; max?: number; integer: boolean };
  read?: (text: string) => NumberRead;
  onAnswer: (value: PromptAnswer) => void;
}) {
  const [text, setText] = useState("");
  const parsed = read(text);
  const range = numberRange(plan);
  const problem = !parsed.ok && parsed.reason !== "empty" ? NUMBER_PROBLEM[parsed.reason](range) : null;
  return (
    <form
      className="flex flex-col gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (parsed.ok) onAnswer(parsed.value);
      }}
    >
      <div className="flex gap-2">
        <Input
          type="text"
          inputMode={plan.integer && (plan.min === undefined || plan.min >= 0) ? "numeric" : "decimal"}
          aria-label={label}
          aria-invalid={problem ? true : undefined}
          placeholder={range}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="w-32"
        />
        <Button type="submit" variant="outline" size="sm" className={cn("h-9", TOUCH)} disabled={!parsed.ok}>
          Send
        </Button>
      </div>
      {problem && <p className="text-xs text-cc-warn-text">{problem}</p>}
    </form>
  );
}

/**
 * Button labels for listed options. An option that is a piece in
 * this seat view reads as the board card does: its title and stats line
 * (place.ts), only values the view holds. A piece without both keeps the old
 * "title (id)" label; any other option shows as itself. Options sharing a card
 * label get the trailing characters of their piece id, from 4 up, until every
 * label in the prompt differs. The value sent is always the option itself.
 */
export function optionLabels(options: (string | number | boolean)[], view: ProjectedState, layout: PlayLayout | null, display?: GameDisplay | null, pieces = false, grids?: GridDecls): string[] {
  // on the readable table (no layout) a piece choice is its name only, as the card face titles it; its other values are in the Properties panel.
  if (!layout) return shortPieceLabels(options, view, display, pieces, grids);
  return layoutLabels(options, view, layout, display, pieces);
}

/**
 * piece choices on the readable table read by name alone (the card face's own title, else the id). Pieces that share a name get one short
 * distinction, only while the names still collide: first whose piece it is, then where it stands (the two properties the creator declared as a grid's
 * column and row, when there is one), and last the old trailing characters of the id. The value sent is always the option itself.
 */
function shortPieceLabels(options: (string | number | boolean)[], view: ProjectedState, display: GameDisplay | null | undefined, pieces: boolean, grids?: GridDecls): string[] {
  const isPiece = options.map((o) => typeof o === "string" && !!view.gamepieces?.[o] && !isConcealed(view.gamepieces[o]));
  // A card choice the view omits or gives nothing to read is a back, as on the table (a value that is not a card choice is shown as it is).
  const hidden = options.map((o) => pieces && typeof o === "string" && isConcealed(view.gamepieces?.[o]));
  const totalHidden = hidden.filter(Boolean).length;
  let hiddenN = 0;
  const base = options.map((o, i) => (isPiece[i] ? pieceName(o as string, view.gamepieces[o as string], display) : hidden[i] ? (totalHidden > 1 ? `Hidden card ${++hiddenN}` : "Hidden card") : String(o)));
  const labels = [...base];
  const colliding = () => new Set(labels.filter((l, i) => isPiece[i] && labels.indexOf(l) !== labels.lastIndexOf(l)));
  const extend = (part: (id: string) => string | undefined) => {
    const dup = colliding();
    if (dup.size === 0) return;
    for (let i = 0; i < options.length; i++) {
      if (!isPiece[i] || !dup.has(labels[i])) continue;
      const add = part(options[i] as string);
      if (add) labels[i] = `${labels[i]} (${add})`;
    }
  };
  extend((id) => ownerOf(view, id)?.name);
  const decls = Object.values(grids ?? {});
  extend((id) => {
    const props = view.gamepieces?.[id]?.properties ?? {};
    const d = decls.find((g) => typeof props[g.columns] === "number" && typeof props[g.rows] === "number");
    return d ? `${d.columns} ${props[d.columns]}, ${d.rows} ${props[d.rows]}` : undefined;
  });
  const dup = colliding();
  if (dup.size === 0) return labels;
  const longest = Math.max(...options.map((o) => String(o).length));
  for (let n = Math.min(4, longest); n <= longest; n++) {
    const next = labels.map((l, i) => (isPiece[i] && dup.has(l) ? `${l} (…${String(options[i]).slice(-n)})` : l));
    if (new Set(next).size === next.length) return next;
  }
  return labels.map((l, i) => (isPiece[i] && dup.has(l) ? `${l} (${options[i]})` : l));
}

function layoutLabels(options: (string | number | boolean)[], view: ProjectedState, layout: PlayLayout | null, display?: GameDisplay | null, pieces = false): string[] {
  // with no layout, a card choice the seat cannot read (hidden, or face down with nothing visible) is "Hidden card", never its id.
  if (!layout && pieces && options.some((o) => typeof o === "string" && isConcealed(view.gamepieces?.[o]))) {
    let n = 0;
    const hidden = options.map((o) => typeof o === "string" && isConcealed(view.gamepieces?.[o]));
    const total = hidden.filter(Boolean).length;
    const rest = layoutLabels(options, view, layout, display, false);
    return options.map((_, i) => (hidden[i] ? (total > 1 ? `Hidden card ${++n}` : "Hidden card") : rest[i]));
  }
  const card = options.map((o) => {
    if (typeof o !== "string" || !view.gamepieces?.[o]) return null;
    const title = pieceTitle(view, o, layout);
    const stats = pieceStatsLine(view, o, layout);
    if (title !== o && stats) return `${title} · ${stats}`;
    // a layout that gives a piece a subtitle (a suit under a rank) names the choice by it too, so two
    // cards that share a title read apart without their ids. Only a value the seat view holds, only when the layout names it.
    const sub = layout ? pieceSubtitle(view, o, layout) : "";
    if (title !== o && sub) return `${title} · ${sub}`;
    // with no layout stats, the choice reads as the card does on the table: its title and the same lines.
    const piece = view.gamepieces[o];
    const named = !layout ? pieceName(o, piece, display) : title;
    const lines = !layout && display ? pieceLines(piece, display, named) : [];
    return lines.length ? `${named} · ${lines.join(", ")}` : null;
  });
  const plain = options.map((o) => {
    const named = typeof o === "string" && view.gamepieces?.[o] ? pieceTitle(view, o, layout) : String(o);
    return named === String(o) ? named : `${named} (${o})`;
  });
  const base = options.map((_, i) => card[i] ?? plain[i]);
  const copies = new Set(base.filter((label, i) => card[i] !== null && base.indexOf(label) !== base.lastIndexOf(label)));
  if (copies.size === 0) return base;
  const unique = (labels: string[]) => new Set(labels).size === labels.length;
  const longest = Math.max(...options.map((o) => String(o).length));
  for (let n = Math.min(4, longest); n <= longest; n++) {
    const labels = base.map((label, i) => (card[i] !== null && copies.has(label) ? `${label} (…${String(options[i]).slice(-n)})` : label));
    if (unique(labels)) return labels;
  }
  // Ids are unique, so this is reached only if a suffixed label collides with another option's.
  return options.map((_, i) => (card[i] !== null && copies.has(base[i]) ? plain[i] : base[i]));
}

// Integer options: the number field, checked against the offered
// set, with the option buttons one "show list" link away in the same panel.
function IntegerOptions({
  label,
  plan,
  buttons,
  onAnswer,
}: {
  label: string;
  plan: IntegerListPlan;
  buttons: ReactNode;
  onAnswer: (value: PromptAnswer) => void;
}) {
  const [listed, setListed] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <NumberEntry
        label={label}
        plan={{ min: plan.min, max: plan.max, integer: true }}
        read={(text) => pickIntegerOption(text, plan)}
        onAnswer={onAnswer}
      />
      <Button type="button" variant="link" size="sm" className="h-auto self-start p-0 text-xs" onClick={() => setListed(!listed)}>
        {listed ? "hide list" : "show list"}
      </Button>
      {listed && buttons}
    </div>
  );
}

function Choices({
  prompt,
  view,
  layout,
  onAnswer,
  display,
  grids,
}: {
  prompt: IssuedPrompt;
  view: ProjectedState;
  layout: PlayLayout | null;
  onAnswer: (value: PromptAnswer) => void;
  display?: GameDisplay | null;
  grids?: GridDecls;
}) {
  const plan = planPrompt(prompt);
  switch (plan.kind) {
    case "actions":
      return (
        <div className="flex flex-wrap gap-2">
          {plan.actions.map((a) => (
            <Button key={a} variant="outline" size="sm" className={TOUCH} title={actionDescription(display, a)} onClick={() => onAnswer({ kind: "act", actionId: a })}>
              {actionLabel(display, a)}
            </Button>
          ))}
          {plan.canPass && (
            <Button variant="outline" size="sm" className={TOUCH} onClick={() => onAnswer({ kind: "pass" })}>
              {passLabel(prompt)}
            </Button>
          )}
        </div>
      );
    case "options": {
      const buttons = (
        <div className="flex flex-wrap gap-2">
          {optionLabels(plan.options, view, layout, display, prompt.input.type.kind === "gamepiece-select", grids).map((label, i) => {
            const o = plan.options[i];
            return (
              <Button key={String(o)} variant="outline" size="sm" className={cn(TOUCH, OPTION)} onClick={() => onAnswer(o)}>
                {label}
              </Button>
            );
          })}
        </div>
      );
      const integers = integerListPlan(plan);
      return integers ? (
        <IntegerOptions key={prompt.input.id} label={promptLabel(prompt)} plan={integers} buttons={buttons} onAnswer={onAnswer} />
      ) : (
        buttons
      );
    }
    case "number":
      return <NumberEntry key={prompt.input.id} label={promptLabel(prompt)} plan={plan} onAnswer={onAnswer} />;
    case "no-choices":
      // The server would accept any value here (game-step.ts:496-502), so
      // answering would mean inventing a choice. Restart in
      // the table header starts over.
      return (
        <p className="text-sm">
          No choices were offered for this prompt. Nothing can be sent.
        </p>
      );
    default:
      return <p className="text-sm">Unsupported prompt: {prompt.input.type.kind}</p>;
  }
}

/**
 * when the table has pieces the open prompt offers (they carry data-offered) and none of them is inside the viewport, which way they are:
 * all below it, or all above it. Measured, never scrolled to; undefined when one is on screen, none is drawn, or they lie on both sides.
 */
function useOfferedSide(on: boolean): "below" | "above" | undefined {
  const [side, setSide] = useState<"below" | "above">();
  useEffect(() => {
    if (!on) return setSide(undefined);
    const measure = () => {
      const vh = window.innerHeight;
      const rects = [...document.querySelectorAll<HTMLElement>("[data-offered]")].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
      const next = rects.length === 0 || rects.some((r) => r.bottom > 0 && r.top < vh) ? undefined : rects.every((r) => r.top >= vh) ? "below" : rects.every((r) => r.bottom <= 0) ? "above" : undefined;
      setSide((cur) => (cur === next ? cur : next));
    };
    measure();
    let raf = 0;
    const soon = () => {
      if (!raf) raf = window.requestAnimationFrame(() => ((raf = 0), measure()));
    };
    window.addEventListener("scroll", soon, { passive: true });
    window.addEventListener("resize", soon);
    // The table redraws under a still page (a state change, a seat switch): look again after every commit of this panel's parent too.
    const timer = window.setInterval(measure, 500);
    return () => {
      window.removeEventListener("scroll", soon);
      window.removeEventListener("resize", soon);
      window.clearInterval(timer);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [on]);
  return side;
}

export function MovesPanel({
  prompt,
  outcome,
  connection,
  view,
  layout,
  locked,
  onAnswer,
  canUndo,
  onUndo,
  stopped,
  notice,
  onFreshMatch,
  seat,
  turn,
  messages,
  display,
  controlling,
  justHappened,
  declared,
  grids,
  open,
  onOpenChange,
}: {
  /** Whether the panel is open, when the page decides (it opens it when the table cannot answer a prompt by itself). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** the grids the creator declared, so the line can name the grid where the offered pieces are drawn. */
  declared?: DeclaredGrids;
  /** the same declarations, so two pieces with one name can be told apart by where they stand. */
  grids?: GridDecls;
  prompt?: IssuedPrompt;
  outcome?: GameOutcome;
  connection: SeatState["connection"];
  view: ProjectedState;
  layout: PlayLayout | null;
  /** Moves are locked with this text ("Replaying…", or "Updating…" until the view settles). */
  locked?: string;
  onAnswer: (value: PromptAnswer) => void;
  /** Undo is shown only when the seat's transport says the current prompt's canUndo is true. */
  canUndo?: boolean;
  onUndo?: () => void;
  /** this seat, the server's turn and this seat's game messages, for the turn line and latest messages. */
  seat?: string;
  turn?: TurnInfo;
  messages?: readonly GameMessage[];
  /** the match hit an internal error; this text replaces moves for good. */
  stopped?: string;
  /** one-line notice for this seat (an action was forfeited). */
  notice?: string;
  /** a fresh match on the same revision (the table's Restart). */
  onFreshMatch?: () => void;
  /** what the spec says about its own presentation (action and input labels); absent, ids and the engine's labels. */
  display?: GameDisplay | null;
  /** Play all seats names the seat these moves are for. */
  controlling?: string;
  /** the newest update this seat received, from its own projected events (src/lib/play/just-happened.ts). */
  justHappened?: { seq: number; lines: string[] } | null;
}) {
  const status = movesStatus({
    layoutRegions: layout?.regions,
    seat,
    holdsPrompt: !!prompt,
    actors: turn?.actors,
    winners: outcome?.winnerIds,
    messages,
  });
  const side = useOfferedSide(!!prompt);
  let body: ReactNode;
  if (stopped) {
    // No submissions and no reconnect: effects have no rollback, so this match
    // cannot be trusted. A saved state is kept for later recovery; restoring
    // one is not offered here.
    body = (
      <div className="flex flex-col gap-2">
        <p className="text-sm">{stopped}</p>
        <p className="text-xs">Any saved state of this revision is kept for later recovery.</p>
        {onFreshMatch && (
          <Button variant="outline" size="sm" className="self-start" onClick={onFreshMatch}>
            Fresh match
          </Button>
        )}
      </div>
    );
  } else if (locked === "Replaying…") {
    body = <p className="text-sm">{locked}</p>;
  } else if (outcome) {
    body = (
      <p className="text-sm">
        Match over: {outcome.reason}
        {outcome.winnerIds?.length ? ` · winner: ${outcome.winnerIds.join(", ")}` : ""}
      </p>
    );
  } else if (!prompt) {
    // the turn line above already says whom this seat waits for.
    body = status.turn ? null : <p className="text-sm">Waiting</p>;
  } else if (connection === "lost") {
    // Nothing can be sent until the reconnect's sync brings fresh state.
    body = <p className="text-sm">Connection lost. Moves are off until this tab reconnects.</p>;
  } else if (connection !== "open" || locked) {
    // The view is being refreshed (transport.ts); answering now would answer
    // against the old view.
    body = <p className="text-sm">{locked ?? "Updating…"}</p>;
  } else {
    body = (
      <>
        <p data-what-now className="text-sm font-semibold">
          {whatNow(prompt, display, view, { declared, side })}
        </p>
        <Choices prompt={prompt} view={view} layout={layout} onAnswer={onAnswer} display={display} grids={grids} />
        {canUndo && onUndo && (
          <Button variant="outline" size="sm" className={cn("self-start", TOUCH)} onClick={onUndo}>
            Undo
          </Button>
        )}
      </>
    );
  }

  return (
    <FallbackPanel title="Moves" meta={prompt ? "Every option the server offers" : "Waiting"} open={open} onOpenChange={onOpenChange}>
      {controlling && (
        <p data-controlling className="text-xs font-semibold text-cc-warn-text">
          Controlling {controlling}
        </p>
      )}
      {status.turn && (
        <p data-moves-turn className="text-sm font-semibold">
          {status.turn}
        </p>
      )}
      {status.latest.length > 0 && (
        <ul data-moves-latest aria-label="Latest messages" className="flex flex-col gap-0.5 text-xs border-l-2 border-cc-line pl-2">
          {status.latest.map((text, i) => (
            <li key={`${(messages?.length ?? 0) - status.latest.length + i}`} className={cn(i === status.latest.length - 1 && "font-semibold")}>
              {text}
            </li>
          ))}
        </ul>
      )}
      {justHappened && justHappened.lines.length > 0 && !stopped && (
        <div data-moves-just-happened={justHappened.seq} className="flex flex-col gap-0.5 text-xs border-l-2 border-cc-line pl-2">
          <p className="font-semibold">What just happened</p>
          <ul aria-label="What just happened" className="flex flex-col gap-0.5">
            {justHappened.lines.map((text, i) => (
              <li key={`${justHappened.seq}:${i}`} className="break-words">
                {text}
              </li>
            ))}
          </ul>
        </div>
      )}
      {notice && !stopped && <p className="text-xs text-cc-warn-text">{notice}</p>}
      {body}
    </FallbackPanel>
  );
}
