import { describe, expect, test } from "bun:test";

import { parseConfig } from "@/lib/config";
import { classColorFor, parseAppearance } from "@/lib/play/appearance";
import { parseLayout } from "@/lib/play/layout";
import { tableEntries } from "@/lib/play/table-intent";

// The client names no game's properties: the class property, the confirm words and the pieces' names all come from the data.
describe("appearance: which property picks the class color", () => {
  const base = { version: 1, classColors: { red: "#ff0000" } };
  test("the config names it", () => {
    const r = parseAppearance({ ...base, classProperty: "kind" });
    expect(r.ok && r.classProperty).toBe("kind");
  });
  test("without one no piece is colored by class", () => {
    const r = parseAppearance(base);
    expect(r.ok && r.classProperty).toBeUndefined();
  });
  test("an empty name is refused", () => {
    expect(parseAppearance({ ...base, classProperty: "  " }).ok).toBe(false);
    expect(parseAppearance({ ...base, classProperty: 4 }).ok).toBe(false);
  });
  test("a value maps to its color, an unmapped one to nothing", () => {
    expect(classColorFor({ red: "#ff0000" }, "red")).toBe("#ff0000");
    expect(classColorFor({ red: "#ff0000" }, "blue")).toBeUndefined();
  });
  test("it comes through a config", () => {
    const r = parseConfig({ format: "chaincraft-client-config", version: 1, appearance: { ...base, classProperty: "kind" } });
    expect("config" in r && r.config.appearance?.classProperty).toBe("kind");
  });
});

describe("layout: the words of a card's confirm button", () => {
  const layout = (entry: Record<string, unknown>) => ({
    format: "chaincraft-play-layout/1",
    gameId: "g",
    regions: [{ id: "h", label: "Hand", zones: [{ inventory: "hand", owner: "self", label: "Hand" }] }],
    tableActions: { card: [entry] },
  });
  test("a table action may carry confirmLabel, and it reaches the table entries", () => {
    const parsed = parseLayout(layout({ action: "play", from: "hand", confirmLabel: "Play it" }));
    expect(parsed).not.toBeNull();
    expect(tableEntries(parsed)[0].confirmLabel).toBe("Play it");
  });
  test("it must be text", () => {
    expect(parseLayout(layout({ action: "play", confirmLabel: 3 }))).toBeNull();
  });
});
