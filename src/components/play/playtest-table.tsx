"use client";

// The test page's table: ONE toolbar (title, seats, Follow the turn, New match, menu), ONE table, one scrolling surface. Every seat of the match stays connected in the background
// (SeatHost); the table drawn is the shown seat's SeatTable, the same component /play draws, for that seat's own projected state only.
// A seat switcher changes whose view is drawn; "Follow the turn" (on by default) changes it to the seat asked to act (src/lib/play/follow.ts).
// Switching does not touch any connection. A manual switch drops what the person had half-done on the table (a selection: local only,
// nothing was sent); the engine's own state for each seat, a prompt it is waiting on included, is kept by that seat's connection.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Panel } from "@/components/kit/panel";
import { Button } from "@/components/ui/button";
import { SeatHost } from "@/components/table/seat-host";
import { loadConfig, type ClientConfig, type ConfigOutcome } from "@/lib/config";
import { layoutRejection } from "@/lib/dev-layout";
import type { DevMatch } from "@/lib/dev-match";
import { followStep, holdersKey, turnsOf } from "@/lib/play/follow";
import { logForSeat } from "@/lib/play/log";
import type { CopyContext } from "@/lib/play/log-lines";
import { plainGameName } from "@/lib/names";
import { cn } from "@/lib/utils";
import { SeatMenu, SeatPanels, useScrollToTableOnce, type SeatPanel } from "./seat-chrome";
import { SeatTable, type SeatConn } from "./seat-table";
import { Notice } from "./notice";

const NO_CONFIG: ClientConfig = {};
const NO_CONN: SeatConn = { state: undefined, seatRef: { current: undefined } };

