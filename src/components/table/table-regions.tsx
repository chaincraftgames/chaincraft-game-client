"use client";

// The table regions that add to the layout-driven Board (board.tsx):
// a value panel (game properties in the layout's words), the controls region
// (the turn line and the layout's prompt controls), the latest game messages,
// and the layout's fixed notes. Generic: words, properties and actions all
// come from the layout and the seat view; every option offered comes from the
// server (src/lib/play/table-controls.ts); nothing here knows a game.

import { useState } from "react";
import { Info, Minus, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/kit/icon-button";
import { REGION_LABEL, RegionBlock } from "./table-parts";
import { Section } from "@/components/kit/section";
import { cn } from "@/lib/utils";
import type { LayoutControlInput, LayoutPromptControl } from "@/lib/play/layout";
import type { ValuePart } from "@/lib/play/place";
import { turnLine, type InputOptions } from "@/lib/play/table-controls";
import type { PromptAnswer } from "@/lib/play/transport";
import { DieFace } from "./piece-face";
import type { TableContext } from "./use-table-intent";

const HEADING = REGION_LABEL;
/** Option lists longer than this read as a stepper instead of one button per option. */
const STEPPER_FROM = 7;

/** The latest message this seat received that contains `contains`; the engine's text, unchanged. */
export function latestMessage(messages: readonly { content: string }[] | undefined, contains: string): string | undefined {
  for (let i = (messages?.length ?? 0) - 1; i >= 0; i--) if (messages![i].content.includes(contains)) return messages![i].content;
  return undefined;
}

/**
 * A value panel: the parts in order, or nothing when the view lacks
 * a value. While the layout's empty rule holds and names a message, the latest
 * matching game message is shown above it, highlighted, in the engine's words.
 */
export function ValueRegion({
  label,
  parts,
  message,
  context,
}: {
  label: string;
  parts?: ValuePart[];
  message?: { contains: string; label: string };
  context?: TableContext;
}) {
  const text = message ? latestMessage(context?.messages, message.contains) : undefined;
  return (
    <RegionBlock data-value-region className="flex flex-col gap-2">
      {text && (
        <div data-value-message className="border-2 border-cc-warn bg-cc-surface px-3 py-2">
          <p className="text-xs font-semibold text-cc-warn-text">{message!.label}</p>
          <p className="text-sm font-semibold">{text}</p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <h2 className={HEADING}>{label}</h2>
      <p data-value className="flex flex-wrap items-center gap-1 text-sm font-semibold">
        {(parts ?? []).map((p, i) =>
          p.kind === "text" ? (
            <span key={i}>{p.text}</span>
          ) : p.as === "face" && typeof p.value === "number" ? (
            <span key={i} className="inline-flex border-2 border-cc-line bg-cc-surface">
              <DieFace value={p.value} size={24} />
            </span>
          ) : (
            <span key={i}>
              {p.label ?? String(p.value)}
              {p.self ? " (you)" : ""}
            </span>
          )
        )}
      </p>
      </div>
    </RegionBlock>
  );
}

const shownAnswer = (v: PromptAnswer) => (typeof v === "object" ? "" : String(v));

/**
 * What a control's inputs show and would send, from the viewer's
 * picks and the server's lists: one `chosen` array drives both the display
 * (stepper value, pressed option, the button's summary) and the commit, so
 * what is sent is exactly what is shown. A pick the current list no longer
 * offers is dropped, with everything after it; a stepper with no pick shows
 * the server's first listed option and sends that; option buttons wait for a
 * pick; a list of exactly one option is taken as chosen and its row is not
 * drawn (the button sends it). Pure.
 */
export function controlChoice(
  inputs: readonly LayoutControlInput[],
  picked: readonly PromptAnswer[],
  optionsFor: (k: number, before: readonly PromptAnswer[]) => InputOptions
): { chosen: PromptAnswer[]; rows: { input: LayoutControlInput; k: number; opts: InputOptions; stepper: boolean }[]; complete: boolean } {
  const chosen: PromptAnswer[] = [];
  const rows = inputs.map((input, k) => {
    const opts = k <= chosen.length ? optionsFor(k, [...chosen]) : "unavailable";
    const stepper = Array.isArray(opts) && opts.length >= STEPPER_FROM && input.as !== "face";
    if (k === chosen.length && Array.isArray(opts)) {
      const mine = picked[k];
      // The pick holds only while every earlier value is the one it was made after.
      const sameBefore = chosen.every((v, i) => picked[i] === v);
      if (mine !== undefined && sameBefore && opts.some((o) => o === mine)) chosen.push(mine);
      else if (stepper && opts.length > 0) chosen.push(opts[0]);
      // a list of exactly one option needs no pick; the control's own button sends it.
      else if (opts.length === 1) chosen.push(opts[0]);
    }
    return { input, k, opts, stepper };
  });
  const complete = chosen.length === inputs.length && inputs.length > 0;
  return { chosen, rows, complete };
}

/** One control with inputs: each input's server-listed options, then its one filled button. */
function ControlForm({ control, context }: { control: LayoutPromptControl; context: TableContext }) {
  const inputs = control.inputs ?? [];
  const [picked, setPicked] = useState<PromptAnswer[]>([]);
  const { chosen, rows, complete } = controlChoice(inputs, picked, (k, before) => context.optionsFor(control.action, k, before));
  const choose = (k: number, v: PromptAnswer) => setPicked([...chosen.slice(0, k), v]);
  return (
    <div data-control={control.action} className="flex flex-col gap-2">
      {rows.filter(({ opts }) => !(Array.isArray(opts) && opts.length === 1)).map(({ input, k, opts, stepper }) => (
        <div key={input.input} data-control-input={input.input} className="flex flex-wrap items-center gap-2">
          <span className="w-20 text-xs font-semibold">{input.label}</span>
          {opts === "checking" ? (
            <span className="text-xs text-cc-muted">Checking…</span>
          ) : opts === "unavailable" ? (
            <span className="text-xs text-cc-muted">{k > chosen.length ? "" : "No choices"}</span>
          ) : stepper ? (
            <Stepper options={opts} value={chosen[k]} onChange={(v) => choose(k, v)} label={input.label} />
          ) : (
            <div className="flex flex-wrap gap-1">
              {opts.map((o) => {
                const on = chosen[k] === o;
                return (
                  <button
                    key={shownAnswer(o)}
                    type="button"
                    aria-pressed={on}
                    aria-label={`${input.label} ${shownAnswer(o)}`}
                    onClick={() => choose(k, o)}
                    className={cn(
                      "flex h-10 min-w-10 items-center justify-center border-2 bg-cc-surface px-1 text-sm cursor-pointer",
                      on ? "border-cc-ink bg-cc-ink/10 shadow-cc-xs" : "border-cc-line hover:border-cc-ink"
                    )}
                  >
                    {input.as === "face" && typeof o === "number" ? <DieFace value={o} size={28} /> : shownAnswer(o)}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ))}
      <div>
        <Button size="sm" disabled={!complete || context.busy} onClick={() => context.commitControl(control.action, chosen)}>
          {control.label}
          {complete && (
            <span className="ml-1 inline-flex items-center gap-1">
              {chosen.map((v, i) => (rows[i] && Array.isArray(rows[i].opts) && rows[i].opts.length === 1 ? null : (
                <span key={i} className="inline-flex items-center gap-1">
                  {i > 0 && <span>×</span>}
                  {inputs[i]?.as === "face" && typeof v === "number" ? (
                    <span className="inline-flex bg-cc-surface">
                      <DieFace value={v} size={18} />
                    </span>
                  ) : (
                    shownAnswer(v)
                  )}
                </span>
              )))}
            </span>
          )}
        </Button>
      </div>
    </div>
  );
}

/** A long option list: minus and plus step through the server's own options, in its order. */
function Stepper({ options, value, onChange, label }: { options: PromptAnswer[]; value?: PromptAnswer; onChange: (v: PromptAnswer) => void; label: string }) {
  const i = value === undefined ? -1 : options.findIndex((o) => o === value);
  return (
    <div data-stepper className="flex items-center gap-2">
      <IconButton icon={Minus} label={`Lower ${label}`} disabled={i <= 0} onClick={() => i > 0 && onChange(options[i - 1])} />
      <span aria-live="polite" className="min-w-10 text-center text-sm font-semibold">
        {i < 0 ? "–" : shownAnswer(options[i])}
      </span>
      <IconButton icon={Plus} label={`Raise ${label}`} disabled={i >= options.length - 1} onClick={() => onChange(options[i + 1])} />
    </div>
  );
}

/**
 * The controls region: the turn line from this seat's own frames,
 * then the prompt controls its prompt allows. Without a seat context (a
 * replay, no seat) it shows the region's heading only.
 */
export function ControlsRegion({
  label,
  context,
  promptKey,
  labels,
}: {
  label: string;
  context?: TableContext;
  promptKey?: string;
  /** the table's names for the players (Player N), from placement. */
  labels?: Record<string, string>;
}) {
  const line = context
    ? turnLine({
        seat: context.seat,
        holdsPrompt: context.holdsPrompt,
        actors: context.turn?.actors,
        winners: context.outcome?.winnerIds,
        label: (id) => labels?.[id] ?? id,
      })
    : undefined;
  const stage = context?.stage;
  const yours = !!context?.holdsPrompt && !context.outcome;
  return (
    <RegionBlock data-controls-region className={cn("flex flex-col gap-3", yours && "bg-cc-ink/5")}>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className={HEADING}>{label}</h2>
        {line && (
          <p data-turn-line className="text-sm font-semibold">
            {line}
          </p>
        )}
      </div>
      {context && stage?.kind === "ready" && !context.outcome && (
        <div key={promptKey} className="flex flex-col gap-3">
          {stage.controls
            .filter((rc) => (rc.control.inputs?.length ?? 0) > 0)
            .map((rc) => (
              <ControlForm key={rc.control.action} control={rc.control} context={context} />
            ))}
          {stage.controls.some((rc) => (rc.control.inputs?.length ?? 0) === 0) && (
            <div className="flex flex-wrap gap-2">
              {stage.controls
                .filter((rc) => (rc.control.inputs?.length ?? 0) === 0)
                .map((rc) => (
                  <Button key={rc.control.action} size="sm" variant="outline" disabled={context.busy} onClick={() => context.commitControl(rc.control.action, [])}>
                    {rc.control.label}
                  </Button>
                ))}
            </div>
          )}
        </div>
      )}
      {context && yours && stage?.kind !== "ready" && <p className="text-xs">This step is answered in Moves.</p>}
      {context?.line && (
        <p role="status" data-table-line className="text-xs">
          {context.line}
        </p>
      )}
    </RegionBlock>
  );
}

/** The latest game messages this seat received, newest last. */
export function MessagesRegion({ label, count, context }: { label: string; count: number; context?: TableContext }) {
  const messages = context?.messages.slice(-count) ?? [];
  return (
    <RegionBlock data-messages-region className="flex flex-col gap-1">
      <h2 className={HEADING}>{label}</h2>
      {messages.length === 0 ? (
        <p className="text-xs text-cc-muted">Nothing yet.</p>
      ) : (
        <ul className="flex flex-col gap-0.5 text-xs">
          {messages.map((m, i) => (
            <li key={`${context!.messages.length - messages.length + i}`} className={cn(i === messages.length - 1 && "font-semibold")}>
              {m.content}
            </li>
          ))}
        </ul>
      )}
    </RegionBlock>
  );
}

/** The layout's fixed notes, closed by default and small. */
export function NotesRegion({ label, notes }: { label: string; notes: string[] }) {
  return (
    <div data-notes-region>
      <Section icon={Info} title={<span className="text-sm">{label}</span>} meta={`${notes.length} ${notes.length === 1 ? "note" : "notes"}`} defaultOpen={false} className="border-0 bg-transparent shadow-none backdrop-blur-none">
        <ul className="flex list-disc flex-col gap-1 pl-4 text-xs">
          {notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
