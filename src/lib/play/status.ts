// Piece status labels on the table (layout-driven).
// The game's layout says, per piece type, which labels to show, the piece
// property each is read from, and which properties mute the cell
// (layout.pieceStatus; docs/CONFIG_FORMAT.md). This file is only the
// mechanism: a label shows while its property is exactly true in the seat
// view, as the engine projected it, and clears only when that property does.
// Nothing here decides what a piece may do: no cost, rules text or legality
// is read, and no property name or wording is built in. A piece type the
// layout does not map, or a table with no layout, gets no labels and no
// muting.

import type { LayoutPieceStatus, PlayLayout } from "@/lib/play/layout";

/** One status shown on a piece. `key` is the property it was read from. */
export interface PieceStatus {
  key: string;
  text: string;
}

/** A piece's statuses now, and whether its cell is muted. */
export interface PieceStatusView {
  statuses: PieceStatus[];
  muted: boolean;
  /** The layout's words for what muted means, when it gives them and the cell is muted. */
  meaning?: string;
}

const NONE: PieceStatusView = { statuses: [], muted: false };

/** The layout's status mapping for one piece type, or undefined. */
export function statusMapping(layout: PlayLayout | null | undefined, typeId: string | undefined): LayoutPieceStatus | undefined {
  return typeId ? layout?.pieceStatus?.[typeId] : undefined;
}

function countText(value: unknown, one: string, other: string): string | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return undefined;
  return `${value} ${value === 1 ? one : other}`;
}

/**
 * Every status the piece's properties show now, in the mapping's order. All
 * that apply show together; none hides another. Pure: the same properties
 * and mapping always give the same labels, whatever event produced them.
 */
export function pieceStatuses(properties: Record<string, unknown> | undefined, mapping: LayoutPieceStatus | undefined): PieceStatus[] {
  if (!properties || !mapping) return [];
  return mapping.labels.flatMap(({ property, text, count }) => {
    if (properties[property] !== true) return [];
    const extra = count ? countText(properties[count.property], count.one, count.other) : undefined;
    return [{ key: property, text: extra ? `${text}, ${extra}` : text }];
  });
}

/**
 * Muted only because the mapping says so: while any property it names in
 * `muted.when` is exactly true. What muted means is the game's (its
 * `meaning`), never implied by the client.
 */
export function isMuted(properties: Record<string, unknown> | undefined, mapping: LayoutPieceStatus | undefined): boolean {
  return !!properties && !!mapping?.muted && mapping.muted.when.some((p) => properties[p] === true);
}

/** Labels and muting for one piece of type `typeId`, from the layout's mapping. */
export function pieceStatusView(
  properties: Record<string, unknown> | undefined,
  typeId: string | undefined,
  layout: PlayLayout | null | undefined
): PieceStatusView {
  const mapping = statusMapping(layout, typeId);
  if (!mapping) return NONE;
  const muted = isMuted(properties, mapping);
  return {
    statuses: pieceStatuses(properties, mapping),
    muted,
    ...(muted && mapping.muted?.meaning ? { meaning: mapping.muted.meaning } : {}),
  };
}
