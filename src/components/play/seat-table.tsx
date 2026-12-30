"use client";

// One seat's table: everything under the header for ONE seat, drawn from that seat's own projected state and nothing else.
// The seat's connection is owned by the page above (the one-seat page, or the test page's seat hosts), so this component can be removed and
// drawn again for another seat without closing or reopening any socket. All local interaction state (selection, an armed piece, a chosen
// player, drag state, number entry, the Moves panel) lives here and is dropped with the component; the server's state for the seat, including a
// prompt the engine is already waiting on, lives in the connection and is there when the seat is shown again.
//
// On screen by default: the table, the players, whose turn it is, what to do next, the essential actions, and connection trouble.
// Moves (every option the server offers) and Properties (the selected piece's values) are collapsed under the table.

import { useEffect, useMemo, useState, type RefObject } from "react";

import { Panel } from "@/components/kit/panel";
import { Button } from "@/components/ui/button";
import { Board, OtherZones } from "@/components/table/board";
import { HandArrangeProvider } from "@/components/table/hand-arrange";
import { MovesPanel } from "@/components/table/moves";
import { PropertiesPanel } from "@/components/table/properties";
import { RulesPanel } from "@/components/table/table-parts";
import { ReadableTable } from "@/components/table/generic-table";
import { outProperty } from "@/lib/play/generic-table";
import { SeatErrors } from "@/components/table/seat-errors";
import { boardTargets } from "@/components/table/selection-strip";
import { StripSlotProvider } from "@/components/table/strip-slot";
import { boardDrag } from "@/components/table/table-dnd";
import { TableChoicesStrip } from "@/components/table/table-choices";
import { useGridMove, gridMoveNote } from "@/components/table/use-grid-move";
import { useLifeMarkers } from "@/components/table/use-life-markers";
import { useTableIntent } from "@/components/table/use-table-intent";
import type { PiecePopup } from "@/components/table/piece-actions";
import type { PlayerPick } from "@/components/table/generic-table";
import { ReturnLink } from "./notice";
import type { ClientConfig } from "@/lib/config";
import { layoutCardFaces } from "@/lib/play/card-face";
import { buildDeclaredGrids } from "@/lib/play/declared-grid";
import { justHappened } from "@/lib/play/just-happened";
import { boardLayoutOf } from "@/lib/play/layout";
import { portraitHealthProperty } from "@/lib/play/life-markers";
import { placeTable } from "@/lib/play/place";
import { pieceActionsFor } from "@/lib/play/piece-actions";
import { usePieceDrop } from "@/components/table/use-piece-drop";
import { playerChoices } from "@/lib/play/player-select";
import { propertiesOf, selectedName } from "@/lib/play/properties";
import { movesStatus } from "@/lib/play/table-controls";
import { withTopChanges } from "@/lib/play/top-card";
import { confirmLabel, whatNow } from "@/lib/play/what-now";
import type { Seat, PromptAnswer, SeatState } from "@/lib/play/transport";
import { LatestMessages } from "./latest-messages";

/** A seat's connection, owned by the page: its latest state and the handle that sends for it. */
export interface SeatConn {
  state: SeatState | undefined;
  seatRef: RefObject<Seat | undefined>;
}

/** A click on one of these keeps the selection; a click anywhere else clears it. */
const KEEPS_SELECTION =
  "[data-piece], [data-piece-handle], [data-pinned-strip], [data-inline-strip], button, a, input, select, textarea, label, summary, [role='button'], [role='menuitem'], [role='option'], [contenteditable='true']";

export interface SeatTableProps {
  session: string;
  player: string;
  server: string;
  /** This seat's token, for the table's own read-only look-ahead queries. Never shown, never logged. */
  token: string;
  config: ClientConfig;
  conn: SeatConn;
  /** The page's Details switch: on, the table also shows what is technical (technical.ts). */
  details: boolean;
  /** Where "Back to ChainCraft" goes when the match is over. */
  returnHref?: string;
  /** Tells the page whether the person is part-way through a move here (so "Follow the turn" waits). */
  onBusy?: (busy: boolean) => void;
}

function useNow(active: boolean, every = 500): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), every);
    return () => window.clearInterval(id);
  }, [active, every]);
  return now;
}

