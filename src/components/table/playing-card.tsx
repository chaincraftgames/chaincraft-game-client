// the standard playing-card face, drawn in code (no image files). Pure display of a StandardCard that
// src/lib/play/card-face.ts resolved from the seat view: rank and suit in two corners, one suit symbol in the middle.
// The artwork is a physical card, so it keeps its own white paper and ink in a light or a dark page; red for hearts and
// diamonds, near-black for clubs and spades. It is hidden from assistive tech: the button that holds it carries the
// spoken name ("Jack of clubs"), and it never draws anything the seat view did not hand over.

import type { Suit, StandardCard } from "@/lib/play/card-face";

const PAPER = "var(--cc-card-paper)";
const INK_RED = "var(--cc-card-red)";
const INK_DARK = "var(--cc-card-ink)";

/** Suit shapes on a 20 x 20 box, drawn from paths and circles only (no font glyphs, so they look the same everywhere). */
function SuitShape({ suit }: { suit: Suit }) {
  switch (suit) {
    case "hearts":
      return <path d="M10 17.5C10 17.5 2 12 2 6.6C2 3.9 4 2.4 6.2 2.4C8 2.4 9.3 3.5 10 5C10.7 3.5 12 2.4 13.8 2.4C16 2.4 18 3.9 18 6.6C18 12 10 17.5 10 17.5Z" />;
    case "diamonds":
      return <path d="M10 1.5L17 10L10 18.5L3 10Z" />;
    case "spades":
      return (
        <path d="M10 1.8C10 1.8 2 7.8 2 12C2 14.5 4 16 6 16C7.7 16 9.1 15.2 9.6 14C9.5 16 8.8 17.5 7.4 18.5H12.6C11.2 17.5 10.5 16 10.4 14C10.9 15.2 12.3 16 14 16C16 16 18 14.5 18 12C18 7.8 10 1.8 10 1.8Z" />
      );
    case "clubs":
      return (
        <g>
          <circle cx="10" cy="5.9" r="3.9" />
          <circle cx="5.6" cy="12" r="3.9" />
          <circle cx="14.4" cy="12" r="3.9" />
          <path d="M10 10L7.6 18.5H12.4Z" />
        </g>
      );
  }
}

function Suit({ suit, x, y, size }: { suit: Suit; x: number; y: number; size: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size / 20})`}>
      <SuitShape suit={suit} />
    </g>
  );
}

/** One corner: the rank over a small suit mark, centred on x = 9. */
function Corner({ card }: { card: StandardCard }) {
  return (
    <>
      <text x="9" y="15.5" textAnchor="middle" fontSize={card.label.length > 1 ? 12.5 : 14.5} fontWeight="700" fontFamily="ui-sans-serif, system-ui, sans-serif">
        {card.label}
      </text>
      <Suit suit={card.suit} x={3.5} y={18} size={11} />
    </>
  );
}

export function PlayingCardFace({ card, className }: { card: StandardCard; className?: string }) {
  return (
    <svg
      data-standard-card={card.name}
      viewBox="0 0 70 98"
      width="100%"
      height="100%"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={{ display: "block", fill: card.red ? INK_RED : INK_DARK, color: card.red ? INK_RED : INK_DARK }}
    >
      <rect width="70" height="98" style={{ fill: PAPER }} />
      <Corner card={card} />
      {/* The second corner is upright at the top right (not turned over at the bottom): a turned 9 reads as a 6. */}
      <g transform="translate(52 0)">
        <Corner card={card} />
      </g>
      <Suit suit={card.suit} x={17.5} y={31.5} size={35} />
    </svg>
  );
}
