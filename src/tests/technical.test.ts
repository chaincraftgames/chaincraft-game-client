import { describe, expect, test } from "bun:test";

import { buildGenericTable, pieceLines, pieceName, type GameDisplay } from "@/lib/play/generic-table";
import { nameKey, nameOf } from "@/lib/play/piece-name";
import { isDeckLike, isTechnicalPieceValue, isTechnicalStateValue } from "@/lib/play/technical";
import type { ProjectedState } from "@chaincraft/protocol";

describe("piece names", () => {
  test("a property called name, or ending in Name, or labelled Name names the piece", () => {
    expect(nameKey({ rank: 4, name: "Ace" })).toBe("name");
    expect(nameKey({ cardName: "Ace", name: "Ace of spades" })).toBe("name");
    expect(nameKey({ heroName: "Ace" })).toBe("heroName");
    expect(nameKey({ title: "Ace" }, { title: { label: "Display name" } })).toBe("title");
    expect(nameKey({ rank: 4, suit: "spades" })).toBeUndefined();
    expect(nameKey({ name: "  " })).toBeUndefined();
    expect(nameOf({ heroName: "Ace" })).toBe("Ace");
  });
  test("a piece without one is called by the values it shows, and by its id only when it shows none", () => {
    expect(pieceName("c9", { typeId: "card", properties: { heroName: "Ace" } })).toBe("Ace");
    expect(pieceName("hearts4", { typeId: "card", properties: { rank: 4, suit: "hearts" } })).toBe("4 hearts");
    expect(pieceName("hearts4", { typeId: "card", properties: { cardId: "x4", rank: 4, shown: true, suit: "hearts" } })).toBe("4 hearts");
    expect(pieceName("c9", { typeId: "card", properties: { cardId: "x4", shown: true } })).toBe("c9");
  });
  test("with Details on the id is the name, and every value is a line", () => {
    expect(pieceName("hearts4", { typeId: "card", properties: { rank: 4, suit: "hearts" } }, { details: true })).toBe("hearts4");
    expect(pieceLines({ typeId: "card", properties: { rank: 4, suit: "hearts" } }, { details: true })).toEqual(["Rank 4", "Suit hearts"]);
  });
  test("the values a name is made of are not repeated as lines", () => {
    const p = { typeId: "card", properties: { rank: 4, suit: "hearts", cardId: "x" } };
    expect(pieceName("c", p)).toBe("4 hearts");
    expect(pieceLines(p, null, "4 hearts")).toEqual([]);
  });
  test("a piece with stats and states keeps its id", () => {
    const p = { typeId: "unit", properties: { mode: "none", might: 1, element: "fire" } };
    expect(pieceName("p1Unit01", p)).toBe("p1Unit01");
    expect(pieceLines(p, null, "p1Unit01")).toEqual(["Mode none", "Might 1", "Element fire"]);
  });
});

describe("technical values", () => {
  test("on a card: ids, flags, positions and engine words are technical; stats and text are not", () => {
    expect(isTechnicalPieceValue("cardId", "x-1")).toBe(true);
    expect(isTechnicalPieceValue("id", 4)).toBe(true);
    expect(isTechnicalPieceValue("played", true)).toBe(true);
    expect(isTechnicalPieceValue("slot", 2)).toBe(true);
    expect(isTechnicalPieceValue("side", 1)).toBe(true);
    expect(isTechnicalPieceValue("x", 2)).toBe(true);
    expect(isTechnicalPieceValue("effect", "drawTwo")).toBe(true);
    expect(isTechnicalPieceValue("note", "")).toBe(true);
    expect(isTechnicalPieceValue("cost", 2)).toBe(false);
    expect(isTechnicalPieceValue("power", 0)).toBe(false);
    expect(isTechnicalPieceValue("text", "Draw a card")).toBe(false);
    expect(isTechnicalPieceValue("suit", "spades")).toBe(false);
  });
  test("the config can overrule any one value", () => {
    expect(isTechnicalPieceValue("cardId", "x-1", { show: true })).toBe(false);
    expect(isTechnicalPieceValue("cost", 2, { show: false })).toBe(true);
    expect(isTechnicalStateValue("swaps", 1, ["swaps"], { show: true })).toBe(false);
    expect(isTechnicalStateValue("score", 1, ["score"], { show: false })).toBe(true);
  });
  test("a player's value shows only when it reads as a score or a resource", () => {
    const sibs = ["score", "maxScore", "turnOrder", "done", "swaps", "mana", "manaCap", "bookedCards"];
    expect(isTechnicalStateValue("score", 3, sibs)).toBe(false);
    expect(isTechnicalStateValue("mana", 3, sibs)).toBe(false);
    expect(isTechnicalStateValue("bookedCards", 3, sibs)).toBe(false);
    expect(isTechnicalStateValue("maxScore", 10, sibs)).toBe(true); // a limit of score
    expect(isTechnicalStateValue("manaCap", 10, sibs)).toBe(true); // a limit of mana
    expect(isTechnicalStateValue("turnOrder", 1, sibs)).toBe(true);
    expect(isTechnicalStateValue("done", false, sibs)).toBe(true);
    expect(isTechnicalStateValue("swaps", 0, sibs)).toBe(true); // unclear: hidden
  });
  test("a hidden pile reads as a deck by its id or label", () => {
    expect(isDeckLike("deck")).toBe(true);
    expect(isDeckLike("drawPile")).toBe(true);
    expect(isDeckLike("pond", "The pond")).toBe(true);
    expect(isDeckLike("x", "Draw pile")).toBe(true);
    expect(isDeckLike("drawn")).toBe(false);
    expect(isDeckLike("stash")).toBe(false);
  });
});