export function SeatTable({ session, player, server, token, config, conn, details, returnHref, onBusy }: SeatTableProps) {
  const configDisplay = config.display ?? null;
  const display = useMemo(() => (details ? { ...(configDisplay ?? {}), details: true } : configDisplay), [details, configDisplay]);
  const classColors = config.appearance?.classColors ?? {};
  const classProperty = config.appearance?.classProperty;
  const grids = config.grids;

  const [selected, setSelected] = useState<string>();
  const [movesOpen, setMovesOpen] = useState(false);
  const [pickedPlayer, setPickedPlayer] = useState<{ id: string; promptId?: number }>();

  // This seat's connection is the page's: this component only reads its state and sends through it.
  const { state, seatRef } = conn;

  const view = state?.view;
  const ready = state?.connection === "open" && !!state.settled && !!state.prompt && !state.stopped;
  const rawLayout = config.layout ?? null;
  // Only "table": "readable" keeps the readable table for a layout (its options still apply); any other layout is a Board.
  const layout = boardLayoutOf(rawLayout);
  const cardFaces = layoutCardFaces(rawLayout);
  const deselect = () => setSelected(undefined);

  const intent = useTableIntent({
    seat: player,
    sessionId: session,
    token,
    base: server,
    state,
    layout,
    pieceId: selected,
    active: true,
    ready,
    respond: (value, decided) => seatRef.current?.respond(value, decided) ?? false,
    deselect,
  });
  const gridMove = useGridMove({
    grids,
    display,
    seat: player,
    sessionId: session,
    token,
    base: server,
    view,
    prompt: state?.prompt,
    ready,
    active: true,
    selected,
    select: setSelected,
    sendAll: (responses, decided) => seatRef.current?.respondAll(responses, decided) ?? false,
  });
  const gridNote = gridMoveNote(gridMove, state?.prompt, display);
  // a table with no layout drags a card like a tap: the engine's own list says where it may go (src/lib/play/piece-drop.ts).
  const pieceDropState = usePieceDrop({
    seat: player,
    sessionId: session,
    token,
    base: server,
    view,
    prompt: state?.prompt,
    ready,
    sendAll: (responses, decided) => seatRef.current?.respondAll(responses, decided) ?? false,
  });
  const pieceDrop = !layout && !gridMove?.canPick ? pieceDropState : undefined;
  const lifeMarkers = useLifeMarkers({ key: `${session}:${player}`, state, property: portraitHealthProperty(layout) });

  // A click away from the table forgets the selection; so does Escape. Both are local: nothing is sent.
  useEffect(() => {
    if (!selected) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(KEEPS_SELECTION)) return;
      if (window.getSelection()?.toString()) return;
      setSelected(undefined);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      setSelected(undefined);
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [selected]);
  const select = (id: string) => setSelected((cur) => (cur === id ? undefined : id));

  const retryNow = useNow(state?.connection === "lost");

  // Part-way through a move on this page: the test page's "Follow the turn" waits for it (src/lib/play/follow.ts).
  const mid = intent.sending || !!intent.armed || !!pickedPlayer;
  useEffect(() => {
    onBusy?.(mid);
  }, [mid, onBusy]);
  useEffect(() => () => onBusy?.(false), [onBusy]);

  // an answer names the prompt this screen shows; the seat refuses it if that prompt has moved on.
  const answer = (value: PromptAnswer) => seatRef.current?.respond(value, state?.prompt);
  const busy = !state || state.connection !== "open" || !state.settled || !!state.stopped;

  if (state?.connection === "gone") return null;

  const table = view && layout ? placeTable(withTopChanges(view, state?.frames, state?.viewSeq), player, layout, outProperty(display)) : undefined;
  const status = movesStatus({ layoutRegions: undefined, seat: player, holdsPrompt: !!state?.prompt, actors: state?.turn?.actors, winners: state?.outcome?.winnerIds, messages: state?.messages });
  const holdsNow = !!state?.prompt && state.prompt.awaiting === player;

  // Click a piece, pick an action: what the server's current prompt offers for the selected piece, never more.
  const selectedView = selected ? view?.gamepieces?.[selected] : undefined;
  const basePopup: PiecePopup | undefined =
    view && selected && selectedView
      ? {
          pieceId: selected,
          name: selectedName(view, selected, { layout, cardFaces, display }),
          actions: pieceActionsFor({ prompt: state?.prompt, seat: player, pieceId: selected, view, display }),
          busy,
          run: (a) => {
            answer(a.value);
            setSelected(undefined);
          },
          cancel: deselect,
          ...(!layout && holdsNow ? { noneText: "Nothing to do with this piece right now. Open Moves to see the choices." } : {}),
        }
      : undefined;
  // On a declared grid the strip waits for the engine's preview instead of saying "nothing to do" for the moment it takes to arrive.
  const popup: PiecePopup | undefined =
    basePopup && gridNote ? { ...basePopup, actions: [], noneText: gridNote } : basePopup && gridMove?.declared && gridMove.loading ? { ...basePopup, actions: [], noneText: undefined } : basePopup;

  // Player-select prompts select players on a readable table: the server's own option list, nothing inferred.
  const pickable = !layout && view ? playerChoices(state?.prompt, player, view) : [];
  const pickedFor = pickedPlayer && pickedPlayer.promptId === state?.prompt?.promptId ? pickedPlayer.id : undefined;
  const playerPick: PlayerPick | undefined =
    pickable.length > 0 && state?.prompt
      ? {
          offered: new Set(pickable),
          selected: pickedFor,
          onSelect: (id) => setPickedPlayer(pickedFor === id ? undefined : { id, promptId: state.prompt?.promptId }),
          popup: pickedFor
            ? {
                pieceId: pickedFor,
                name: pickedFor,
                actions: [{ key: `player:${state.prompt.promptId ?? ""}`, label: confirmLabel(state.prompt, display), value: pickedFor }],
                busy,
                run: (a) => {
                  answer(a.value);
                  setPickedPlayer(undefined);
                },
                cancel: () => setPickedPlayer(undefined),
              }
            : undefined,
        }
      : undefined;

  const properties = propertiesOf(view, selected, { layout, cardFaces, display });
  return (
    <StripSlotProvider>
    <HandArrangeProvider session={session} seat={player}>
      <div data-seat-table={player} className="flex flex-col gap-3">
        {pieceDrop?.preview?.kind === "confirm" && state?.prompt && (
          // while a card is lifted and the engine says the card alone completes the choice, this strip is where it is dropped.
          <div data-drop-confirm role="status" className="fixed inset-x-3 bottom-4 z-40 mx-auto border-2 border-cc-green bg-cc-surface px-4 py-4 text-center font-bold shadow-cc-sm">
            Drop here: {confirmLabel(state.prompt, display)}
          </div>
        )}

        <ConnectionBanner state={state} now={retryNow} onRetry={() => seatRef.current?.reconnect("Reconnect button")} />

        {state?.stopped && (
          <Panel role="alert" className="border-cc-orange">
            <p className="font-bold">The match stopped</p>
            <p>{state.stopped}</p>
            {returnHref && <ReturnLink href={returnHref} />}
          </Panel>
        )}

        {!state ? (
          <Panel>
            <p>Connecting…</p>
          </Panel>
        ) : state.stopped && !view ? null : !state.started || !view ? (
          <Panel className="flex flex-col gap-2" data-waiting>
            <p className="font-bold">Waiting for the match to start</p>
            <ul className="text-[length:var(--cc-fs-small)]">
              {Object.entries(state.statuses).map(([pid, st]) => (
                <li key={pid}>
                  {pid}
                  {pid === player ? " (you)" : ""}: {st}
                </li>
              ))}
            </ul>
          </Panel>
        ) : (
          <>
            {table ? (
              <Board
                table={table}
                view={view}
                layout={layout}
                selected={selected}
                onSelect={select}
                classColors={classColors}
                classProperty={classProperty}
                compact={!!config.appearance?.compactZones?.length}
                compactZones={config.appearance?.compactZones}
                seat={player}
                targets={boardTargets(intent, deselect, popup)}
                drag={boardDrag(intent, player, true, setSelected, deselect)}
                lifeMarkers={lifeMarkers}
              />
            ) : (
              <ReadableTable
                grids={grids}
                view={view}
                seat={player}
                display={display}
                cardFaces={cardFaces}
                frames={state.frames}
                viewSeq={state.viewSeq}
                prompt={state.prompt}
                turn={state.turn}
                over={!!state.outcome}
                selected={selected}
                onSelect={setSelected}
                popup={popup}
                playerPick={playerPick}
                pieceDrop={pieceDrop}
                gridMove={gridMove}
              />
            )}
            {intent.line && (
              <Panel className="py-2">
                <p role="status" data-table-line>
                  {intent.line}
                </p>
              </Panel>
            )}
            {/* The bottom block: the engine's messages on one line, then one row: the turn chip and the Moves, Properties and Rules toggles. */}
            <div data-bottom-block className="flex flex-col gap-2">
              <LatestMessages lines={status.latest} />
              <div data-fallback-row className="flex flex-wrap items-start gap-2">
                <Panel className="flex min-w-0 flex-[1_1_18rem] flex-col gap-0.5 px-3 py-2" data-turn-panel>
                  {state.outcome ? (
                    <>
                      <p className="font-bold" data-turn-line>
                        {status.turn ?? "Game over"}
                      </p>
                      <p className="text-[length:var(--cc-fs-small)] text-cc-muted">{state.outcome.reason}</p>
                      {returnHref && <ReturnLink href={returnHref} />}
                    </>
                  ) : (
                    <>
                      <p className="font-bold" data-turn-line>
                        {state.stopped ? "Game stopped" : (status.turn ?? "Waiting")}
                      </p>
                      {holdsNow && state.prompt && !busy && <p data-what-now-line>{whatNow(state.prompt, display, view)}</p>}
                    </>
                  )}
                  {state.notice && <p className="text-[length:var(--cc-fs-small)] text-cc-warn-text">{state.notice}</p>}
                </Panel>
                <MovesPanel
                  display={display}
                  declared={grids ? buildDeclaredGrids(view, grids, display) : undefined}
                  grids={grids}
                  prompt={state.prompt}
                  outcome={state.outcome}
                  connection={state.connection}
                  view={view}
                  layout={layout}
                  onAnswer={answer}
                  canUndo={state.canUndo}
                  onUndo={() => seatRef.current?.undo()}
                  stopped={state.stopped}
                  notice={state.notice}
                  seat={player}
                  turn={state.turn}
                  messages={[]}
                  justHappened={justHappened(state.frames ?? [], view, display)}
                  open={movesOpen}
                  onOpenChange={setMovesOpen}
                />
                <PropertiesPanel props={properties} details={details} />
                {config.rules && <RulesPanel rules={config.rules} />}
              </div>
            </div>
            {table && details && <OtherZones table={table} view={view} layout={layout} selected={selected} onSelect={setSelected} classColors={classColors} classProperty={classProperty} />}
          </>
        )}

        {/* The seat's short choices, in the pinned action row; not while a selection's own row is open. */}
        {state?.started && view && !state.outcome && !state.stopped && !selected && !intent.armed && (
          <TableChoicesStrip prompt={state.prompt} seat={player} view={view} layout={layout} display={display} grids={grids} busy={busy} onAnswer={answer} onNeedMoves={() => setMovesOpen(true)} />
        )}

        <SeatErrors seats={[{ errors: state?.errors }]} />
      </div>
    </HandArrangeProvider>
    </StripSlotProvider>
  );
}

/** Connection trouble, in plain words: nothing when all is well; a trying-again line with a button when the connection dropped. */
export function ConnectionBanner({ state, now, onRetry }: { state: SeatState | undefined; now: number; onRetry: () => void }) {
  if (!state) return null;
  if (state.connection === "lost") {
    const wait = state.retry ? Math.max(0, Math.ceil((state.retry.at - now) / 1000)) : undefined;
    return (
      <Panel role="status" className="flex flex-wrap items-center gap-3 border-cc-orange" data-connection-lost>
        <p className="min-w-[12rem] flex-1">
          Connection lost. Moves are paused.
          {wait !== undefined ? ` Trying again ${wait > 0 ? `in ${wait}s` : "now"}.` : ""}
        </p>
        <Button onClick={onRetry}>Try now</Button>
      </Panel>
    );
  }
  if (state.connection === "connecting" && state.started) {
    return (
      <Panel role="status" className="py-2" data-connecting>
        <p>Reconnecting…</p>
      </Panel>
    );
  }
  return null;
}
