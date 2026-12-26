import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { Board } from "@/components/table/board";
import { GenericTableView } from "@/components/table/generic-table";
import { StripSlotProvider } from "@/components/table/strip-slot";
import { parseLaunch } from "@chaincraftgames/client-launch";

import { clearMatch, DEV_MATCH_KEY, launchUrlFor, loadMatch, saveMatch, type DevMatch, type DevStorage } from "@/lib/dev-match";
import { keepToken, readStoredToken, tokenKey } from "@/lib/launch";
import { choicesPlaceKey, choicesZoneKey } from "@/lib/play/choices-zone";
import { followStep, holdersKey, holdsTurn, turnsOf } from "@/lib/play/follow";
import { addEntry, createLog } from "@/lib/play/log";
import { copyLog, logLines } from "@/lib/play/log-lines";
import { buildGenericTable } from "@/lib/play/generic-table";
import { parseLayout } from "@/lib/play/layout";
import { placeTable } from "@/lib/play/place";
import { propertiesOf, selectedName } from "@/lib/play/properties";
import { redactString, REDACTED } from "@/lib/play/redact";
import type { IssuedPrompt, ProjectedState } from "@chaincraftgames/protocol";
import type { SeatState } from "@/lib/play/transport";

// ---------------------------------------------------------------------------
// A small seat view: p1 holds a readable hand, p2's hand is hidden from p1; both have a field and a count-only deck.
// ---------------------------------------------------------------------------

const piece = (name: string, props: Record<string, unknown> = {}) => ({ typeId: "card", ownerId: "p1", faceUp: true, exhausted: false, properties: { name, ...props } });

const view = (over: Partial<ProjectedState> = {}): ProjectedState => ({
  gameProperties: {},
  gameInventories: {},
  players: {
    p1: {
      properties: {},
      inventories: {
        hand: { structure: "none", pieceIds: ["c1", "c2"] },
        field: { structure: "none", pieceIds: [] },
        deck: { redacted: "count-only", count: 9 },
      },
    },
    p2: {
      properties: {},
      inventories: { hand: { redacted: "count-only", count: 4 }, field: { structure: "none", pieceIds: [] }, deck: { redacted: "count-only", count: 9 } },
    },
  },
  gamepieces: { c1: piece("Ash", { attack: 3, cost: 2, uid: "u-77" }), c2: piece("Bog") },
  ...over,
});

const layoutWith = (zones: object[], extra: object = {}) =>
  parseLayout({ format: "chaincraft-play-layout/1", gameId: "g", regions: zones.map((z, i) => ({ id: `r${i}`, label: `Region ${i}`, zones: [z] })), ...extra });

const HAND = { inventory: "hand", owner: "self", label: "Hand" };
const FIELD = { inventory: "field", owner: "self", label: "Field" };
const THEIRS = { inventory: "hand", owner: "opponent", label: "Their hand" };

// ---------------------------------------------------------------------------
// Part 2: where the choices go
// ---------------------------------------------------------------------------

