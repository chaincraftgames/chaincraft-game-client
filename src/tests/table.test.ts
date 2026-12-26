import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

import { Board } from "@/components/table/board";
import { MAX_RULES_CHARS, parseConfig } from "@/lib/config";
import { chooseLayout, familyOf, layoutLine, layoutRejection, layoutUrl, parseSeatMessage, playerChoices, seatMessageOrigin, SEAT_MESSAGE } from "@/lib/dev-layout";
import { readPlayerCount } from "@/lib/dev-games";
import { checkLayout, parseLayout } from "@/lib/play/layout";
import { placeTable } from "@/lib/play/place";
import { dropAnswers, dropScope, readDropPreview } from "@/lib/play/piece-drop";
import type { ProjectedState, IssuedPrompt } from "@chaincraftgames/protocol";
import type { QueryOutcome } from "@/lib/play/query";

const CONFIG = { format: "chaincraft-client-config", version: 1 };

describe("rules in the config", () => {
  test("plain text is kept, as written", () => {
    const parsed = parseConfig({ ...CONFIG, rules: "Win by playing cards.\n\nHave fun." });
    expect("config" in parsed && parsed.config.rules).toBe("Win by playing cards.\n\nHave fun.");
  });
  test("a config without rules has none, and nothing is noted", () => {
    const parsed = parseConfig({ ...CONFIG, display: { name: "X" } });
    expect("config" in parsed && parsed.config.rules).toBeUndefined();
    expect("notes" in parsed && parsed.notes).toEqual([]);
  });
  test("rules that are not text, are empty or are too long are left out and noted", () => {
    for (const bad of [3, { a: 1 }, "", "   ", "x".repeat(MAX_RULES_CHARS + 1)]) {
      const parsed = parseConfig({ ...CONFIG, rules: bad });
      expect("config" in parsed && parsed.config.rules).toBeUndefined();
      expect("notes" in parsed && parsed.notes.length).toBe(1);
    }
  });
});

describe("player counts on the test page", () => {
  const spec = (inner: string) => `name: x\nmetadata:\n  playerCount:\n${inner}\n  other: 1\n`;
  test("the spec's playerCount block is read", () => {
    expect(readPlayerCount(spec("    min: 2\n    max: 4"))).toEqual({ min: 2, max: 4 });
    expect(readPlayerCount(spec("    max: 6 # most\n    min: 3"))).toEqual({ min: 3, max: 6 });
  });
  test("a spec with no usable block gives nothing", () => {
    expect(readPlayerCount("name: x\n")).toBeUndefined();
    expect(readPlayerCount(spec("    min: 4\n    max: 2"))).toBeUndefined();
    expect(readPlayerCount(spec("    min: 2"))).toBeUndefined();
  });
  test("only the supported counts are offered; a fixed count offers none", () => {
    expect(playerChoices({ min: 2, max: 4 })).toEqual({ choices: [2, 3, 4] });
    expect(playerChoices({ min: 3, max: 3 })).toEqual({ choices: [3], fixed: 3 });
    expect(playerChoices(undefined)).toEqual({ choices: [2, 3, 4] });
  });
});

