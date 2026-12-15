"use client";

// The one-seat page (/play): launch handling only. Everything the screen shows comes from the launch URL, the config it names (or an
// automatic table when there is none) and this seat's own projected state from the server. The table itself is SeatTable
// (seat-table.tsx), the same component the test page draws; this file adds what only a launch has: the config load, the saved token,
// the return link, the page's own header and menu, and the turn message to a page that frames this one.
//
// On screen by default: the table, the players, whose turn it is, what to do next, the essential actions, and connection trouble.
// Behind one small menu: the report, settings and leave. Moves (every option the server offers) is a collapsed fallback under the table.

import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Panel } from "@/components/kit/panel";
import { plainGameName } from "@/lib/names";
import { useSeat } from "@/components/table/use-seat";
import { Notice, ReturnLink } from "./notice";
import { PlaytestSeam } from "./playtest-seam";
import { SeatMenu, SeatPanels, useScrollToTableOnce, type SeatPanel } from "./seat-chrome";
import { SeatTable } from "./seat-table";
import { forgetToken, windowStorage, type Launch } from "@/lib/launch";
import { loadConfig, type ClientConfig, type ConfigOutcome } from "@/lib/config";
import { SEAT_MESSAGE, seatMessageOrigin, type SeatMessage } from "@/lib/dev-layout";
import { logForSeat } from "@/lib/play/log";
import type { CopyContext } from "@/lib/play/log-lines";
import type { SeatIdentity } from "@/lib/play/seat";

const NO_CONFIG: ClientConfig = {};

export function Match({ launch }: { launch: Launch }) {
  // The config first (or none): the table waits for it so it never draws twice.
  const [config, setConfig] = useState<ConfigOutcome>();
  useEffect(() => {
    let live = true;
    void loadConfig(launch.config).then((c) => live && setConfig(c));
    return () => {
      live = false;
    };
  }, [launch.config]);
  if (!config) return <Notice title="Loading the table…" />;
  return <PlaySeat launch={launch} config={config.status === "loaded" ? config.config : NO_CONFIG} />;
}

function PlaySeat({ launch, config }: { launch: Launch; config: ClientConfig }) {
  const { session, player, server } = launch;
  // The menu's Details switch (off by default, this window only).
  const [details, setDetails] = useState(false);
  const [left, setLeft] = useState(false);
  const [panel, setPanel] = useState<SeatPanel>();

  // The seat this window plays: the launch's player and token. A launch is one seat; nothing here lets the window take another.
  const identity = useMemo<SeatIdentity | undefined>(() => (left ? undefined : { playerId: player, token: launch.token }), [left, player, launch.token]);
  const log = useMemo(() => {
    const l = logForSeat(session, player, launch.gameVersion);
    l.naming = { layout: config.layout, display: config.display };
    return l;
  }, [session, player, launch.gameVersion, config.layout, config.display]);
  const conn = useSeat(session, server, identity, log);
  const { state, seatRef } = conn;

  // The saved token is dropped when the seat is over, so a reload does not try it again: the server will not take this seat any more (gone),
  // or the match is complete (the server sent `complete`; nothing more is played here). Until then a reload resumes from it.
  const gone = state?.connection === "gone";
  const complete = !!state?.outcome;
  useEffect(() => {
    if (gone || complete) forgetToken(windowStorage(), session, player);
  }, [gone, complete, session, player]);

  useScrollToTableOnce(!!state?.view);

  // On the test page only (development builds): when this page is embedded by the page the launch's `return` names, it tells that page, and
  // only that origin, whether this seat holds an action choice now. Nothing else is sent: no state, no token. A production build sends nothing.
  const turnNow = !!state?.prompt && state.prompt.awaiting === player;
  const overNow = !!state?.outcome;
  useEffect(() => {
    const origin = seatMessageOrigin(launch.return, typeof window !== "undefined" && window.parent !== window, process.env.NODE_ENV);
    if (!origin) return;
    const msg: SeatMessage = { type: SEAT_MESSAGE, v: 1, player, turn: turnNow && !overNow, over: overNow };
    window.parent.postMessage(msg, origin);
  }, [turnNow, overNow, player, launch.return]);

  const leave = () => {
    forgetToken(windowStorage(), session, player);
    seatRef.current?.close();
    setLeft(true);
    setPanel(undefined);
  };

  if (left) {
    return (
      <Notice title="You left this game">
        <p>This window no longer plays the match.</p>
        {launch.return && <ReturnLink href={launch.return} />}
      </Notice>
    );
  }
  if (state?.connection === "gone") {
    return (
      <Notice title={state.gone === "match" ? "This match has ended" : "This seat is no longer valid"} tone="warn">
        <p>
          {state.gone === "match"
            ? "The game server no longer has this match. It may have finished or been closed."
            : "The game server will not take this seat any more. The match may have moved on without it."}
        </p>
        {launch.return ? <ReturnLink href={launch.return} /> : <p className="text-cc-muted">Open the game again from ChainCraft to play.</p>}
      </Notice>
    );
  }

  const logContext: CopyContext = { revisionId: launch.gameVersion, layout: config.layout ? { id: null } : null, serverUrl: server };
  const title = config.display?.name || plainGameName(launch.gameVersion);
  return (
    <main data-play-main className="mx-auto flex w-full flex-col gap-3 px-3 pb-24 pt-3 sm:px-6">
      <header className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <h1 className="truncate text-[length:var(--cc-fs-h2)] font-bold leading-tight">{title}</h1>
          <p className="truncate text-[length:var(--cc-fs-small)] text-cc-muted">You are {player}</p>
        </div>
        <div className="flex items-center gap-2">
          <PlaytestSeam launch={launch} />
          <SeatMenu details={details} onDetails={setDetails} hasRules={!!config.rules} panel={panel} onPanel={setPanel} onLeave={() => setPanel("leave")} />
        </div>
      </header>

      {panel === "leave" && (
        <Panel className="flex flex-col gap-3" data-leave-panel>
          <p className="font-bold">Leave this game?</p>
          <p>You will stop playing from this window. The game goes on without you and this seat may not be open to you again.</p>
          <div className="flex flex-wrap gap-2">
            {launch.return ? (
              <ReturnLink href={launch.return} onClick={leave}>
                Leave and go back
              </ReturnLink>
            ) : (
              <Button onClick={leave}>Leave</Button>
            )}
            <Button variant="outline" onClick={() => setPanel(undefined)}>
              Stay
            </Button>
          </div>
        </Panel>
      )}
      <SeatPanels panel={panel} onPanel={setPanel} rules={config.rules} log={log} logContext={logContext} />

      <SeatTable
        session={session}
        player={player}
        server={server}
        token={launch.token}
        config={config}
        conn={conn}
        details={details}
        returnHref={launch.return}
      />
    </main>
  );
}
