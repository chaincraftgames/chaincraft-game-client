// The readable table for a game that has no layout. Pure: from one seat view, what the spec says about
// its own presentation (labels and hints; src/app/api/play/display), the server's turn and the prompt's options, it
// builds places: your hand as a row of cards, other players' hidden hands as backs with a count, piles as stacks with
// a count, scoring areas (cards every player can see) as labelled places with their contents. It shows what the server
// sends to this seat. A zone or a value is kept behind the details toggle only when the config says so (`show: false`), or
// when the server hides the whole zone from this seat (nothing is sent for it, not even a count).
//
// Generic: nothing here knows a game, and no property or zone name is ever interpreted. Whether a zone is a hand or a
// scoring area is read from the view itself (the same inventory is hidden from other players, or it is not); every label
// comes from the spec's own text when it has some, else from the id. A piece the seat view does not hold is a back and is
// never named. Presentation only: what can be played is still the server's list.

import { countOf, faceOf, isConcealed, partialOf, placeZones, slotsOf, unseenOf, visibleOf, type PlacedZone } from "@/lib/play/place";
import { topCardOf, withTopChanges, type SeatFrame } from "@/lib/play/top-card";
import { buildGrid, type GridModel } from "@/lib/play/grid";
import { buildDeclaredGrids } from "@/lib/play/declared-grid";
import type { GridDecls } from "@/lib/play/grid-decl";
import { nameOf, nameProperty } from "@/lib/play/piece-name";
import { hiddenByConfig, isPlainValue, plainText } from "@/lib/play/technical";
import type { ProjectedState } from "@chaincraftgames/protocol";

/** What the spec supplies about presentation (the game's <id>.display.json); every part optional. */
export interface GameDisplay {
  name?: string | null;
  /** The revision's own metadata.playerCount (read for the too-few-seats line). */
  playerCount?: { min?: number; max?: number } | null;
  /**
   * `show: false` keeps the zone behind Details on the automatic table; `pile` draws its face-down pieces as one stack or fanned out.
   * Both are presentation preferences from the config: neither changes what the seat view holds.
   */
  inventories?: Record<string, { label?: string; description?: string; displayHint?: string; visibility?: string; show?: boolean; pile?: "stack" | "fan" }>;
  actions?: Record<string, { label?: string; description?: string; inputs?: Record<string, { label?: string }> }>;
  /**
   * `nameProperty`: the property whose value is the piece's name; without it a piece is called by its id.
   * `show: false` keeps a value behind Details (technical.ts); absent, the value is shown.
   */
  pieceTypes?: Record<string, { description?: string; order?: string[]; nameProperty?: string; properties?: Record<string, { label?: string; description?: string; show?: boolean }> }>;
  /** `out: true` on a player property: while its value is true the player is out of the match. */
  state?: { game?: Record<string, { description?: string; show?: boolean }>; player?: Record<string, { description?: string; show?: boolean; out?: boolean }> };
  /**
   * The viewer's choice, never read from a config: the menu's Details switch. On, the table also shows what is technical
   * (internal zones and values, ids, flags) and a card lists every value it holds.
   */
  details?: boolean;
}

export type PlaceRole =
  /** Per-player cards only their owner sees: a row for this seat, backs and a count for the others. */
  | "hand"
  /** Per-player cards every player sees (books, a tableau): a labelled place with its contents. */
  | "public"
  /** A shared stack or open pile. */
  | "pile"
  /** Nothing to play with or read: behind the details toggle. */
  | "internal";

export interface Place {
  key: string;
  inventory: string;
  label: string;
  ownerId?: string;
  role: PlaceRole;
  /** Pieces the seat view holds in this zone, in the zone's own order (a slot the view hides is a back). */
  pieces: { id: string; hidden: boolean }[];
  /** How many pieces the zone holds when the view says; undefined for a zone the view fully hides. */
  count?: number;
  /** Backs to draw: the hidden slots, or the whole count for a count-only zone (a revealed top is one of the count, so one fewer). */
  backs: number;
  /** this seat's view does not list the zone's slots (a count only, or nothing): a deck, not a hand it can read. */
  closed?: boolean;
  /** `pieces` is the one face-up top of a pile, drawn over the rest of it. */
  topRevealed?: boolean;
  /** the view gives this zone in part: `pieces` are the ones it shows; `unlisted` more it only counts (backs with no id). */
  partial?: boolean;
  unlisted?: number;
  /** The spec's one-line description, when it gave one. */
  description?: string;
  /** The config's say on how the zone's face-down pieces are drawn. */
  pile?: "stack" | "fan";
  /** Pieces in this zone that the current prompt offers. */
  offered: string[];
  /** a declared grid inventory as rows and columns (absent for any other structure, or cell keys that are not row:col). */
  grid?: GridModel;
  /** why a grid the creator declared for this place is not drawn (the plain listing stays); absent when it is drawn or none is declared. */
  gridProblem?: string;
}