describe("one layout per game", () => {
  const examples = { "card-game": "card-game-board.json" };
  test("a saved layout for the game wins, then the example, then automatic", () => {
    expect(chooseLayout({ gameId: "card-game--abc1234", locals: ["card-game--abc1234.json"], examples })).toEqual({ kind: "local", file: "card-game--abc1234.json" });
    expect(chooseLayout({ gameId: "card-game--abc1234", locals: ["card-game.json"], examples })).toEqual({ kind: "local", file: "card-game.json" });
    expect(chooseLayout({ gameId: "card-game--abc1234", locals: ["other.json"], examples })).toEqual({ kind: "example", file: "card-game-board.json" });
    expect(chooseLayout({ gameId: "other--abc1234", locals: [], examples })).toEqual({ kind: "automatic" });
  });
  test("ignoring the saved layout gives the automatic one", () => {
    expect(chooseLayout({ gameId: "card-game--abc1234", locals: ["card-game.json"], examples, ignore: true })).toEqual({ kind: "automatic", ignored: true });
  });
  test("the line and the launch URL name the layout, never a config", () => {
    expect(layoutLine({ kind: "local", file: "a.json" })).toBe("Layout: your saved layout (a.json)");
    expect(layoutLine({ kind: "automatic" })).toBe("Layout: automatic");
    for (const c of [{ kind: "local", file: "a.json" }, { kind: "example", file: "b.json" }, { kind: "automatic" }] as const) expect(layoutLine(c)).not.toMatch(/config/i);
    expect(layoutUrl({ kind: "local", file: "a.json" }, "http://x")).toBe("http://x/api/dev/local-config/a.json");
    expect(layoutUrl({ kind: "example", file: "b.json" }, "http://x")).toBe("http://x/examples/b.json");
    expect(layoutUrl({ kind: "automatic" }, "http://x")).toBeUndefined();
  });
  test("a game id's revision tag is not part of its family", () => {
    expect(familyOf("board-v30--324a883")).toBe("board-v30");
    expect(familyOf("plain")).toBe("plain");
  });
});

describe("seat messages", () => {
  test("only a well-formed seat message is read", () => {
    expect(parseSeatMessage({ type: SEAT_MESSAGE, v: 1, player: "p1", turn: true, over: false })).toBeDefined();
    expect(parseSeatMessage({ type: SEAT_MESSAGE, v: 2, player: "p1", turn: true, over: false })).toBeUndefined();
    expect(parseSeatMessage({ type: "x" })).toBeUndefined();
    expect(parseSeatMessage(null)).toBeUndefined();
  });
  test("the seat page sends one only when framed, only outside production, and only to the origin `return` names", () => {
    expect(seatMessageOrigin("http://localhost:3700/dev", true, "development")).toBe("http://localhost:3700");
    expect(seatMessageOrigin("http://localhost:3700/dev", true, "production")).toBeUndefined();
    expect(seatMessageOrigin("http://localhost:3700/dev", false, "development")).toBeUndefined();
    expect(seatMessageOrigin(undefined, true, "development")).toBeUndefined();
    expect(seatMessageOrigin("not a url", true, "development")).toBeUndefined();
  });
});

const view = (over: Partial<ProjectedState> = {}): ProjectedState => ({
  gameProperties: {},
  gameInventories: {},
  players: {
    p1: { properties: {}, inventories: { field: { structure: "none", pieceIds: [] }, deck: { redacted: "count-only", count: 9 } } },
    p2: { properties: {}, inventories: { field: { structure: "none", pieceIds: [] }, deck: { redacted: "count-only", count: 9 } } },
  },
  gamepieces: {},
  ...over,
});
const layoutWith = (zones: object[]) => parseLayout({ format: "chaincraft-play-layout/1", gameId: "g", regions: zones.map((z, i) => ({ id: `r${i}`, label: `Region ${i}`, zones: [z] })) });

describe("a zone the layout places always shows", () => {
  const layout = layoutWith([{ inventory: "field", owner: "opponent", label: "Field" }, { inventory: "field", owner: "self", label: "Field" }]);
  const html = () =>
    renderToStaticMarkup(createElement(Board, { table: placeTable(view(), "p1", layout!), view: view(), layout, onSelect: () => undefined, portrait: true }));
  test("both empty fields are drawn, each as a dashed drop area with its name", () => {
    const out = html();
    expect(out.match(/data-empty-zone/g)?.length).toBe(2);
    expect(out).toContain("Field");
    expect(out).toContain("border-dashed");
  });
});