describe("which cell holds the seat's choices", () => {
  test("by default, this seat's own hand: a zone it can read that the other seat's copy hides", () => {
    const layout = layoutWith([FIELD, HAND, THEIRS])!;
    const table = placeTable(view(), "p1", layout);
    const key = choicesZoneKey(table, view(), "p1", layout);
    expect(table.regions.flatMap((r) => (r.kind === "zones" ? r.zones : [])).find((z) => z.key === key)?.inventory).toBe("hand");
  });

  test("a layout may name another zone of this seat", () => {
    const layout = layoutWith([FIELD, HAND], { choicesZone: "field" })!;
    const table = placeTable(view(), "p1", layout);
    const key = choicesZoneKey(table, view(), "p1", layout);
    expect(table.regions.flatMap((r) => (r.kind === "zones" ? r.zones : [])).find((z) => z.key === key)?.inventory).toBe("field");
  });

  test("a layout that names a zone the seat has places nothing there (the bottom bar stays)", () => {
    const layout = layoutWith([FIELD, HAND], { choicesZone: "graveyard" })!;
    expect(choicesZoneKey(placeTable(view(), "p1", layout), view(), "p1", layout)).toBeUndefined();
  });

  test("a game with no hand has no cell for them: the bottom bar", () => {
    const open = view({ players: { p1: { properties: {}, inventories: { field: { structure: "none", pieceIds: [] } } }, p2: { properties: {}, inventories: { field: { structure: "none", pieceIds: [] } } } } });
    const layout = layoutWith([FIELD, { inventory: "field", owner: "opponent", label: "Their field" }])!;
    expect(choicesZoneKey(placeTable(open, "p1", layout), open, "p1", layout)).toBeUndefined();
  });

  test("this seat's own deck (a count) is not a hand", () => {
    const layout = layoutWith([{ inventory: "deck", owner: "self", label: "Deck" }, FIELD])!;
    expect(choicesZoneKey(placeTable(view(), "p1", layout), view(), "p1", layout)).toBeUndefined();
  });

  test("a layout choicesZone must be text; anything else drops the layout", () => {
    expect(layoutWith([HAND], { choicesZone: 3 })).toBeNull();
    expect(layoutWith([HAND], { choicesZone: "hand" })).not.toBeNull();
  });

  test("the readable table: the seat's own hand place, or the place of the inventory a layout names", () => {
    const table = buildGenericTable({ view: view(), seat: "p1" });
    const key = choicesPlaceKey(table);
    const mine = table.players.find((p) => p.self)!;
    expect(mine.places.find((pl) => pl.key === key)?.inventory).toBe("hand");
    const named = choicesPlaceKey(table, "deck");
    expect(mine.places.find((pl) => pl.key === named)?.inventory).toBe("deck");
  });
});

describe("the hand cell draws the slot, and only the hand cell", () => {
  const draw = (layout: ReturnType<typeof layoutWith>, seat = "p1") =>
    renderToStaticMarkup(
      createElement(StripSlotProvider, null, createElement(Board, { table: placeTable(view(), seat, layout!), view: view(), layout, onSelect: () => undefined, portrait: true, seat })),
    );

  test("one slot, inside the seat's own hand panel, after its cards", () => {
    const html = draw(layoutWith([THEIRS, HAND, FIELD]));
    expect(html.match(/data-strip-slot/g)?.length).toBe(1);
    const panels = html.split("data-slot=\"region\"").slice(1);
    const withSlot = panels.filter((p) => p.includes("data-strip-slot"));
    expect(withSlot.length).toBe(1);
    // Region 1 is the layout's hand; Region 0 is the other seat's hand.
    expect(withSlot[0]).toContain("Region 1");
    expect(withSlot[0]).not.toContain("Region 0");
    expect(withSlot[0].indexOf("data-strip-slot")).toBeGreaterThan(withSlot[0].indexOf("Bog"));
  });

  test("the layout's own zone takes the slot instead", () => {
    const html = draw(layoutWith([HAND, FIELD], { choicesZone: "field" }));
    const withSlot = html.split("data-slot=\"region\"").slice(1).filter((p) => p.includes("data-strip-slot"));
    expect(withSlot.length).toBe(1);
    expect(withSlot[0]).toContain("Region 1");
    expect(withSlot[0]).not.toContain("Region 0");
  });

  test("no hand, no slot", () => {
    expect(draw(layoutWith([FIELD, THEIRS]), "p1")).not.toContain("data-strip-slot");
  });

  test("the readable table puts it in the seat's own hand place", () => {
    const table = buildGenericTable({ view: view(), seat: "p1" });
    const html = renderToStaticMarkup(createElement(StripSlotProvider, null, createElement(GenericTableView, { table, view: view(), onSelect: () => undefined })));
    expect(html.match(/data-strip-slot/g)?.length).toBe(1);
    const mine = html.slice(html.indexOf('data-self="true"'));
    expect(mine).toContain("data-strip-slot");
    expect(html.slice(0, html.indexOf('data-self="true"'))).not.toContain("data-strip-slot");
  });

  test("outside a provider (the bottom bar) no slot is drawn", () => {
    const layout = layoutWith([HAND])!;
    const html = renderToStaticMarkup(createElement(Board, { table: placeTable(view(), "p1", layout), view: view(), layout, onSelect: () => undefined, portrait: true, seat: "p1" }));
    expect(html).not.toContain("data-strip-slot");
  });
});