// Two seats; "a" is the viewer. Neutral names: nothing here belongs to a real game.
const piece = (properties: Record<string, unknown>) => ({ typeId: "card", ownerId: "a", properties, faceUp: true, exhausted: false });
const view: ProjectedState = {
  gameProperties: { phase: "main" },
  gameInventories: {
    deck: { redacted: "count-only", count: 20 },
    staging: { redacted: "count-only", count: 40 },
    table: { structure: "stack", pieceIds: [] },
    discard: { structure: "stack", pieceIds: ["c3"] },
  },
  players: {
    a: {
      properties: { score: 3, maxScore: 10, turnOrder: 1, done: false, swaps: 0 },
      inventories: { hand: { structure: "stack", pieceIds: ["c1", "c2"] }, stash: { redacted: "count-only", count: 5 }, field: { structure: "stack", pieceIds: [] } },
    },
    b: {
      properties: { score: 1, maxScore: 10, turnOrder: 0, done: false, swaps: 0 },
      inventories: { hand: { redacted: "count-only", count: 3 }, stash: { redacted: "count-only", count: 5 }, field: { structure: "stack", pieceIds: [] } },
    },
  },
  gamepieces: {
    c1: piece({ name: "Ace", cost: 2, power: 3, cardId: "x-1", played: true, slot: 2, effect: "drawTwo", text: "Draw a card" }),
    c2: piece({ name: "King", cost: 3 }),
    c3: piece({ name: "Queen", cost: 1 }),
  },
};

describe("the automatic table", () => {
  const labels = (places: { label: string }[]) => places.map((p) => p.label);
  const mine = (t: ReturnType<typeof buildGenericTable>) => t.players.find((p) => p.self)!;

  test("with Details off it shows hands, open piles and decks, and keeps the rest behind Details", () => {
    const t = buildGenericTable({ view, seat: "a" });
    expect(labels(mine(t).places)).toEqual(["Hand"]); // an empty field is not shown until it holds something
    expect(labels(t.players.find((p) => !p.self)!.places)).toEqual(["Hand"]);
    expect(labels(t.shared).sort()).toEqual(["Deck", "Discard"]);
    expect(labels(t.internal).sort()).toEqual(["Staging", "Table", "a Field", "a Stash", "b Field", "b Stash"].sort());
    expect(mine(t).values).toEqual(["Score 3"]);
  });

  test("with Details on nothing is held back, and the technical values show", () => {
    const t = buildGenericTable({ view, seat: "a", display: { details: true } });
    expect(labels(mine(t).places).sort()).toEqual(["Field", "Hand", "Stash"]);
    expect(labels(t.shared).sort()).toEqual(["Deck", "Discard", "Staging", "Table"]);
    expect(mine(t).values).toEqual(["Score 3", "Max score 10", "Turn order 1", "Done false", "Swaps 0"]);
  });

  test("a card lists its stats and text, and every value only with Details on", () => {
    const p = view.gamepieces.c1;
    expect(pieceLines(p, null, "Ace")).toEqual(["Cost 2", "Power 3", "Text Draw a card"]);
    const all = pieceLines(p, { details: true }, "Ace");
    expect(all).toContain("Card id x-1");
    expect(all).toContain("Played true");
    expect(all).toContain("Slot 2");
    expect(all).toContain("Effect drawTwo");
  });

  test("a config's show flags decide one value either way", () => {
    const display: GameDisplay = { pieceTypes: { card: { properties: { cardId: { show: true }, power: { show: false } } } } };
    expect(pieceLines(view.gamepieces.c1, display, "Ace")).toEqual(["Cost 2", "Card id x-1", "Text Draw a card"]);
    const shown = buildGenericTable({ view, seat: "a", display: { state: { player: { swaps: { show: true } } } } });
    expect(mine(shown).values).toEqual(["Score 3", "Swaps 0"]);
  });
});