describe("the slimEmpty option", () => {
  const zone = { inventory: "field", owner: "self", label: "Field" };
  const draw = (extra: object) => {
    const layout = layoutWith([{ ...zone, ...extra }]);
    return renderToStaticMarkup(createElement(Board, { table: placeTable(view(), "p1", layout!), view: view(), layout, onSelect: () => undefined, portrait: true }));
  };
  test("true and false are accepted, anything else drops the layout", () => {
    expect(layoutWith([{ ...zone, slimEmpty: true }])).not.toBeNull();
    expect(layoutWith([{ ...zone, slimEmpty: false }])).not.toBeNull();
    expect(layoutWith([{ ...zone, slimEmpty: "yes" }])).toBeNull();
  });
  test("an empty zone is one slim bar with its name; without the option it is the card-sized area", () => {
    const slim = draw({ slimEmpty: true });
    expect(slim).toContain("data-slim");
    expect(slim).toContain("data-empty-zone");
    expect(slim).toContain("Field");
    expect(slim).not.toContain("w-[120px]");
    const plain = draw({});
    expect(plain).not.toContain("data-slim");
    expect(plain).toContain("w-[120px]");
  });
});

describe("the pile option", () => {
  const zone = { inventory: "deck", owner: "self", label: "Deck", countOnly: "backs" };
  test("stack and fan are accepted, anything else drops the layout", () => {
    expect(layoutWith([{ ...zone, pile: "stack" }])).not.toBeNull();
    expect(layoutWith([{ ...zone, pile: "fan" }])).not.toBeNull();
    expect(layoutWith([{ ...zone, pile: "heap" }])).toBeNull();
  });
  const draw = (extra: object) => {
    const layout = layoutWith([{ ...zone, ...extra }]);
    return renderToStaticMarkup(createElement(Board, { table: placeTable(view(), "p1", layout!), view: view(), layout, onSelect: () => undefined, portrait: true }));
  };
  test("a stack is one tight pile with its count; a fan stays a row of backs", () => {
    const stack = draw({ pile: "stack" });
    expect(stack).toContain('data-stack="9"');
    expect(stack.match(/aria-hidden="true"/g)?.length).toBe(4); // the top and three behind it, not nine
    const fan = draw({ pile: "fan" });
    expect(fan).not.toContain("data-stack");
    expect(fan.match(/aria-hidden="true"/g)?.length).toBe(9);
  });
  test("with no choice, a zone is never taken for a draw pile by its name (it stays a row of backs)", () => {
    const plain = draw({});
    expect(plain).not.toContain("data-stack");
    expect(plain.match(/aria-hidden="true"/g)?.length).toBe(9);
  });
});

describe("a card dragged on a table with no layout", () => {
  const v = view({ gamepieces: { a: { typeId: "c", ownerId: "p1", properties: {}, faceUp: true, exhausted: false }, b: { typeId: "c", ownerId: "p2", properties: {}, faceUp: true, exhausted: false } } });
  const pick = (options: unknown[], kind = "gamepiece-select"): IssuedPrompt => ({ kind: "player-input", awaiting: "p1", promptId: 7, input: { id: "card", type: { kind } }, options }) as unknown as IssuedPrompt;
  test("only this seat's own piece choice lifts cards", () => {
    expect(dropScope(v, "p1", pick(["a"]))?.offered.has("a")).toBe(true);
    expect(dropScope(v, "p2", pick(["a"]))).toBeUndefined();
    expect(dropScope(v, "p1", pick(["a"], "number"))).toBeUndefined();
    expect(dropScope(v, "p1", pick(["zz"]))).toBeUndefined();
  });
  test("the engine's answer decides what is lit: a list of pieces, the strip, or nothing", () => {
    const next = (options: unknown[], kind = "gamepiece-select") =>
      ({ ok: true as const, results: [{ kind: "next" as const, input: { id: "t", type: { kind } }, options }] }) as unknown as QueryOutcome;
    expect(readDropPreview(v, next(["b"]))).toMatchObject({ kind: "pieces" });
    expect(readDropPreview(v, { ok: true, results: [{ kind: "complete" }] })).toEqual({ kind: "confirm" });
    expect(readDropPreview(v, next(["b"], "number"))).toBeUndefined();
    expect(readDropPreview(v, next(["nope"]))).toBeUndefined();
    expect(readDropPreview(v, { ok: false, code: "unreachable" })).toBeUndefined();
  });
  test("a drop sends one frame on what was lit, and nothing anywhere else", () => {
    const pieces = readDropPreview(v, { ok: true, results: [{ kind: "next", input: { id: "t", type: { kind: "gamepiece-select", inventory: "hand" } }, options: ["b"] }] });
    expect(dropAnswers(pieces, "a", { confirm: false, piece: "b" })).toEqual(["a", "b"]);
    expect(dropAnswers(pieces, "a", { confirm: false, piece: "a" })).toBeUndefined();
    expect(dropAnswers(pieces, "a", { confirm: true })).toBeUndefined();
    const strip = readDropPreview(v, { ok: true, results: [{ kind: "complete" }] });
    expect(dropAnswers(strip, "a", { confirm: true })).toEqual(["a"]);
    expect(dropAnswers(strip, "a", { confirm: false, piece: "b" })).toBeUndefined();
    expect(dropAnswers(undefined, "a", { confirm: true })).toBeUndefined();
  });
});