// ---------------------------------------------------------------------------
// Part 1: seat switching and follow the turn
// ---------------------------------------------------------------------------

const prompt = (awaiting: string): IssuedPrompt => ({ awaiting, input: { id: "x", kind: "action-select" } }) as unknown as IssuedPrompt;
const seatState = (awaiting?: string, over = false): Pick<SeatState, "prompt" | "outcome"> =>
  ({ prompt: awaiting ? prompt(awaiting) : undefined, outcome: over ? { reason: "done" } : undefined }) as Pick<SeatState, "prompt" | "outcome">;

describe("who holds a turn", () => {
  test("a seat holds a turn while the server asks it and the match is on", () => {
    expect(holdsTurn(seatState("p1"), "p1")).toBe(true);
    expect(holdsTurn(seatState("p2"), "p1")).toBe(false);
    expect(holdsTurn(seatState("p1", true), "p1")).toBe(false);
    expect(holdsTurn(undefined, "p1")).toBe(false);
    expect(holdsTurn(seatState(), "p1")).toBe(false);
  });
  test("a key that changes only when the holders do", () => {
    const a = turnsOf({ p1: seatState("p1"), p2: seatState("p1") });
    const b = turnsOf({ p1: seatState("p1"), p2: seatState("p1") });
    expect(holdersKey(a)).toBe(holdersKey(b));
    expect(holdersKey(a)).toBe("p1");
    expect(holdersKey(turnsOf({ p1: seatState("p2"), p2: seatState("p2") }))).toBe("p2");
    expect(holdersKey(turnsOf({ p1: seatState(), p2: seatState() }))).toBe("");
  });
});

describe("follow the turn", () => {
  test("goes to the one seat that holds a turn", () => {
    expect(followStep({ shown: "p1", turns: { p1: false, p2: true }, busy: false })).toEqual({ to: "p2", wait: false });
  });
  test("never leaves a seat that holds a prompt", () => {
    expect(followStep({ shown: "p1", turns: { p1: true, p2: true }, busy: false })).toEqual({ wait: false });
    expect(followStep({ shown: "p1", turns: { p1: true, p2: false }, busy: false })).toEqual({ wait: false });
  });
  test("does not guess when several other seats hold a prompt, or none does", () => {
    expect(followStep({ shown: "p1", turns: { p1: false, p2: true, p3: true }, busy: false })).toEqual({ wait: false });
    expect(followStep({ shown: "p1", turns: { p1: false, p2: false }, busy: false })).toEqual({ wait: false });
  });
  test("waits while the shown seat is part-way through a move, then goes when it is done or cancelled", () => {
    const turns = { p1: false, p2: true };
    expect(followStep({ shown: "p1", turns, busy: true })).toEqual({ wait: true });
    expect(followStep({ shown: "p1", turns, busy: false })).toEqual({ to: "p2", wait: false });
  });
  test("a busy seat with nothing to wait for does not hold the page", () => {
    expect(followStep({ shown: "p1", turns: { p1: false, p2: false }, busy: true })).toEqual({ wait: false });
  });
});

// ---------------------------------------------------------------------------
// Tokens: one authorized connection per seat, kept for a refresh, redacted, and isolated from the one-seat page
// ---------------------------------------------------------------------------

