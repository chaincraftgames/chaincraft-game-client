// A die's face can be a number or text (the protocol's faceValue). Text faces are shown wherever numbers are, and a face-down die
// whose face the seat view sends is not a hidden card.
import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { Board } from "@/components/table/board";
import { GenericTableView } from "@/components/table/generic-table";
import { StripSlotProvider } from "@/components/table/strip-slot";
import { buildGenericTable } from "@/lib/play/generic-table";
import { parseLayout } from "@/lib/play/layout";
import { faceOf, isConcealed, pieceTitle, placeTable, plainPieceBrief } from "@/lib/play/place";
import { propertiesOf } from "@/lib/play/properties";
import type { ProjectedState } from "@chaincraftgames/protocol";

const die = (faceUp: boolean, faceValue?: number | string) => ({ typeId: "die", ownerId: "p1", faceUp, exhausted: false, properties: {}, ...(faceValue !== undefined && { faceValue }) });
const ids = ["up", "down", "number", "name", "unread"];
const view: ProjectedState = {
  gameProperties: {},
  gameInventories: {},
  players: { p1: { properties: {}, inventories: { dice: { structure: "none", pieceIds: ids } } } },
  gamepieces: { up: die(true, "Skull"), down: die(false, "Shield"), number: die(true, 9), name: die(true, "constructor"), unread: die(false) },
};
const board = (style: "pips" | "number", cells?: "square") => {
  const layout = parseLayout({
    format: "chaincraft-play-layout/1",
    gameId: "g",
    regions: [{ id: "dice", label: "Dice", zones: [{ inventory: "dice", owner: "self", label: "Dice", ...(cells && { cells }) }] }],
    pieceFaces: { die: style },
  })!;
  return renderToStaticMarkup(createElement(StripSlotProvider, null, createElement(Board, { table: placeTable(view, "p1", layout), view, layout, onSelect: () => undefined, portrait: true, seat: "p1" })));
};

describe("text faces", () => {
  for (const style of ["pips", "number"] as const) {
    for (const cells of [undefined, "square"] as const) {
      test(`a layout's ${cells ?? "card"} cells draw them (${style})`, () => {
        const html = board(style, cells);
        for (const face of ["Skull", "Shield", "9", "constructor"]) expect(html).toContain(`>${face}</span>`);
        expect(html).not.toContain("unread");
      });
    }
  }

  test("the automatic table and Properties show them", () => {
    const html = renderToStaticMarkup(createElement(StripSlotProvider, null, createElement(GenericTableView, { table: buildGenericTable({ view, seat: "p1" }), view, onSelect: () => undefined })));
    for (const face of ["Skull", "Shield", "9"]) expect(html).toContain(`Face ${face}`);
    expect(JSON.stringify(propertiesOf(view, "down", { layout: null }))).toContain("Face Shield");
  });

  test("a face-down die is hidden only when the view sends no face", () => {
    expect(ids.map((id) => isConcealed(view.gamepieces![id]))).toEqual([false, false, false, false, true]);
    expect(pieceTitle(view, "down", null)).toBe("down");
    expect(plainPieceBrief(view.gamepieces!.up)).toBe("face Skull");
    expect(faceOf({ faceValue: " " })).toBeUndefined();
  });
});
