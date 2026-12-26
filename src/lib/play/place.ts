// Places a seat view on the play table by a layout (src/lib/play/layout.ts;
// format in docs/CONFIG_FORMAT.md). Generic: nothing here knows any game.
//
// Placement is layout, content is seat view. Every zone, value and name shown
// comes from the seat view; a placement that matches nothing in the view
// shows nothing. Nothing in the view is dropped: a zone no placement claims,
// and a property no stats row shows, land in "Other zones". Without a layout,
// every zone is listed in one column (placeZones).

import { layoutCardFaces, resolveStandardCard } from "@/lib/play/card-face";
import type { PlayLayout } from "@/lib/play/layout";
import type { PartialProjectedInventory, ProjectedInventory, ProjectedState } from "@chaincraftgames/protocol";
import { nameOf } from "@/lib/play/piece-name";

export interface PlacedZone {
  key: string;
  label: string;
  inventory: string;
  /** undefined for a game-scoped zone. */
  ownerId?: string;
  data: ProjectedInventory;
  /** How to draw the zone when the view gives only a count (layout.ts LayoutZone). */
  countOnly: "text" | "backs";
  /** small square cells (layout.ts LayoutZone.cells). */
  cells?: "square";
  /** draw the pieces as stacks by this piece property (layout.ts LayoutZone.groupBy). */
  groupBy?: string;
  /** stack or fan the face-down pieces (layout.ts LayoutZone.pile). */
  pile?: "stack" | "fan";
  /** draw an empty zone as a slim one-line bar (layout.ts LayoutZone.slimEmpty). */
  slimEmpty?: boolean;
  /**
   * count-only zones with showRevealed: the pieces of this owner the
   * seat view holds and lists in no inventory, in id order. Drawn before the
   * remaining backs; never more than the count.
   */
  revealed?: string[];
}

/** one resolved part of a value panel. */
export type ValuePart =
  | { kind: "text"; text: string }
  /** `label`: the table's name for a player value (Player N) when the layout names players by seat. */
  | { kind: "value"; value: string | number | boolean; as?: "face" | "player"; self?: boolean; label?: string };

export interface StatsRow {
  playerId: string;
  self: boolean;
  /** "<label> <value>" texts, in the layout's order, only for values the view holds. */
  items: string[];
  eliminated: boolean;
  /**
   * present when the layout draws this row as a portrait. Each value
   * is the seat view's own, absent when the view does not hold it; a portrait
   * never reads cards.
   */
  portrait?: { classValue?: string; health?: string; maxHealth?: string; healthLabel?: string };
}

export type PlacedRegion =
  | { kind: "zones"; id: string; label: string; zones: PlacedZone[] }
  /** `attachTo`: the id of the placed zones region this block is drawn inside; set only when that region is placed. */
  | { kind: "stats"; id: string; label: string; rows: StatsRow[]; attachTo?: string }
  /** a value panel; `parts` absent when a part's property is missing from the view (the panel then says nothing). */
  | { kind: "value"; id: string; label: string; parts?: ValuePart[]; message?: { contains: string; label: string } }
  /** where the turn line and the prompt controls go. */
  | { kind: "controls"; id: string; label: string }
  /** the latest N game messages this seat received. */
  | { kind: "messages"; id: string; label: string; count: number }
  /** the layout's fixed notes. */
  | { kind: "notes"; id: string; label: string; notes: string[] }
  /** one block per player, in seat order. */
  | { kind: "players"; id: string; label: string; rows: PlayerBlock[] };

/** one player's block in a players region. */
export interface PlayerBlock {
  playerId: string;
  /** The table's name for the player (Player N, or the id). */
  label: string;
  self: boolean;
  eliminated: boolean;
  /** "<n> <one|other>" from the layout's count, when the view holds the count. */
  count?: string;
  zone?: PlacedZone;
}