const memory = (): DevStorage & { all: Map<string, string> } => {
  const all = new Map<string, string>();
  return { all, getItem: (k) => all.get(k) ?? null, setItem: (k, v) => void all.set(k, v), removeItem: (k) => void all.delete(k) };
};

const match = (): DevMatch => ({
  server: "http://127.0.0.1:3790",
  session: "abc12",
  gameId: "go-fish--3eee388",
  layout: "Layout: automatic",
  seats: [
    { player: "p1", token: "seat-one-secret-AAAA1111" },
    { player: "p2", token: "seat-two-secret-BBBB2222" },
    { player: "p3", token: "seat-three-secret-CCCC3333" },
  ],
});

describe("the test page's seats", () => {
  test("a refresh keeps the match and every seat", () => {
    const storage = memory();
    saveMatch(storage, match());
    expect(loadMatch(storage)).toEqual(match());
  });

  test("a new match clears the old tokens", () => {
    const storage = memory();
    saveMatch(storage, match());
    clearMatch(storage);
    expect(storage.all.has(DEV_MATCH_KEY)).toBe(false);
    expect(loadMatch(storage)).toBeUndefined();
  });

  test("a damaged or foreign entry is ignored, not trusted", () => {
    const storage = memory();
    storage.setItem(DEV_MATCH_KEY, "{not json");
    expect(loadMatch(storage)).toBeUndefined();
    storage.setItem(DEV_MATCH_KEY, JSON.stringify({ server: "x", session: "s", gameId: "g", layout: "", seats: [{ player: "p1" }] }));
    expect(loadMatch(storage)).toBeUndefined();
  });

  test("every seat's token is redacted from any report or log text, once stored or loaded", () => {
    saveMatch(memory(), match());
    for (const seat of match().seats) {
      expect(redactString(`seat ${seat.player} sent ${seat.token} to the server`)).toBe(`seat ${seat.player} sent ${REDACTED} to the server`);
    }
  });

  test("a match loaded after a refresh is redacted too", () => {
    const storage = memory();
    storage.setItem(DEV_MATCH_KEY, JSON.stringify({ ...match(), seats: [{ player: "p9", token: "refreshed-secret-ZZZZ9999" }] }));
    loadMatch(storage);
    expect(redactString("token refreshed-secret-ZZZZ9999 end")).toBe(`token ${REDACTED} end`);
  });
});

describe("reports and logs for every seat", () => {
  test("no seat's token appears in any seat's log, its lines or its copied report", () => {
    saveMatch(memory(), match());
    for (const viewing of match().seats) {
      const log = createLog({ matchId: "abc12", seat: viewing.player, gameId: "go-fish--3eee388" });
      // A message that carries every seat's token (a socket address, an error echo), the way a failure could.
      const leaky = match().seats.map((s) => `ws://127.0.0.1:3790/sessions/abc12/ws?playerId=${s.player}&playerToken=${s.token}`).join(" and ");
      addEntry(log, "error", { message: leaky });
      addEntry(log, "socket", { note: match().seats.map((s) => s.token).join(",") });
      const copied = copyLog(log, { serverUrl: "http://127.0.0.1:3790", note: match().seats[2].token });
      const lines = logLines(log, true)
        .map((l) => l.text)
        .join("\n");
      for (const s of match().seats) {
        expect(copied).not.toContain(s.token);
        expect(lines).not.toContain(s.token);
        expect(JSON.stringify(log.entries)).not.toContain(s.token);
      }
    }
  });
});

