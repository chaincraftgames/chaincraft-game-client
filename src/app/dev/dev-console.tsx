"use client";

// The test page: makes a match on a LOCAL game server, joins every seat, and shows ONE seat's table at a time, as that player sees it.
// One page, one table, one scrolling surface (src/components/play/playtest-table.tsx): every seat stays connected in the background and the
// seat switcher (or "Follow the turn") changes whose view is drawn. No frames are used in normal play; the contract check under Advanced
// opens a seat through the normal launch URL (client launch contract v1, always playtest), in a new tab or framed, so that path stays testable.
// The seat tokens are kept in this tab's sessionStorage under the test page's own key (src/lib/dev-match.ts) and added to the redaction list;
// they appear in a launch URL only for that contract check, for a local server. This page does not exist in a production build.

import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Panel } from "@/components/kit/panel";
import { PlaytestTable } from "@/components/play/playtest-table";
import { loadConfig } from "@/lib/config";
import { chooseLayout, layoutLine, layoutRejection, layoutUrl, parseSeatMessage, playerChoices } from "@/lib/dev-layout";
import { clearMatch, launchUrlFor, loadMatch, saveMatch, type DevMatch, type DevSeat } from "@/lib/dev-match";
import { windowStorage } from "@/lib/launch";
import { createSession, joinSession, listGames } from "@/lib/play/transport";

const input = "min-h-11 w-full min-w-0 max-w-full border-2 border-cc-ink bg-cc-bg px-3 font-normal text-cc-ink";