export interface PlacedTable {
  regions: PlacedRegion[];
  /** Zones in the view that no placement claimed. */
  otherZones: PlacedZone[];
  /** Properties in the view that no stats row shows, one line per owner ("game" or a player id). */
  otherProperties: { owner: string; text: string }[];
  /** the table's name for each player (Player N in seat order with playerLabels "seat"; else the id). */
  labels: Record<string, string>;
}

/**
 * the table's names for the players. With the layout's playerLabels
 * "seat", Player 1, 2, ... in the seat view's player order (the engine's seat
 * order); otherwise each player's id. Presentation only.
 */
export function playerLabels(view: ProjectedState, layout: PlayLayout | null | undefined): Record<string, string> {
  const ids = Object.keys(view.players ?? {});
  return Object.fromEntries(ids.map((id, i) => [id, layout?.playerLabels === "seat" ? `Player ${i + 1}` : id]));
}

const zoneKey = (inventory: string, ownerId?: string) => `${ownerId ?? "game"}:${inventory}`;

const shown = (v: unknown) => (typeof v === "string" ? v : typeof v === "object" ? JSON.stringify(v) : String(v));
const present = (v: unknown) => v !== undefined && v !== null;

/** Every zone in the seat view, game zones first, then this seat's, then the others'. */
function allZones(view: ProjectedState, seat: string): PlacedZone[] {
  const out: PlacedZone[] = [];
  for (const [inventory, data] of Object.entries(view.gameInventories ?? {})) {
    out.push({ key: zoneKey(inventory), label: inventory, inventory, data, countOnly: "text" });
  }
  const players = Object.keys(view.players ?? {});
  const ordered = [...players.filter((p) => p === seat), ...players.filter((p) => p !== seat)];
  for (const ownerId of ordered) {
    for (const [inventory, data] of Object.entries(view.players[ownerId].inventories ?? {})) {
      out.push({ key: zoneKey(inventory, ownerId), label: `${inventory} (${ownerId})`, inventory, ownerId, data, countOnly: "text" });
    }
  }
  return out;
}

/** The plain column used without a layout: every zone in the view, in one region. */
export function placeZones(view: ProjectedState, seat: string): PlacedZone[] {
  return allZones(view, seat);
}

/** a zone the view gives in part, else undefined. */
export function partialOf(data: ProjectedInventory): PartialProjectedInventory | undefined {
  return "redacted" in data && data.redacted === "partial" ? data : undefined;
}

/** the pieces a partial zone shows this seat, in position order (a stack's top first). */
export function visibleOf(data: PartialProjectedInventory): { at: number | string; pieceId: string }[] {
  return [...(data.visible ?? [])].sort((a, b) => String(a.at).localeCompare(String(b.at), undefined, { numeric: true }));
}

/** the pieces of a partial zone this seat is not shown: the count less the shown ones; with no count, none is claimed (one when nothing at all is shown). */
export function unseenOf(data: PartialProjectedInventory): number {
  const shown = data.visible?.length ?? 0;
  return data.count !== undefined ? Math.max(0, data.count - shown) : shown === 0 ? 1 : 0;
}

/** The face a piece shows (a die's roll), a number or text, when the seat view sends one. Blank text is no face. */
export function faceOf(piece: { faceValue?: number | string }): number | string | undefined {
  const face = piece.faceValue;
  return typeof face === "number" || (typeof face === "string" && face.trim() !== "") ? face : undefined;
}

/**
 * A piece the seat view lists but gives this seat nothing to read from: face down, no face value, no visible property
 * values. It is drawn as a back, never named by its id (an id can spell the card: hearts11). Pieces the view omits
 * are backs too.
 */
export function isConcealed(piece: { faceUp?: boolean; faceValue?: number | string; properties?: Record<string, unknown> } | undefined): boolean {
  if (!piece) return true;
  return piece.faceUp === false && faceOf(piece) === undefined && !Object.values(piece.properties ?? {}).some((v) => typeof v === "string" || typeof v === "number" || typeof v === "boolean");
}

