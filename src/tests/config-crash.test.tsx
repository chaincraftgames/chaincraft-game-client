import { describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";

import { SeatTable } from "@/components/play/seat-table";
import { CONFIG_FORMAT, CONFIG_VERSION, parseConfig } from "@/lib/config";
import type { SeatState } from "@/lib/play/transport";

// The contract: a match must work whatever the config holds. Each value below is wrong somewhere, and the table must still draw.

const card = (rank: string, x: number, ownerId: string) => ({ typeId: "card", ownerId, properties: { rank, x, y: 1 }, faceUp: true, exhausted: false });
const state = {
  connection: "open",
  settled: true,
  started: true,
  canUndo: false,
  statuses: {},
  messages: [],
  frames: [],
  errors: [],
  unsupported: [],
  view: {
    gameProperties: { round: 1 },
    gameInventories: { pile: { structure: "stack", pieceIds: ["c1"] } },
    players: {
      a: { properties: { score: 1 }, inventories: { hand: { structure: "none", pieceIds: ["c2"] } } },
      b: { properties: { score: 2 }, inventories: { hand: { redacted: "count-only", count: 2 } } },
    },
    gamepieces: { c1: card("K", 1, "game"), c2: card("Q", 2, "a") },
  },
  prompt: { kind: "input", awaiting: "a", promptId: 1, canUndo: false, input: { id: "choice", type: { kind: "action-select", actions: ["play"] } } },
} as unknown as SeatState;

const parse = (parts: Record<string, unknown>) => {
  const r = parseConfig({ format: CONFIG_FORMAT, version: CONFIG_VERSION, ...parts });
  if ("problem" in r) throw new Error(r.problem);
  return r;
};
const draw = (parts: Record<string, unknown>) =>
  renderToString(<SeatTable session="s" player="a" server="http://gs.test" token="t" config={parse(parts).config} conn={{ state, seatRef: { current: undefined } }} details={false} />);

const label = { en: "Pile" };
const wrong: Record<string, Record<string, unknown>> = {
  "a zone label that is an object": { display: { inventories: { pile: { label } } } },
  "an action label that is an object": { display: { actions: { play: { label } } } },
  "an action that is null": { display: { actions: { play: null } } },
  "an action's inputs that are text": { display: { actions: { play: { inputs: "x" } } } },
  "a property order that is a number": { display: { pieceTypes: { card: { order: 5 } } } },
  "a piece type that is null": { display: { pieceTypes: { card: null } } },
  "a property label that is an object": { display: { pieceTypes: { card: { properties: { rank: { label } } } } } },
  "a name that is an object": { display: { name: label } },
  "a grid whose pieces are numbers": { grids: { pile: { columns: "x", rows: "y", pieces: [5] } } },
  "a grid with a size that is a number": { grids: { pile: { columns: "x", rows: "y", pieces: [], size: 5 } } },
  "a grid that is far too large": { grids: { pile: { columns: "x", rows: "y", pieces: [], size: { columns: 1e9, rows: 1e9, first: 1 } } } },
  "a grid whose answers and show are wrong": { grids: { pile: { columns: "x", rows: "y", pieces: [], answers: { play: null, "*": 3 }, show: 5 } } },
};

describe("a wrong config never stops the table", () => {
  for (const [what, parts] of Object.entries(wrong)) test(what, () => expect(draw(parts)).toContain("data-seat-table"));
});

describe("only the wrong part is left out", () => {
  test("the rest is kept, and the note names what went", () => {
    const { config, notes } = parse({ display: { name: "Go Fish", inventories: { pile: { label, pile: "fan" }, hand: { label: "Your hand" } } } });
    expect(config.display).toEqual({ name: "Go Fish", inventories: { pile: { pile: "fan" }, hand: { label: "Your hand" } } });
    expect(notes).toEqual(["The config's display.inventories.pile.label is not valid and was left out."]);
  });

  test("a config cannot turn on the viewer's Details switch", () => {
    expect(parse({ display: { name: "Go Fish", details: true } }).config.display).toEqual({ name: "Go Fish" });
  });

  test("a complete grid is kept as it is", () => {
    const pile = { columns: "x", rows: "y", pieces: ["hand"], size: { columns: 8, rows: 8, first: 1 }, answers: { "*": { column: "toX", row: "toY" } }, show: ["rank"], cellShape: "card" };
    expect(parse({ grids: { pile } })).toEqual({ config: { grids: { pile } }, notes: [] } as never);
  });
});