export interface PlayerBlock {
  id: string;
  label: string;
  self: boolean;
  /** The server's turn names this player, or this seat holds a prompt. */
  turn: boolean;
  eliminated: boolean;
  /** Player values worth showing (a score), "<Label> <value>". */
  values: string[];
  places: Place[];
}

export interface GenericTable {
  /** Other players first, this seat last (the order a card table reads). */
  players: PlayerBlock[];
  /** Shared piles and open places. */
  shared: Place[];
  /** Behind the details toggle. */
  internal: Place[];
  /** Game values ("Asked rank 7") the seat view holds. */
  gameValues: string[];
  /** The game values the config keeps behind the details toggle. */
  gameValuesBehind: string[];
}

/** "bookedCards" -> "Booked cards"; "draw_pile" -> "Draw pile". */
export function humanize(id: string): string {
  const t = id
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim()
    .toLowerCase();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : id;
}

/** The property the player is out of the match by: the player property the config marks `out`, if any. */
export function outProperty(display?: GameDisplay | null): string | undefined {
  return Object.entries(display?.state?.player ?? {}).find(([, spec]) => spec?.out === true)?.[0];
}

/** The lines on a card face: each value the seat view holds, in the spec's own property order when it gave one, labelled as the spec labels it. */
export function pieceLines(
  piece: { typeId: string; faceValue?: number | string; properties?: Record<string, unknown> },
  display?: GameDisplay | null,
  title?: string
): string[] {
  const lines: string[] = [];
  const face = faceOf(piece);
  if (face !== undefined) lines.push(`Face ${face}`);
  const props = piece.properties ?? {};
  const spec = display?.pieceTypes?.[piece.typeId];
  const keys = [...(spec?.order ?? []).filter((k) => k in props), ...Object.keys(props).filter((k) => !(spec?.order ?? []).includes(k))];
  const named = nameProperty(piece.typeId, { display });
  for (const k of keys) {
    const v = props[k];
    if (k === named || !isPlainValue(v)) continue;
    if (!display?.details && hiddenByConfig(spec?.properties?.[k])) continue;
    // A value already shown as the card's title is not said twice.
    if (title !== undefined && String(v) === title) continue;
    lines.push(`${spec?.properties?.[k]?.label ?? humanize(k)} ${plainText(v)}`);
  }
  return lines;
}

/**
 * What a card is called on a layout-less table: the value of the property the config names for its type (nameProperty), else its id.
 * The game's data decides; no card name is ever supplied here, and no property is taken for a name because of what it is called.
 */
export function pieceName(
  pieceId: string,
  piece: { typeId: string; properties?: Record<string, unknown> } | undefined,
  display?: GameDisplay | null
): string {
  if (!piece) return pieceId;
  return nameOf(piece, { display }) ?? pieceId;
}

export { isConcealed };

export interface TableInput {
  view: ProjectedState;
  seat: string;
  display?: GameDisplay | null;
  /** The server's turn: whose input the game is waiting for. */
  actors?: readonly string[];
  /** This seat holds a prompt. */
  holdsPrompt?: boolean;
  /** The match is over: nobody is to move. */
  over?: boolean;
  /** Piece ids the seat's current prompt offers. */
  offered?: readonly string[];
  /**
   * this seat's own state-change frames, oldest first. A pile the spec declares `top-revealed` draws its top card face up
   * when, and only when, these frames establish which card it is and that it is still on top (src/lib/play/top-card.ts). None, or a
   * pile they do not establish, is a back and a count exactly as before. Any game, declared standard card face or not.
   */
  frames?: readonly SeatFrame[];
  /** the stateChangeSeq `view` already holds; a newer inventory:top-changed frame redraws that pile's top before the re-sync. */
  viewSeq?: number;
  /** every id this seat's open piece prompt lists, including pieces the view does not hold (a face-down grid cell). */
  optionIds?: ReadonlySet<string>;
  /** the grids the creator declared in Arrange (game inventory -> columns, rows and the inventories drawn on it). None draws every place as before. */
  grids?: GridDecls;
}