/** How many pieces a zone holds, when the view says; undefined for a hidden zone. */
export function countOf(data: ProjectedInventory): number | undefined {
  if ("redacted" in data) return data.redacted === "hidden" ? undefined : data.count;
  switch (data.structure) {
    case "none":
    case "stack":
      return data.pieceIds.length;
    case "line":
      return data.slots.filter((id) => id !== null).length;
    case "grid":
      return Object.values(data.cells).filter((id) => id !== null).length;
    case "graph":
      return Object.values(data.nodes).filter((id) => id !== null).length;
    default:
      return undefined;
  }
}

/** Piece ids an inventory lists in full, in its own order; null marks an empty slot. Null for any redacted zone (a partial one: visibleOf). */
export function slotsOf(data: ProjectedInventory): { key: string; id: string | null }[] | null {
  if ("redacted" in data) return null;
  switch (data.structure) {
    case "none":
    case "stack":
      return data.pieceIds.map((id, i) => ({ key: String(i), id }));
    case "line":
      return data.slots.map((id, i) => ({ key: String(i), id }));
    case "grid":
      return Object.entries(data.cells).map(([k, id]) => ({ key: k, id }));
    case "graph":
      return Object.entries(data.nodes).map(([k, id]) => ({ key: k, id }));
    default:
      return [];
  }
}

/**
 * `outProp` is the player property the config marks as "out of the match" (display.state.player.<name>.out); a player whose
 * value for it is true is drawn as out. Without it no player is, and no property is treated as special.
 */