export function DevConsole() {
  const [server, setServer] = useState("http://127.0.0.1:3790");
  const [games, setGames] = useState<string[]>([]);
  const [gameId, setGameId] = useState("");
  const [players, setPlayers] = useState<{ min: number; max: number }>();
  const [seatCount, setSeatCount] = useState(2);
  const [locals, setLocals] = useState<string[]>([]);
  const [examples, setExamples] = useState<Record<string, string>>({});
  const [ignoreSaved, setIgnoreSaved] = useState(false);
  const [match, setMatch] = useState<DevMatch>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  // Once a match is running the setup folds away behind the toolbar's "New match" button (the controls stay in the page, only hidden).
  const [setupOpen, setSetupOpen] = useState(false);
  // The seat on screen (the table follows the turn on its own unless the person turns that off, playtest-table.tsx).
  const [shown, setShown] = useState("");
  // The contract check: this seat's own /play page in a frame, and what the frame last reported.
  const [framed, setFramed] = useState(false);
  const [frameSaid, setFrameSaid] = useState<string>();

  async function load(from = server) {
    setError(undefined);
    try {
      const found = await listGames(from);
      setGames(found);
      setGameId((cur) => (found.includes(cur) ? cur : (found[0] ?? "")));
    } catch (e) {
      setError(`Could not reach the game server: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // The game list loads when the page opens (and again from Advanced after the server address changes). A match this tab already holds
  // (a refresh) comes back with every seat: the seats reconnect with the tokens this tab kept.
  useEffect(() => {
    const kept = loadMatch(windowStorage());
    void load(kept?.server);
    if (kept) {
      setMatch(kept);
      setShown(kept.seats[0].player);
      setServer(kept.server);
    }
    // Saved layouts kept in this checkout's .dev/configs (private, never committed), and the example layouts that ship with the client.
    fetch("/api/dev/local-configs")
      .then((r) => (r.ok ? r.json() : { configs: [] }))
      .then((j: { configs?: string[] }) => setLocals(Array.isArray(j.configs) ? j.configs : []))
      .catch(() => setLocals([]));
    fetch("/examples/index.json")
      .then((r) => (r.ok ? r.json() : {}))
      .then((j: { layouts?: Record<string, string> }) => setExamples(j.layouts && typeof j.layouts === "object" ? j.layouts : {}))
      .catch(() => setExamples({}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Only the player counts the chosen game supports are offered; a game with a fixed count has nothing to choose.
  useEffect(() => {
    setPlayers(undefined);
    if (!gameId) return;
    let current = true;
    fetch(`/api/dev/game-players?game=${encodeURIComponent(gameId)}`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((j: { players?: { min: number; max: number } }) => current && setPlayers(j.players))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [gameId]);
  const counts = useMemo(() => playerChoices(players), [players]);
  useEffect(() => {
    setSeatCount((cur) => (counts.choices.includes(cur) ? cur : counts.choices[0]));
  }, [counts]);

  const choice = useMemo(() => chooseLayout({ gameId, locals, examples, ignore: ignoreSaved }), [gameId, locals, examples, ignoreSaved]);

  // The layout line must not name a layout the client then throws away: the chosen config is loaded the way the table will load it, and
  // when its layout is not used the line says so and why.
  const [rejected, setRejected] = useState<string>();
  useEffect(() => {
    setRejected(undefined);
    const url = layoutUrl(choice, window.location.origin);
    if (!url) return;
    let live = true;
    void loadConfig(url).then((outcome) => live && setRejected(layoutRejection(outcome)));
    return () => {
      live = false;
    };
  }, [choice]);

  async function start() {
    if (!gameId) return;
    setBusy(true);
    setError(undefined);
    try {
      const made = await createSession(gameId, server);
      const seats: DevSeat[] = [];
      for (let i = 0; i < seatCount; i++) {
        const player = `p${i + 1}`;
        const joined = await joinSession(made.sessionId, made.joinCode, player, server);
        seats.push({ player, token: joined.token });
      }
      // A new match forgets the old one's tokens (this tab's storage and the page's memory), then keeps the new ones.
      clearMatch(windowStorage());
      const next: DevMatch = { server, session: made.sessionId, gameId, config: layoutUrl(choice, window.location.origin), layout: layoutLine(choice, rejected), seats };
      saveMatch(windowStorage(), next);
      setFramed(false);
      setFrameSaid(undefined);
      setShown(seats[0].player);
      setMatch(next);
      setSetupOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function forget() {
    clearMatch(windowStorage());
    setMatch(undefined);
    setFramed(false);
  }

  // The framed contract check only: the frame's page says whose turn it is (src/lib/dev-layout.ts); nothing else is read from it.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      const msg = parseSeatMessage(e.data);
      if (msg) setFrameSaid(`${msg.player}: ${msg.over ? "match over" : msg.turn ? "to move" : "waiting"}`);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const shownSeat = match?.seats.find((s) => s.player === shown);
  // Standalone: a new tab with no opener (so it starts with no storage of this page's) and no `return`; it holds only the one seat's token.
  const openStandalone = () => {
    if (match && shownSeat) window.open(launchUrlFor(window.location.origin, match, shownSeat), "_blank", "noopener,noreferrer");
  };
  // Framed: `return` names this page, so the frame can post its turn back.
  const framedUrl = match && shownSeat ? launchUrlFor(window.location.origin, match, shownSeat, { returnTo: `${window.location.origin}/dev` }) : undefined;

  // The setup (game, players, Start) and the technical text under Advanced. With no match they sit in one panel; with a match running the
  // panel is folded away (still mounted, so the data-dev-* hooks stay) until "New match", and Advanced moves below the table.
  const folded = !!match && !setupOpen;
  const advanced = (
    <details data-dev-advanced>
      <summary className="cursor-pointer font-bold">Advanced</summary>
      <div className="mt-2 flex flex-col gap-3">
        {match && (
          <p className="text-[length:var(--cc-fs-small)] text-cc-muted" data-dev-match-info>
            Match {match.session} · you are viewing {shown || match.seats[0].player} · {match.layout}
          </p>
        )}
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="size-5" checked={ignoreSaved} onChange={(e) => setIgnoreSaved(e.target.checked)} data-dev-ignore-layout />
          Ignore saved layout
        </label>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-0 max-w-full flex-1 flex-col gap-1 sm:w-72 sm:flex-none">
            Game server address
            <input className={input} value={server} onChange={(e) => setServer(e.target.value.trim())} data-dev-server />
          </label>
          <Button variant="outline" onClick={() => void load()} data-dev-load>
            Load games
          </Button>
        </div>
        <div className="flex flex-col gap-2 border-t-2 border-cc-line pt-3" data-dev-contract>
          <p className="font-bold">Check the launch link</p>
          <p className="text-[length:var(--cc-fs-small)] text-cc-muted">
            Opens the seat on screen through its normal launch URL, as ChainCraft would: top level in a new tab (it starts with only that seat), or framed here.
            This page keeps its own connection for the seat as well.
          </p>
          {match && shownSeat ? (
            <div className="flex flex-wrap items-center gap-3">
              {/* A button, not a link: the launch URL (it holds this seat's token) is built when pressed, so it is never sitting in the page. */}
              <Button variant="outline" onClick={openStandalone} data-dev-open={shown}>
                Open {shown} by launch link
              </Button>
              <Button variant="outline" onClick={() => setFramed((f) => !f)} data-dev-frame-toggle>
                {framed ? "Hide framed seat" : `Show ${shown} framed`}
              </Button>
            </div>
          ) : (
            <p className="text-[length:var(--cc-fs-small)] text-cc-muted">Start a match first.</p>
          )}
          {framed && framedUrl && (
            <div className="flex flex-col gap-1">
              <iframe key={framedUrl} title={`Seat ${shown} framed`} src={framedUrl} className="h-[70vh] min-h-[480px] w-full border-2 border-cc-ink bg-cc-surface" data-dev-frame={shown} />
              <p className="text-[length:var(--cc-fs-small)] text-cc-muted" data-dev-frame-said>
                The frame reports: {frameSaid ?? "nothing yet"}
              </p>
            </div>
          )}
        </div>
      </div>
    </details>
  );

  return (
    <main className="mx-auto flex w-full flex-col gap-3 px-4 py-4 sm:px-6">
      {!match && (
        <>
          <h1 className="text-[length:var(--cc-fs-h1)] font-bold leading-tight">Start a test match</h1>
          <p className="text-cc-muted">This is a test tool, not a finished game: pick any game on your local server and play every seat yourself to see how it feels.</p>
        </>
      )}
      <Panel className="flex flex-col gap-3" hidden={folded} data-dev-setup>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-0 max-w-full flex-1 flex-col gap-1 sm:flex-none">
            Game
            <select className={input} value={gameId} onChange={(e) => setGameId(e.target.value)} data-dev-game>
              {games.length === 0 && <option value="">(no games found)</option>}
              {games.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </label>
          {counts.fixed === undefined && (
            <label className="flex flex-col gap-1">
              Players
              <select className={input} value={seatCount} onChange={(e) => setSeatCount(Number(e.target.value))} data-dev-players>
                {counts.choices.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Button onClick={start} disabled={busy || !gameId} data-dev-start>
            Start a match
          </Button>
        </div>
        <p className="text-[length:var(--cc-fs-small)] text-cc-muted" data-dev-layout-line>
          {layoutLine(choice, rejected)}
        </p>
        {!folded && advanced}
      </Panel>
      {error && (
        <p role="alert" className="text-cc-warn-text">
          {error}
        </p>
      )}

      {match && (
        <PlaytestTable match={match} shown={shown || match.seats[0].player} onShown={setShown} onForget={forget} onNewMatch={() => setSetupOpen((o) => !o)} />
      )}
      {folded && advanced}
    </main>
  );
}