describe("a layout that is thrown away is not reported as in use", () => {
  const LOADED = { status: "loaded" as const, notes: [] as string[] };
  test("the line says the layout was not used, and why, instead of naming it as in use", () => {
    const line = layoutLine({ kind: "example", file: "go-fish-board.json" }, "The config's layout is not valid and was left out (it has no \"gameId\").");
    expect(line).toContain("was NOT used");
    expect(line).toContain("no \"gameId\"");
    expect(line).toContain("automatic table");
    expect(layoutLine({ kind: "local", file: "a.json" }, "x")).toContain("your saved layout (a.json) was NOT used");
    expect(layoutLine({ kind: "automatic" }, "ignored")).toBe("Layout: automatic");
  });
  test("layoutRejection: in use, none chosen, rejected, or unusable", () => {
    expect(layoutRejection({ ...LOADED, config: { layout: { format: "chaincraft-play-layout/1", gameId: "g", regions: [] } } })).toBeUndefined();
    expect(layoutRejection({ status: "none", reason: "no-url", notes: [] })).toBeUndefined();
    expect(layoutRejection({ ...LOADED, config: {}, notes: ["The config's layout is not valid and was left out (it has no \"gameId\")."] })).toContain("no \"gameId\"");
    expect(layoutRejection({ ...LOADED, config: {} })).toBe("The config has no layout part.");
    expect(layoutRejection({ status: "none", reason: "unavailable", notes: ["The config answered 404; an automatic table is used."] })).toContain("404");
  });
  test("parseConfig names the reason a layout is dropped, and checkLayout agrees with parseLayout", () => {
    const bad = { format: "chaincraft-play-layout/1", regions: [] };
    const parsed = parseConfig({ format: "chaincraft-client-config", version: 1, layout: bad });
    expect("config" in parsed && parsed.config.layout).toBeUndefined();
    expect("notes" in parsed && parsed.notes[0]).toContain('no "gameId"');
    expect(checkLayout(bad)).toEqual({ ok: false, reason: 'it has no "gameId" (a non-empty string)' });
    expect(parseLayout(bad)).toBeNull();
    const good = { format: "chaincraft-play-layout/1", gameId: "g", regions: [] };
    expect(checkLayout(good).ok).toBe(true);
    expect(parseLayout(good)).toBe(good as never);
  });
  test("every example config that ships with the client is accepted whole; the board example's layout is used", () => {
    const dir = path.join(process.cwd(), "public", "examples");
    for (const file of ["go-fish-board.json", "go-fish-readable.json"]) {
      const parsed = parseConfig(JSON.parse(readFileSync(path.join(dir, file), "utf8")));
      expect("config" in parsed, file).toBe(true);
      expect("notes" in parsed && parsed.notes, file).toEqual([]);
    }
    const board = parseConfig(JSON.parse(readFileSync(path.join(dir, "go-fish-board.json"), "utf8")));
    expect("config" in board && board.config.layout?.gameId).toBe("go-fish");
  });
});