export function placeTable(view: ProjectedState, seat: string, layout: PlayLayout, outProp?: string): PlacedTable {
  const zones = allZones(view, seat);
  const byKey = new Map(zones.map((z) => [z.key, z]));
  const placed = new Set<string>();
  /** `${playerId}:${property}` for every property a stats row shows. */
  const shownProps = new Set<string>();
  const players = Object.keys(view.players ?? {});
  const ownersOf = (owner: "self" | "opponent" | "game"): (string | undefined)[] =>
    owner === "game" ? [undefined] : owner === "self" ? players.filter((p) => p === seat) : players.filter((p) => p !== seat);

  /** game properties a value panel shows (left out of the Other zones line). */
  const shownGame = new Set<string>();
  const labels = playerLabels(view, layout);
  const regions: PlacedRegion[] = [];
  for (const region of layout.regions) {
    if (region.value) {
      const empty = activeEmpty(view, region.value);
      // the empty rule's message is looked up by the Board in this seat's own messages, only while the rule holds.
      const showMessage = !!empty?.message;
      regions.push({
        kind: "value",
        id: region.id,
        label: region.label,
        parts: valueParts(view, seat, region.value, shownGame, labels),
        ...(showMessage ? { message: empty!.message } : {}),
      });
      continue;
    }
    if (region.controls) {
      regions.push({ kind: "controls", id: region.id, label: region.label });
      continue;
    }
    if (region.messages !== undefined) {
      regions.push({ kind: "messages", id: region.id, label: region.label, count: region.messages });
      continue;
    }
    if (region.notes) {
      regions.push({ kind: "notes", id: region.id, label: region.label, notes: region.notes });
      continue;
    }
    if (region.players) {
      const spec = region.players;
      const rows: PlayerBlock[] = players.map((playerId) => {
        const zone = byKey.get(zoneKey(spec.zone.inventory, playerId));
        let placedZone: PlacedZone | undefined;
        if (zone && !placed.has(zone.key)) {
          placed.add(zone.key);
          placedZone = {
            ...zone,
            label: labels[playerId],
            countOnly: spec.zone.countOnly ?? "text",
            ...(spec.zone.cells ? { cells: spec.zone.cells } : {}),
            ...(spec.zone.groupBy ? { groupBy: spec.zone.groupBy } : {}),
            ...(spec.zone.pile ? { pile: spec.zone.pile } : {}),
            ...(spec.zone.slimEmpty ? { slimEmpty: true } : {}),
            ...(spec.zone.showRevealed && "redacted" in zone.data && zone.data.redacted === "count-only"
              ? { revealed: revealedPieces(view, playerId, zone.data.count) }
              : {}),
          };
        }
        const countZone = spec.count ? byKey.get(zoneKey(spec.count.inventory, playerId)) : undefined;
        const n = countZone ? countOf(countZone.data) : undefined;
        if (outProp !== undefined) shownProps.add(`${playerId}:${outProp}`);
        return {
          playerId,
          label: labels[playerId],
          self: playerId === seat,
          eliminated: outProp !== undefined && view.players[playerId]?.properties?.[outProp] === true,
          ...(spec.count && n !== undefined ? { count: `${n} ${n === 1 ? spec.count.one : spec.count.other}` } : {}),
          ...(placedZone ? { zone: placedZone } : {}),
        };
      });
      regions.push({ kind: "players", id: region.id, label: region.label, rows });
      continue;
    }
    if (region.stats) {
      const rows: StatsRow[] = [];
      for (const playerId of ownersOf(region.stats.owner) as string[]) {
        const props = view.players[playerId].properties ?? {};
        const items: string[] = [];
        const portraitSpec = region.stats.portrait;
        let portrait: StatsRow["portrait"];
        if (portraitSpec) {
          const read = (key: string | undefined) => {
            if (key === undefined || !present(props[key])) return undefined;
            shownProps.add(`${playerId}:${key}`);
            return shown(props[key]);
          };
          // The health's words are the layout's own: the label of its stats item, else the property name.
          const healthItem = region.stats.items.find((i) => "property" in i && i.property === portraitSpec.health);
          portrait = {
            classValue: read(portraitSpec.class),
            health: read(portraitSpec.health),
            maxHealth: read(portraitSpec.maxHealth),
            ...(portraitSpec.health ? { healthLabel: healthItem?.label ?? portraitSpec.health } : {}),
          };
        }
        // A portrait already shows its health: an item for the same property is not repeated.
        const inPortrait = new Set([portraitSpec?.health, portraitSpec?.maxHealth].filter((k): k is string => !!k));
        for (const item of region.stats.items) {
          if ("property" in item && inPortrait.has(item.property)) continue;
          if ("property" in item) {
            const value = props[item.property];
            if (!present(value)) continue;
            shownProps.add(`${playerId}:${item.property}`);
            let text = `${item.label ?? item.property} ${shown(value)}`;
            const of = item.of !== undefined ? props[item.of] : undefined;
            if (item.of !== undefined && present(of)) {
              shownProps.add(`${playerId}:${item.of}`);
              text += ` of ${shown(of)}`;
            }
            items.push(text);
          } else {
            const zone = byKey.get(zoneKey(item.count, playerId));
            const n = zone ? countOf(zone.data) : undefined;
            if (!zone || n === undefined) continue;
            items.push(`${item.label ?? item.count} ${n}`);
            // A count is all the view holds for a count-only zone, so the row
            // shows it in full. A zone whose pieces the view holds (all, or the
            // shown ones of a partial zone) still shows its pieces elsewhere.
            if ("redacted" in zone.data && !partialOf(zone.data)) placed.add(zone.key);
          }
        }
        if (outProp !== undefined) shownProps.add(`${playerId}:${outProp}`);
        rows.push({ playerId, self: playerId === seat, items, eliminated: outProp !== undefined && props[outProp] === true, ...(portrait ? { portrait } : {}) });
      }
      if (rows.length) {
        regions.push({ kind: "stats", id: region.id, label: region.label, rows, ...(region.attachTo ? { attachTo: region.attachTo } : {}) });
      }
      continue;
    }

    const out: PlacedZone[] = [];
    for (const spec of region.zones ?? []) {
      for (const ownerId of ownersOf(spec.owner)) {
        const zone = byKey.get(zoneKey(spec.inventory, ownerId));
        if (!zone || placed.has(zone.key)) continue;
        placed.add(zone.key);
        const label = spec.label ? (ownerId && spec.owner === "opponent" ? `${spec.label} (${ownerId})` : spec.label) : zone.label;
        out.push({
          ...zone,
          label,
          countOnly: spec.countOnly ?? "text",
          ...(spec.cells ? { cells: spec.cells } : {}),
          ...(spec.groupBy ? { groupBy: spec.groupBy } : {}),
          ...(spec.pile ? { pile: spec.pile } : {}),
          ...(spec.slimEmpty ? { slimEmpty: true } : {}),
          ...(spec.showRevealed && ownerId && "redacted" in zone.data && zone.data.redacted === "count-only"
            ? { revealed: revealedPieces(view, ownerId, zone.data.count) }
            : {}),
        });
      }
    }
    if (out.length) regions.push({ kind: "zones", id: region.id, label: region.label, zones: out });
  }

  // an attachTo holds only while its target zones region is placed; otherwise the stats stand alone.
  const placedZoneRegions = new Set(regions.filter((r) => r.kind === "zones").map((r) => r.id));
  for (const r of regions) {
    if (r.kind === "stats" && r.attachTo && !placedZoneRegions.has(r.attachTo)) delete r.attachTo;
  }

  const otherProperties: PlacedTable["otherProperties"] = [];
  const game = Object.entries(view.gameProperties ?? {})
    .filter(([k]) => !shownGame.has(k))
    .map(([k, v]) => `${k} ${shown(v)}`);
  if (game.length) otherProperties.push({ owner: "game", text: game.join(" · ") });
  for (const playerId of players) {
    const props = view.players[playerId].properties ?? {};
    const rest = Object.entries(props)
      .filter(([k]) => k !== outProp && !shownProps.has(`${playerId}:${k}`))
      .map(([k, v]) => `${k} ${shown(v)}`);
    if (outProp !== undefined && props[outProp] === true && !shownProps.has(`${playerId}:${outProp}`)) rest.push("out");
    if (rest.length) otherProperties.push({ owner: playerId, text: rest.join(" · ") });
  }

  return { regions, otherZones: zones.filter((z) => !placed.has(z.key)), otherProperties, labels };
}