export function buildGenericTable(input: TableInput): GenericTable {
  const { seat, display } = input;
  const details = !!display?.details;
  const view = withTopChanges(input.view, input.frames, input.viewSeq);
  const offered = new Set(input.offered ?? []);
  const zones = placeZones(view, seat);
  const players = Object.keys(view.players ?? {});
  const declared = buildDeclaredGrids(view, input.grids, display, input.optionIds);

  // A per-player inventory is a hand when any player's copy of it is hidden from this seat; public when every copy is visible.
  const hiddenFor = new Map<string, boolean>();
  for (const z of zones) if (z.ownerId !== undefined) hiddenFor.set(z.inventory, (hiddenFor.get(z.inventory) ?? false) || "redacted" in z.data);

  const placeOf = (z: PlacedZone, role: PlaceRole): Place => {
    const d = z.data;
    const slots = slotsOf(d) ?? [];
    const pieces = slots.filter((s): s is { key: string; id: string } => s.id !== null).map((s) => ({ id: s.id, hidden: isConcealed(view.gamepieces?.[s.id]) }));
    const count = countOf(d);
    const redactedCount = "redacted" in d && d.redacted === "count-only" ? d.count : 0;
    const spec = display?.inventories?.[z.inventory];
    // a declared grid wins over the plain listing (only for a game place); the pieces it drew leave the listing of the inventory they came from.
    const mine = z.ownerId === undefined;
    const grid = (mine ? declared.models.get(z.inventory) : undefined) ?? (!("redacted" in d) && d.structure === "grid" ? buildGrid(d, view, display, input.optionIds) : null);
    const gridProblem = mine ? declared.problems.get(z.inventory) : undefined;
    const gone = mine ? declared.drawn.get(z.inventory) : undefined;
    // a partial zone draws exactly the pieces this view shows; the rest are backs, counted only when the view counts them.
    // A stack showing just its position 0 is a pile with a face-up top. Nothing here comes from earlier frames or views.
    const part = partialOf(d);
    if (part) {
      const shown = visibleOf(part);
      const listed = shown.map((v) => ({ id: v.pieceId, hidden: isConcealed(view.gamepieces?.[v.pieceId]) }));
      const kept = gone ? listed.filter((p) => !gone.has(p.id)) : listed;
      const unlisted = unseenOf(part);
      const top = part.structure === "stack" && shown.length === 1 && shown[0].at === 0 && kept.length === 1 && !kept[0].hidden;
      return {
        key: z.key,
        inventory: z.inventory,
        label: spec?.label ?? humanize(z.inventory),
        ownerId: z.ownerId,
        role,
        pieces: kept,
        count,
        backs: unlisted + kept.filter((p) => p.hidden).length,
        partial: true,
        unlisted,
        closed: true,
        ...(top ? { topRevealed: true } : {}),
        ...(spec?.description ? { description: spec.description } : {}),
        offered: kept.filter((p) => offered.has(p.id)).map((p) => p.id),
        ...(gridProblem ? { gridProblem } : {}),
      };
    }
    // a count-only zone the spec declares top-revealed shows its top card face up when this seat's own frames say which card
    // it is (top-card.ts); the count still counts it (a pile of five is five cards, the top included), and the other cards stay backs.
    const topId = redactedCount > 0 && spec?.visibility === "top-revealed" ? topCardOf(input.frames, view, { inventory: z.inventory, ownerId: z.ownerId }) : undefined;
    if (topId && !isConcealed(view.gamepieces?.[topId])) {
      return {
        key: z.key,
        inventory: z.inventory,
        label: spec?.label ?? humanize(z.inventory),
        ownerId: z.ownerId,
        role,
        pieces: [{ id: topId, hidden: false }],
        count,
        backs: Math.max(0, redactedCount - 1),
        topRevealed: true,
        ...(spec?.description ? { description: spec.description } : {}),
        offered: [],
      };
    }
    const left = gone ? pieces.filter((p) => !gone.has(p.id)) : pieces;
    return {
      key: z.key,
      inventory: z.inventory,
      label: spec?.label ?? humanize(z.inventory),
      ownerId: z.ownerId,
      role,
      pieces: left,
      count: gone && count !== undefined && !grid?.sized ? left.length : count,
      backs: redactedCount + left.filter((p) => p.hidden).length,
      ...("redacted" in d ? { closed: true } : {}),
      ...(spec?.description ? { description: spec.description } : {}),
      offered: left.filter((p) => offered.has(p.id)).map((p) => p.id),
      ...(grid ? { grid } : {}),
      ...(gridProblem ? { gridProblem } : {}),
    };
  };

  const make = (z: PlacedZone, role: PlaceRole): Place => {
    const pile = display?.inventories?.[z.inventory]?.pile;
    return { ...placeOf(z, role), ...(pile ? { pile } : {}) };
  };

  const internal: Place[] = [];
  const shared: Place[] = [];
  const byOwner = new Map<string, Place[]>();
  const made: { place: Place; owned: boolean; engine: boolean }[] = [];
  for (const z of zones) {
    if (z.ownerId !== undefined) {
      made.push({ place: make(z, hiddenFor.get(z.inventory) ? "hand" : "public"), owned: true, engine: false });
      continue;
    }
    const hiddenEntirely = "redacted" in z.data && z.data.redacted === "hidden";
    // the server sends nothing at all for a zone it hides entirely, so there is nothing to draw: it stays behind Details.
    const engine = hiddenEntirely;
    made.push({ place: make(z, engine ? "internal" : "pile"), owned: false, engine });
  }

  // A zone stays behind Details only when the config says so (inventories.<id>.show: false). A zone that holds nothing is still
  // a place: it may be where a piece can be put.
  const putAway = new Set<string>();
  for (const { place } of made) if (display?.inventories?.[place.inventory]?.show === false) putAway.add(place.inventory);
  const owners = (id?: string) => (id === undefined ? "" : `${id} `);
  for (const { place: p, owned, engine } of made) {
    // A piece the prompt offers, or a drawn grid, is never put away: its zone stays on the table.
    const keep = p.offered.length > 0 || !!p.grid;
    if (!details && !keep && putAway.has(p.inventory) && !engine) {
      internal.push({ ...p, label: `${owners(p.ownerId)}${p.label}`, role: "internal" });
      continue;
    }
    if (owned) {
      (byOwner.get(p.ownerId!) ?? byOwner.set(p.ownerId!, []).get(p.ownerId!)!).push(p);
      continue;
    }
    // A zone the server hides entirely stays behind Details unless a piece it holds is offered.
    if (p.role === "internal" && p.offered.length === 0) internal.push(p);
    else shared.push({ ...p, role: p.role === "internal" ? "pile" : p.role });
  }

  const turnOf = new Set(input.actors ?? []);
  const out = outProperty(display);
  const blocks: PlayerBlock[] = [...players.filter((p) => p !== seat), ...players.filter((p) => p === seat)].map((id) => {
    const props = view.players[id]?.properties ?? {};
    const values = Object.entries(props)
      .filter((e): e is [string, string | number | boolean] => e[0] !== out && isPlainValue(e[1]))
      .filter(([k]) => details || !hiddenByConfig(display?.state?.player?.[k]))
      .map(([k, v]) => `${humanize(k)} ${plainText(v)}`);
    return {
      id,
      label: id,
      self: id === seat,
      turn: !input.over && (turnOf.has(id) || (id === seat && !!input.holdsPrompt)),
      eliminated: out !== undefined && props[out] === true,
      values,
      places: byOwner.get(id) ?? [],
    };
  });

  const gameEntries = Object.entries(view.gameProperties ?? {}).filter((e): e is [string, string | number | boolean] => isPlainValue(e[1]));
  const text = ([k, v]: [string, string | number | boolean]) => `${humanize(k)} ${plainText(v)}`;
  const gameValues = gameEntries.filter(([k]) => !hiddenByConfig(display?.state?.game?.[k])).map(text);
  const gameValuesBehind = gameEntries.filter(([k]) => hiddenByConfig(display?.state?.game?.[k])).map(text);
  return { players: blocks, shared, internal, gameValues, gameValuesBehind };
}

/** Every piece id the table draws as a card or back, for tests: nothing a seat's view omits is ever named. */
export function drawnPieceIds(t: GenericTable): string[] {
  const all = [...t.players.flatMap((p) => p.places), ...t.shared, ...t.internal];
  return all.flatMap((p) => p.pieces.filter((x) => !x.hidden).map((x) => x.id));
}
