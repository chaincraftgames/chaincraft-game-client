import { describe, expect, test } from "bun:test";

import { parseConfig } from "@/lib/config";
import { buildGenericTable, outProperty, pieceLines, pieceName, type GameDisplay } from "@/lib/play/generic-table";
import { nameOf, nameProperty } from "@/lib/play/piece-name";
import { hiddenByConfig, isPlainValue, plainText } from "@/lib/play/technical";
import type { ProjectedState } from "@chaincraftgames/protocol";

describe("piece names come from the config, never from a property's name", () => {
  const piece = { typeId: "card", properties: { name: "Ace", heroName: "Hero", title: "Queen", rank: 4 } };
  test("with no config entry a piece has no name, whatever its properties are called", () => {
    expect(nameProperty("card")).toBeUndefined();
    expect(nameOf(piece)).toBeUndefined();
    expect(pieceName("c9", piece)).toBe("c9");
    expect(pieceName("c9", { typeId: "card", properties: { cardName: "Ace" } })).toBe("c9");
  });
  test("the display part's nameProperty names the pieces of that type", () => {
    const display: GameDisplay = { pieceTypes: { card: { nameProperty: "title" } } };
    expect(pieceName("c9", piece, display)).toBe("Queen");
    expect(pieceName("c9", { typeId: "other", properties: { title: "x" } }, display)).toBe("c9");
  });
  test("the layout's pieceTitle names them too, and wins over the display part", () => {
    expect(nameOf(piece, { layout: { pieceTitle: { card: "heroName" } }, display: { pieceTypes: { card: { nameProperty: "title" } } } })).toBe("Hero");
  });
  test("a number names a piece; empty text and a missing value do not", () => {
    expect(nameOf({ typeId: "t", properties: { n: 7 } }, { layout: { pieceTitle: { t: "n" } } })).toBe("7");
    expect(nameOf({ typeId: "t", properties: { n: "  " } }, { layout: { pieceTitle: { t: "n" } } })).toBeUndefined();
    expect(nameOf({ typeId: "t", properties: {} }, { layout: { pieceTitle: { t: "n" } } })).toBeUndefined();
  });
  test("a layout's table takes a display nameProperty the layout itself leaves unsaid", () => {
    const parsed = parseConfig({
      format: "chaincraft-client-config",
      version: 1,
      layout: { format: "chaincraft-play-layout/1", gameId: "g", regions: [{ id: "r", label: "R", zones: [{ inventory: "hand", owner: "self", label: "Hand" }] }], pieceTitle: { a: "x" } },
      display: { pieceTypes: { a: { nameProperty: "y" }, b: { nameProperty: "z" } } },
    });
    if ("problem" in parsed) throw new Error(parsed.problem);
    expect(parsed.config.layout?.pieceTitle).toEqual({ a: "x", b: "z" });
  });
});

describe("plain values", () => {
  test("a value is shown when it can be written as plain text", () => {
    expect(isPlainValue("spades")).toBe(true);
    expect(isPlainValue(0)).toBe(true);
    expect(isPlainValue(false)).toBe(true);
    expect(isPlainValue("  ")).toBe(false);
    expect(isPlainValue({ a: 1 })).toBe(false);
    expect(isPlainValue(["a"])).toBe(false);
    expect(isPlainValue(null)).toBe(false);
    expect(plainText(true)).toBe("yes");
    expect(plainText(3)).toBe("3");
  });
  test("only the config keeps a value behind Details", () => {
    expect(hiddenByConfig(undefined)).toBe(false);
    expect(hiddenByConfig({})).toBe(false);
    expect(hiddenByConfig({ show: true })).toBe(false);
    expect(hiddenByConfig({ show: false })).toBe(true);
  });
});

// Two seats; "a" is the viewer. Neutral names: nothing here belongs to a real game.
const piece = (properties: Record<string, unknown>) => ({ typeId: "card", ownerId: "a", properties, faceUp: true, exhausted: false });
const view: ProjectedState = {
  gameProperties: { phase: "main" },
  gameInventories: {
    deck: { redacted: "count-only", count: 20 },
    staging: { redacted: "count-only", count: 40 },
    vault: { redacted: "hidden" },
    table: { structure: "stack", pieceIds: [] },
    discard: { structure: "stack", pieceIds: ["c3"] },
  },
  players: {
    a: {
      properties: { score: 3, maxScore: 10, turnOrder: 1, done: false, swaps: 0, out: false },
      inventories: { hand: { structure: "stack", pieceIds: ["c1", "c2"] }, stash: { redacted: "count-only", count: 5 }, field: { structure: "stack", pieceIds: [] } },
    },
    b: {
      properties: { score: 1, maxScore: 10, turnOrder: 0, done: false, swaps: 0, out: true },
      inventories: { hand: { redacted: "count-only", count: 3 }, stash: { redacted: "count-only", count: 5 }, field: { structure: "stack", pieceIds: [] } },
    },
  },
  gamepieces: {
    c1: piece({ name: "Ace", cost: 2, power: 3, cardId: "x-1", played: true, slot: 2, effect: "drawTwo", text: "Draw a card" }),
    c2: piece({ name: "King", cost: 3 }),
    c3: piece({ name: "Queen", cost: 1 }),
  },
};