/**
 * a value panel's parts from the seat view's game properties. A
 * property the view does not hold leaves the whole panel empty (undefined)
 * rather than half a sentence; the `empty` rule replaces the parts with its
 * own words while its property equals its value.
 */
export function valuePartsFor(view: ProjectedState, seat: string, value: NonNullable<PlayLayout["regions"][number]["value"]>): ValuePart[] | undefined {
  return valueParts(view, seat, value, new Set(), {});
}

function valueParts(
  view: ProjectedState,
  seat: string,
  value: NonNullable<PlayLayout["regions"][number]["value"]>,
  shownGame: Set<string>,
  labels: Record<string, string>
): ValuePart[] | undefined {
  const props = view.gameProperties ?? {};
  for (const p of value.parts) if (p.property) shownGame.add(p.property);
  for (const e of emptyRules(value)) shownGame.add(e.property);
  const empty = activeEmpty(view, value);
  if (empty) return [{ kind: "text", text: empty.text }];
  const out: ValuePart[] = [];
  for (const part of value.parts) {
    if (part.text !== undefined) {
      out.push({ kind: "text", text: part.text });
      continue;
    }
    const v = props[part.property!];
    if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") return undefined;
    out.push({
      kind: "value",
      value: v,
      ...(part.as ? { as: part.as } : {}),
      ...(part.as === "player" && v === seat ? { self: true } : {}),
      ...(part.as === "player" && typeof v === "string" && labels[v] && labels[v] !== v ? { label: labels[v] } : {}),
    });
  }
  return out;
}

type ValueSpec = NonNullable<PlayLayout["regions"][number]["value"]>;
const emptyRules = (value: ValueSpec) => (value.empty === undefined ? [] : Array.isArray(value.empty) ? value.empty : [value.empty]);

