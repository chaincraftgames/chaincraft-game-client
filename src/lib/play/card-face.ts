
import { nameOf } from "@/lib/play/piece-name";// the optional standard playing-card face (display only). Pure: from one piece as the seat view holds it and
// the layout's declaration for that piece type, either a standard card (rank, suit, its spoken name) or null, which
// means "draw the piece the plain way, exactly as before".
//
// The spec and engine own everything about a deck: its size, Ace's value, scoring, legal moves. This file reads two
// property values the seat view already carries and says how to draw them. It never infers a card from a title, a
// description, a piece name or an id, and it never reads a value the view does not hold.

export const SUITS = ["clubs", "diamonds", "hearts", "spades"] as const;
export type Suit = (typeof SUITS)[number];
export const RANK_NAMES = ["ace", "jack", "queen", "king"] as const;
export type RankName = (typeof RANK_NAMES)[number];

/**
 * The layout's `standardCardFace` entry for one piece type: which visible properties hold rank and suit, and the
 * mapping where the game's encoding needs one. Numerals 2 to 10 draw as themselves; every other rank must be named.
 */
export interface StandardCardFaceMap {
  /** The piece property holding the rank. */
  rank: string;
  /** The piece property holding the suit. */
  suit: string;
  /** Rank value (as text) -> "ace" | "jack" | "queen" | "king": Go Fish writes {"1":"ace","11":"jack",...}, Hearts {"14":"ace",...}. */
  ranks?: Record<string, RankName>;
  /** Suit value -> "clubs" | "diamonds" | "hearts" | "spades", for a game that encodes suits otherwise (default: the four names themselves). */
  suits?: Record<string, Suit>;
}

/** Piece type id -> its standard card face declaration. */
export type StandardCardFaces = Record<string, StandardCardFaceMap>;

export interface StandardCard {
  /** What the corners say: "A", "7", "10", "J", "Q", "K". */
  label: string;
  suit: Suit;
  /** Spoken name: "Jack of clubs", "7 of hearts". */
  name: string;
  red: boolean;
}

const RANK_LABEL: Record<RankName, string> = { ace: "A", jack: "J", queen: "Q", king: "K" };
const RANK_WORD: Record<RankName, string> = { ace: "Ace", jack: "Jack", queen: "Queen", king: "King" };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/** True when the declaration for one piece type is well formed (the layout parser's check). */
export function validStandardCardFaceMap(v: unknown): v is StandardCardFaceMap {
  if (!isRecord(v) || !isString(v.rank) || !isString(v.suit) || v.rank === v.suit) return false;
  const inSet = (m: unknown, allowed: readonly string[]) => m === undefined || (isRecord(m) && Object.values(m).every((x) => typeof x === "string" && allowed.includes(x)));
  return inSet(v.ranks, RANK_NAMES) && inSet(v.suits, SUITS);
}

/**
 * The layout's declarations that are in force: a piece type the layout also gives an explicit custom appearance
 * (`pieceFaces`) keeps that appearance, so the preset never applies to it. null when nothing is left.
 */
export function layoutCardFaces(layout: { standardCardFace?: StandardCardFaces; pieceFaces?: Record<string, unknown> } | null | undefined): StandardCardFaces | null {
  const declared = layout?.standardCardFace;
  if (!declared) return null;
  const kept = Object.entries(declared).filter(([type]) => !layout?.pieceFaces || !(type in layout.pieceFaces));
  return kept.length ? Object.fromEntries(kept) : null;
}

/**
 * The standard card a piece draws as, or null. Null (the plain card) when: the layout declares nothing for the piece's
 * type; the view carries a name (a custom name is an explicit appearance and wins); the view lacks either
 * property (nothing is drawn from what the seat may not see); the rank is not a numeral 2 to 10 and not named in
 * `ranks`; or the suit is not one of the four.
 */
export function resolveStandardCard(
  piece: { typeId: string; properties?: Record<string, unknown> } | undefined | null,
  faces: StandardCardFaces | undefined | null
): StandardCard | null {
  if (!piece || !faces) return null;
  const map = faces[piece.typeId];
  if (!map) return null;
  const props = piece.properties ?? {};
  if (nameOf(props)) return null;
  const rawRank = props[map.rank];
  const rawSuit = props[map.suit];
  if (typeof rawRank !== "number" && typeof rawRank !== "string") return null;
  if (typeof rawSuit !== "string") return null;
  const rankKey = String(rawRank);
  const rankName = Object.prototype.hasOwnProperty.call(map.ranks ?? {}, rankKey) ? map.ranks![rankKey] : undefined;
  let label: string;
  let word: string;
  if (rankName) {
    label = RANK_LABEL[rankName];
    word = RANK_WORD[rankName];
  } else if (/^(?:[2-9]|10)$/.test(rankKey)) {
    label = rankKey;
    word = rankKey;
  } else return null;
  const mapped = Object.prototype.hasOwnProperty.call(map.suits ?? {}, rawSuit) ? map.suits![rawSuit] : rawSuit;
  if (!(SUITS as readonly string[]).includes(mapped)) return null;
  const suit = mapped as Suit;
  return { label, suit, name: `${word} of ${suit}`, red: suit === "hearts" || suit === "diamonds" };
}
