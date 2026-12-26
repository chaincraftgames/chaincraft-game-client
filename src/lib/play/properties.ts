// The Properties section: what the seat's own view says about the selected piece. Pure.
// Only what this seat's projected view carries is named: a piece the view hides is "Hidden card" with no values, and nothing is looked
// up from any other seat. The technical values (ids, types, system numbers) appear only while the Details switch is on.

import { resolveStandardCard, type StandardCardFaces } from "./card-face";
import { pieceLines, pieceName, type GameDisplay } from "./generic-table";
import type { PlayLayout } from "./layout";
import { HIDDEN_CARD, isConcealed, pieceTitle } from "./place";
import type { ProjectedState } from "@chaincraftgames/protocol";

export interface NameContext {
  layout: PlayLayout | null;
  cardFaces?: StandardCardFaces | null;
  display?: GameDisplay | null;
}

/** The name a selected piece goes by: the layout's title, else the standard card's name, else the spec's own name, else "Hidden card". */
export function selectedName(view: ProjectedState, pieceId: string, ctx: NameContext): string {
  const piece = view.gamepieces?.[pieceId];
  // a piece the seat cannot read is never named, with a layout or without one.
  if (!piece || isConcealed(piece)) return HIDDEN_CARD;
  if (ctx.layout) return pieceTitle(view, pieceId, ctx.layout);
  return resolveStandardCard(piece, ctx.cardFaces)?.name ?? pieceName(pieceId, piece, ctx.display);
}

export interface PieceProperties {
  name: string;
  /** "Attack 3", "Cost 2": the player-facing values; with Details on, the technical ones too. */
  lines: string[];
  /** Details on only: the piece's id and type, as the view gives them. */
  technical: string[];
}

/** The selected piece's name and values, or undefined when nothing is selected or the view does not hold the piece. */
export function propertiesOf(view: ProjectedState | undefined, pieceId: string | undefined, ctx: NameContext): PieceProperties | undefined {
  if (!view || !pieceId) return undefined;
  const piece = view.gamepieces?.[pieceId];
  const name = selectedName(view, pieceId, ctx);
  if (!piece || isConcealed(piece)) return { name, lines: [], technical: [] };
  const lines = pieceLines(piece, ctx.display, name);
  const technical = ctx.display?.details ? [`Id ${pieceId}`, `Type ${piece.typeId}`] : [];
  return { name, lines, technical };
}
