// Which property names a piece. The client knows no game's property names, so it never guesses one: a piece is named by the
// property the config says (the layout's `pieceTitle` for its type, or `nameProperty` on the type in the config's display
// part). With no such entry a piece is called by its id, as the server sent it. A piece the seat cannot read has no name at all
// (HIDDEN_CARD in place.ts), whatever the config says: the config never overrides what the engine conceals.

import type { PlayLayout } from "@/lib/play/layout";

/** Where the config can name the property that holds a piece's name. */
export interface NameSource {
  layout?: Pick<PlayLayout, "pieceTitle"> | null;
  display?: { pieceTypes?: Record<string, { nameProperty?: string }> } | null;
}

/** The property the config says names pieces of this type, or undefined (no config, or none for this type). */
export function nameProperty(typeId: string, source?: NameSource | null): string | undefined {
  return source?.layout?.pieceTitle?.[typeId] ?? source?.display?.pieceTypes?.[typeId]?.nameProperty;
}

/** The text that names the piece when the config names a property for its type and the piece holds readable text or a number there. */
export function nameOf(piece: { typeId: string; properties?: Record<string, unknown> } | undefined | null, source?: NameSource | null): string | undefined {
  if (!piece) return undefined;
  const key = nameProperty(piece.typeId, source);
  const v = key === undefined ? undefined : piece.properties?.[key];
  if (typeof v === "string") return v.trim() === "" ? undefined : v;
  return typeof v === "number" ? String(v) : undefined;
}