export function PlaytestTable({ match, shown, onShown, onForget, onNewMatch }: { match: DevMatch; shown: string; onShown: (player: string) => void; onForget: () => void; onNewMatch: () => void }) {
  const [config, setConfig] = useState<ConfigOutcome>();
  useEffect(() => {
    let live = true;
    setConfig(undefined);
    void loadConfig(match.config).then((c) => live && setConfig(c));
    return () => {
      live = false;
    };
  }, [match.config]);

  const [conns, setConns] = useState<Record<string, SeatConn>>({});
  const onConn = useCallback((player: string, conn: SeatConn) => setConns((cur) => (cur[player]?.state === conn.state && cur[player]?.seatRef === conn.seatRef ? cur : { ...cur, [player]: conn })), []);

  // The Details switch and the open panel belong to the page, so they stay as the seat changes.
  const [details, setDetails] = useState(false);
  const [panel, setPanel] = useState<SeatPanel>();
  const [follow, setFollow] = useState(true);
  const [busy, setBusy] = useState(false);

  const turns = useMemo(() => turnsOf(Object.fromEntries(match.seats.map((s) => [s.player, conns[s.player]?.state]))), [conns, match.seats]);
  const holders = holdersKey(turns);

  // Follow the turn: look again whenever the seats holding a prompt change; wait while the shown seat is part-way through a move; a manual
  // switch ends the wait (the person's choice stays until the holders change again).
  const armed = useRef(true);
  useEffect(() => {
    armed.current = true;
  }, [holders]);
  useEffect(() => {
    if (!follow || !armed.current) return;
    const step = followStep({ shown, turns, busy });
    if (step.to) onShown(step.to);
    armed.current = step.wait;
  }, [follow, holders, shown, busy, turns, onShown]);
  const choose = (player: string) => {
    armed.current = false;
    onShown(player);
  };

  const seat = match.seats.find((s) => s.player === shown) ?? match.seats[0];
  const conn = conns[seat.player] ?? NO_CONN;
  useScrollToTableOnce(!!conn.state?.view);

  const log = useMemo(() => logForSeat(match.session, seat.player, match.gameId), [match.session, seat.player, match.gameId]);
  const outcome = Object.values(conns).find((c) => c.state?.outcome)?.state?.outcome;
  const ready = !!config;
  const rejection = config ? layoutRejection(config) : undefined;
  const cfg = config?.status === "loaded" ? config.config : NO_CONFIG;
  const logContext: CopyContext = { revisionId: match.gameId, layout: cfg.layout ? { id: null } : null, serverUrl: match.server };
  const title = cfg.display?.name || plainGameName(match.gameId);
  const naming = useMemo(() => ({ layout: cfg.layout, display: cfg.display }), [cfg.layout, cfg.display]);

  return (
    <section data-dev-match className="flex flex-col gap-3">
      {match.seats.map((s) => (
        <SeatHost key={`${match.session}:${s.player}`} session={match.session} server={match.server} gameVersion={match.gameId} player={s.player} token={s.token} naming={naming} onConn={onConn} />
      ))}
      {/* One toolbar row (it wraps on a phone). The match id, the seat on screen and the layout in use are technical text: under Advanced. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2" data-dev-toolbar>
        <h2 className="min-w-0 truncate text-[length:var(--cc-fs-h2)] font-bold leading-tight">{title}</h2>
        <div role="tablist" aria-label="Seats" className="flex flex-wrap gap-2" data-dev-tabs>
          {match.seats.map((s) => {
            const st = conns[s.player]?.state;
            return (
              <button
                key={s.player}
                type="button"
                role="tab"
                aria-selected={seat.player === s.player}
                onClick={() => choose(s.player)}
                data-dev-tab={s.player}
                className={cn("min-h-11 border-2 border-cc-ink px-4 font-bold", seat.player === s.player ? "bg-cc-ink text-cc-bg" : "bg-cc-surface hover:bg-cc-hover")}
              >
                {s.player}
                {turns[s.player] ? <span className="ml-2 font-normal">· to move</span> : null}
                {st?.outcome ? <span className="ml-2 font-normal">· over</span> : null}
                {st && st.connection !== "open" && st.connection !== "connecting" ? <span className="ml-2 font-normal">· {st.connection}</span> : null}
              </button>
            );
          })}
        </div>
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            className="size-5"
            checked={follow}
            onChange={(e) => {
              armed.current = e.target.checked;
              setFollow(e.target.checked);
            }}
            data-dev-follow
          />
          Follow the turn
        </label>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="outline" onClick={onNewMatch} data-dev-new-match>
            New match
          </Button>
          <SeatMenu details={details} onDetails={setDetails} hasRules={!!cfg.rules} panel={panel} onPanel={setPanel} />
        </div>
      </div>

      {rejection && (
        <p role="alert" data-dev-layout-rejected className="border-2 border-cc-orange bg-cc-surface px-3 py-2 text-[length:var(--cc-fs-small)] text-cc-warn-text">
          The layout for this game was not used: {rejection} The automatic table is drawn instead.
        </p>
      )}

      <SeatPanels panel={panel} onPanel={setPanel} rules={cfg.rules} log={log} logContext={logContext} reportOf={seat.player} />

      {!ready ? (
        <Notice title="Loading the table…" />
      ) : conn.state?.connection === "gone" ? (
        <Panel role="alert" className="flex flex-col gap-2 border-cc-orange" data-dev-gone>
          <p className="font-bold">{conn.state.gone === "match" ? "This match has ended" : `Seat ${seat.player} is no longer valid`}</p>
          <p>The game server no longer has this {conn.state.gone === "match" ? "match" : "seat"}. Start a new match to keep playing.</p>
          <Button variant="outline" className="self-start" onClick={onForget}>
            Forget this match
          </Button>
        </Panel>
      ) : (
        // Keyed by seat: the table's own local state (selection, an armed piece, drag, number entry) never carries to another seat.
        <SeatTable
          key={seat.player}
          session={match.session}
          player={seat.player}
          server={match.server}
          token={seat.token}
          config={cfg}
          conn={conn}
          details={details}
          onBusy={setBusy}
        />
      )}
      {outcome && <p data-dev-over className="text-[length:var(--cc-fs-small)] text-cc-muted">Match over: {outcome.reason}</p>}
    </section>
  );
}