describe("a launch opened from the test page", () => {
  test("the test page's tokens are not under the one-seat page's keys", () => {
    const storage = memory();
    saveMatch(storage, match());
    for (const seat of match().seats) expect(readStoredToken(storage, "abc12", seat.player)).toBeUndefined();
    expect([...storage.all.keys()].filter((k) => k.startsWith("chaincraft.client.seat:"))).toEqual([]);
  });

  test("a launch link carries only its own seat's token, in the fragment, and the other seats nowhere", () => {
    const m = match();
    const url = launchUrlFor("http://localhost:3700", m, m.seats[1]);
    const [beforeHash, hash] = url.split("#");
    expect(hash).toBe(`token=${encodeURIComponent(m.seats[1].token)}`);
    expect(beforeHash).not.toContain("secret");
    expect(url).not.toContain(m.seats[0].token);
    expect(url).not.toContain(m.seats[2].token);
    expect(beforeHash).not.toContain("return=");
  });

  test("the framed link names the test page as `return`, so the frame can report whose turn it is", () => {
    const m = match();
    const url = launchUrlFor("http://localhost:3700", m, m.seats[0], { returnTo: "http://localhost:3700/dev" });
    expect(new URL(url).searchParams.get("return")).toBe("http://localhost:3700/dev");
  });

  test("the launch link is a normal v1 launch: /play reads it, takes the token from the fragment, and a refresh keeps only that seat", () => {
    const m = match();
    const url = new URL(launchUrlFor("http://localhost:3700", m, m.seats[1]));
    const parsed = parseLaunch(url.search, url.hash);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.launch).toMatchObject({ v: 1, mode: "playtest", session: "abc12", player: "p2", gameVersion: "go-fish--3eee388", token: m.seats[1].token });
    // The one-seat page keeps the token of that seat only (a new tab's own storage, empty at the start).
    const tab = memory();
    keepToken(tab, parsed.launch.session, parsed.launch.player, parsed.launch.token);
    expect([...tab.all.keys()]).toEqual([tokenKey("abc12", "p2")]);
    expect(readStoredToken(tab, "abc12", "p1")).toBeUndefined();
    expect(readStoredToken(tab, "abc12", "p3")).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Part 3: Properties
// ---------------------------------------------------------------------------

describe("Properties of the selected piece", () => {
  const ctx = { layout: null, display: null };
  test("nothing selected says nothing", () => {
    expect(propertiesOf(view(), undefined, ctx)).toBeUndefined();
    expect(propertiesOf(undefined, "c1", ctx)).toBeUndefined();
  });

  test("without a name property a piece is called by its id; with one, by that property", () => {
    expect(propertiesOf(view(), "c1", ctx)!.name).toBe("c1");
    expect(propertiesOf(view(), "c1", { layout: null, display: { pieceTypes: { card: { nameProperty: "name" } } } })!.name).toBe("Ash");
  });

  test("the name and the values from this seat's own view", () => {
    const p = propertiesOf(view(), "c1", { layout: null, display: { pieceTypes: { card: { nameProperty: "name" } } } })!;
    expect(p.name).toBe("Ash");
    expect(p.lines).toContain("Attack 3");
    expect(p.lines).toContain("Cost 2");
    expect(p.technical).toEqual([]);
  });

  test("a piece the view does not hold is a hidden card with no values", () => {
    const p = propertiesOf(view(), "gone", ctx)!;
    expect(p).toEqual({ name: "Hidden card", lines: [], technical: [] });
  });

  test("with Details on, the technical values and the piece's id and type appear too", () => {
    const off = propertiesOf(view(), "c1", ctx)!;
    const on = propertiesOf(view(), "c1", { layout: null, display: { details: true } })!;
    expect(on.lines.length).toBeGreaterThanOrEqual(off.lines.length);
    expect(on.technical).toEqual(["Id c1", "Type card"]);
  });

  test("the name follows the layout's title when there is one", () => {
    const layout = layoutWith([HAND], { pieceTitle: { card: "name" } })!;
    expect(selectedName(view(), "c1", { layout })).toBe("Ash");
  });

  test("another seat's view of the same piece shows only what that view holds", () => {
    const theirs = view({ gamepieces: { c1: { typeId: "card", ownerId: "p1", faceUp: false, exhausted: false, properties: {} } } });
    expect(propertiesOf(theirs, "c1", ctx)).toEqual({ name: "Hidden card", lines: [], technical: [] });
  });
});