describe("the automatic table shows what the server sends", () => {
  const labels = (places: { label: string }[]) => places.map((p) => p.label);
  const mine = (t: ReturnType<typeof buildGenericTable>) => t.players.find((p) => p.self)!;

  test("with no config every zone is a place, empty ones included; only a zone the server hides entirely is behind Details", () => {
    const t = buildGenericTable({ view, seat: "a" });
    expect(labels(mine(t).places).sort()).toEqual(["Field", "Hand", "Stash"]);
    expect(labels(t.players.find((p) => !p.self)!.places).sort()).toEqual(["Field", "Hand", "Stash"]);
    expect(labels(t.shared).sort()).toEqual(["Deck", "Discard", "Staging", "Table"]);
    expect(labels(t.internal)).toEqual(["Vault"]);
  });

  test("with no config every plain player and game value is shown, whatever it is called", () => {
    const t = buildGenericTable({ view, seat: "a" });
    expect(mine(t).values).toEqual(["Score 3", "Max score 10", "Turn order 1", "Done no", "Swaps 0", "Out no"]);
    expect(t.gameValues).toEqual(["Phase main"]);
    expect(t.players.find((p) => !p.self)!.eliminated).toBe(false);
  });

  test("a card lists every plain value the view holds; no value is left out for what it is called", () => {
    expect(pieceLines(view.gamepieces.c1, null, "c1")).toEqual(["Name Ace", "Cost 2", "Power 3", "Card id x-1", "Played yes", "Slot 2", "Effect drawTwo", "Text Draw a card"]);
  });

  test("the config's name property is the title and is not said again as a line", () => {
    const display: GameDisplay = { pieceTypes: { card: { nameProperty: "name" } } };
    expect(pieceLines(view.gamepieces.c1, display, pieceName("c1", view.gamepieces.c1, display))).not.toContain("Name Ace");
  });

  test("a config's show:false keeps one value behind Details; Details brings it back", () => {
    const display: GameDisplay = { pieceTypes: { card: { properties: { cardId: { show: false }, slot: { show: false } } } }, state: { player: { turnOrder: { show: false } }, game: { phase: { show: false } } } };
    expect(pieceLines(view.gamepieces.c1, display, "c1")).not.toContain("Card id x-1");
    expect(pieceLines(view.gamepieces.c1, { ...display, details: true }, "c1")).toContain("Card id x-1");
    const t = buildGenericTable({ view, seat: "a", display });
    expect(mine(t).values).not.toContain("Turn order 1");
    expect(t.gameValues).toEqual([]);
    expect(t.gameValuesBehind).toEqual(["Phase main"]);
    expect(mine(buildGenericTable({ view, seat: "a", display: { ...display, details: true } })).values).toContain("Turn order 1");
  });

  test("a config's inventory show:false puts a zone behind Details, and a zone the prompt offers stays", () => {
    const display: GameDisplay = { inventories: { staging: { show: false }, stash: { show: false } } };
    const t = buildGenericTable({ view, seat: "a", display });
    expect(labels(t.shared)).not.toContain("Staging");
    expect(labels(t.internal).sort()).toEqual(["Vault", "Staging", "a Stash", "b Stash"].sort());
    expect(labels(buildGenericTable({ view, seat: "a", display: { ...display, details: true } }).internal)).toBeDefined();
  });

  test("only the config says which player property means out of the match", () => {
    const display: GameDisplay = { state: { player: { out: { out: true } } } };
    expect(outProperty(display)).toBe("out");
    expect(outProperty(undefined)).toBeUndefined();
    const t = buildGenericTable({ view, seat: "a", display });
    expect(t.players.find((p) => !p.self)!.eliminated).toBe(true);
    expect(t.players.find((p) => p.self)!.eliminated).toBe(false);
    expect(mine(t).values).not.toContain("Out no");
  });

  test("a zone is a stack only when the config says so", () => {
    expect(buildGenericTable({ view, seat: "a" }).shared.find((p) => p.inventory === "deck")?.pile).toBeUndefined();
    expect(buildGenericTable({ view, seat: "a", display: { inventories: { deck: { pile: "stack" } } } }).shared.find((p) => p.inventory === "deck")?.pile).toBe("stack");
  });
});
