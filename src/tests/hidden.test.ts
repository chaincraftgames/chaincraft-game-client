// A piece this seat cannot read is never named: not on the table (with or without a layout), not in a choice label, not in Properties,
// not in the piece popup and not in the game report. Its id can spell the card ("queen-of-spades-77"), so the id counts as a name.
import { describe, expect, test } from "bun:test";
import { PROTOCOL_VERSION } from "@chaincraftgames/protocol";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { Board } from "@/components/table/board";
import { GenericTableView } from "@/components/table/generic-table";
import { optionLabels } from "@/components/table/moves";
import { StripSlotProvider } from "@/components/table/strip-slot";
import { buildGenericTable } from "@/lib/play/generic-table";
import { parseLayout } from "@/lib/play/layout";
import { createLog, recordFrame } from "@/lib/play/log";
import { copyLog, logLines } from "@/lib/play/log-lines";
import { placeTable, pieceTitle } from "@/lib/play/place";
import { propertiesOf, selectedName } from "@/lib/play/properties";
import type { ProjectedState, ServerMessage } from "@chaincraftgames/protocol";

// Two ways a seat can fail to read a piece, both of which the table must draw as a back.
const OMITTED = "queen-of-spades-77"; // the seat view lists it in a zone but holds no piece for it
const FACE_DOWN = "hearts-11-secret"; // the seat view holds the piece, face down, with nothing readable on it
const NAMES = [OMITTED, FACE_DOWN, "queen of spades", "hearts 11"];

const view: ProjectedState = {
  gameProperties: {},
  gameInventories: { pond: { structure: "none", pieceIds: [OMITTED, FACE_DOWN] } },
  players: {
    p1: { properties: {}, inventories: { hand: { structure: "none", pieceIds: ["mine"] }, field: { structure: "none", pieceIds: [OMITTED, FACE_DOWN] } } },
    p2: { properties: {}, inventories: { hand: { redacted: "count-only", count: 4 }, field: { structure: "none", pieceIds: [] } } },
  },
  gamepieces: {
    mine: { typeId: "card", ownerId: "p1", faceUp: true, exhausted: false, properties: { title: "Ash", cost: 2 } },
    [FACE_DOWN]: { typeId: "card", ownerId: "p2", faceUp: false, exhausted: false, properties: {} },
  },
};

const layout = parseLayout({
  format: "chaincraft-play-layout/1",
  gameId: "g",
  regions: [
    { id: "pond", label: "Pond", zones: [{ inventory: "pond", owner: "game", label: "Pond" }] },
    { id: "field", label: "Field", zones: [{ inventory: "field", owner: "self", label: "Field" }] },
    { id: "hand", label: "Hand", zones: [{ inventory: "hand", owner: "self", label: "Hand" }] },
  ],
  pieceTitle: { card: "title" },
})!;

const clean = (text: string) => {
  for (const n of NAMES) {
    const at = text.indexOf(n);
    expect(at < 0 ? "" : `"${n}" appears: ...${text.slice(Math.max(0, at - 60), at + 40)}...`).toBe("");
  }
};

describe("the table never names a piece the seat cannot read", () => {
  test("with a layout", () => {
    const html = renderToStaticMarkup(createElement(StripSlotProvider, null, createElement(Board, { table: placeTable(view, "p1", layout), view, layout, onSelect: () => undefined, portrait: true, seat: "p1" })));
    expect(html).toContain("Ash");
    clean(html);
  });

  test("without a layout", () => {
    const table = buildGenericTable({ view, seat: "p1" });
    const html = renderToStaticMarkup(createElement(StripSlotProvider, null, createElement(GenericTableView, { table, view, onSelect: () => undefined })));
    clean(html);
  });
});

describe("a piece's title", () => {
  test("is never its id when the seat cannot read it", () => {
    expect(pieceTitle(view, FACE_DOWN, layout)).toBe("Hidden card");
    expect(pieceTitle(view, OMITTED, layout)).toBe("Hidden card");
    expect(pieceTitle(view, "mine", layout)).toBe("Ash");
  });
});

describe("choices that offer pieces", () => {
  const options = ["mine", OMITTED, FACE_DOWN];
  for (const [name, l] of [["with a layout", layout], ["without a layout", null]] as const) {
    test(name, () => {
      const labels = optionLabels(options, view, l, null, true);
      clean(labels.join("\n"));
      expect(labels.filter((x) => x.startsWith("Hidden card")).length).toBe(2);
    });
  }

  test("a face-down piece the view holds is hidden even where the prompt does not say it offers pieces", () => {
    clean(optionLabels([FACE_DOWN], view, layout, null, false).join("\n"));
  });
});

describe("Properties and the piece popup", () => {
  for (const [name, l] of [["with a layout", layout], ["without a layout", null]] as const) {
    test(name, () => {
      for (const id of [OMITTED, FACE_DOWN]) {
        const ctx = { layout: l, display: { details: true } };
        expect(selectedName(view, id, ctx)).toBe("Hidden card");
        const p = propertiesOf(view, id, ctx)!;
        expect(p.name).toBe("Hidden card");
        expect(p.lines).toEqual([]);
        expect(p.technical).toEqual([]);
      }
    });
  }
});

describe("the game report", () => {
  const frame = (f: unknown) => f as ServerMessage;

  test("a seat view's pieces it cannot read never get a name in the report", () => {
    const log = createLog({ matchId: "m", seat: "p1" });
    recordFrame(log, frame({ type: "sync", data: { protocolVersion: PROTOCOL_VERSION, gameState: view, messages: [], stateChangeSeq: 1, messageSeq: 0 } }));
    recordFrame(log, frame({ type: "state-change", seq: 2, data: [{ kind: "piece:moved", pieceId: FACE_DOWN, from: { inventory: { inventoryId: "pond" } }, to: { inventory: { inventoryId: "field", ownerId: "p1" } } }] }));
    const text = copyLog(log, { revisionId: "g", layout: null, serverUrl: "http://127.0.0.1:1" });
    expect(text).not.toContain("queen of spades");
    expect(text).not.toContain("hearts 11");
    const lines = logLines(log, true).map((l) => l.text).join("\n");
    expect(lines).not.toContain("queen of spades");
    expect(lines).not.toContain("hearts 11");
  });
});