/** the first empty rule whose game property equals its value in the seat view, if any. */
export function activeEmpty(view: ProjectedState, value: ValueSpec) {
  const props = view.gameProperties ?? {};
  return emptyRules(value).find((e) => props[e.property] === e.equals);
}

/**
 * the pieces of `ownerId` the seat view holds but lists in no
 * inventory, for a zone the view gives only as a count. Read from the view
 * alone: these are pieces the engine chose to show this seat. At most `count`.
 */
export function revealedPieces(view: ProjectedState, ownerId: string, count: number): string[] {
  const listed = new Set<string>();
  const add = (data: ProjectedInventory) => {
    for (const s of slotsOf(data) ?? []) if (s.id !== null) listed.add(s.id);
    const part = partialOf(data);
    if (part) for (const v of part.visible ?? []) listed.add(v.pieceId);
  };
  for (const data of Object.values(view.gameInventories ?? {})) add(data);
  for (const player of Object.values(view.players ?? {})) for (const data of Object.values(player.inventories ?? {})) add(data);
  return Object.entries(view.gamepieces ?? {})
    .filter(([id, piece]) => piece.ownerId === ownerId && !listed.has(id))
    .map(([id]) => id)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .slice(0, Math.max(0, count));
}

/** What a piece this seat cannot read is called, wherever a piece is named. Never its id: an id can spell the piece. */
export const HIDDEN_CARD = "Hidden card";

/**
 * The title for a piece. Names come from the seat view: the value of the property the layout's pieceTitle names for the piece's type
 * (piece-name.ts), a standard card's name, else the piece id. A piece the seat cannot read (isConcealed, which includes a piece the view omits) is HIDDEN_CARD:
 * nothing of it is named, not even its id.
 */
export function pieceTitle(view: ProjectedState, pieceId: string, layout: PlayLayout | null): string {
  const piece = view.gamepieces?.[pieceId];
  if (!piece || isConcealed(piece)) return HIDDEN_CARD;
  const name = nameOf(piece, { layout });
  if (name) return name;
  // a piece drawn as a standard card is named the way the face reads ("Jack of clubs").
  const card = resolveStandardCard(piece, layoutCardFaces(layout));
  return card ? card.name : pieceId;
}

/**
 * The layout's subtitle for a piece (e.g. its class), exactly as the seat view
 * sends it; "" when the layout names none or the view does not hold the value.
 */
export function pieceSubtitle(view: ProjectedState, pieceId: string, layout: PlayLayout | null): string {
  const piece = view.gamepieces?.[pieceId];
  const prop = piece ? layout?.pieceSubtitle?.[piece.typeId] : undefined;
  const value = prop ? piece?.properties?.[prop] : undefined;
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

/** The layout's short stats for a piece, e.g. "C6 P7 D6"; only values the view holds. */
export function pieceStatsLine(view: ProjectedState, pieceId: string, layout: PlayLayout | null): string {
  const piece = view.gamepieces?.[pieceId];
  const stats = piece ? layout?.pieceStats?.[piece.typeId] : undefined;
  if (!piece || !stats) return "";
  return stats
    .flatMap(({ property, short }) => {
      const v = piece.properties?.[property];
      if (typeof v === "number" || typeof v === "string") return [`${short}${v}`];
      return v === true ? [short] : [];
    })
    .join(" ");
}

/**
 * the plain table's one-line summary of a piece this seat can see: its face value first (a die's
 * roll, carried by the seat view outside `properties`), then its number and true/false properties. Without it a
 * player in a dice game could not see their own roll unless they selected each die.
 */
export function plainPieceBrief(piece: { faceValue?: number | string; properties?: Record<string, unknown> }): string {
  const face = faceOf(piece);
  const parts = face !== undefined ? [`face ${face}`] : [];
  for (const [k, v] of Object.entries(piece.properties ?? {})) if (typeof v === "number" || typeof v === "boolean") parts.push(`${k} ${String(v)}`);
  return parts.join(" · ");
}
