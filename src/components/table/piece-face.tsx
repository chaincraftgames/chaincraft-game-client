// A piece's face value as the seat view sends it: die pips for
// 1 to 6 when the layout's pieceFaces says "pips", the number or text otherwise. It
// draws a value it is given and nothing else; a piece whose view carries no
// faceValue gets no face.

import { cn } from "@/lib/utils";

/** Pip positions on a 3 x 3 grid (0..8, row by row), for faces 1 to 6. */
const PIPS: Record<number, number[]> = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

export function DieFace({ value, size = 40, className }: { value: number; size?: number; className?: string }) {
  const pips = PIPS[value];
  if (!pips) return <span className={cn("font-semibold", className)}>{value}</span>;
  const r = size / 11;
  const at = (i: number) => ({ cx: (size / 4) * (1 + (i % 3)), cy: (size / 4) * (1 + Math.floor(i / 3)) });
  return (
    <svg data-die-face={value} width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${value}`} className={cn("shrink-0", className)}>
      {pips.map((i) => (
        <circle key={i} {...at(i)} r={r} className="fill-cc-ink" />
      ))}
    </svg>
  );
}

/** A value drawn the layout's way: pips for "pips" (falling back to the number outside 1 to 6), else the number. Text is always written out. */
export function FaceValue({ value, style, size }: { value: number | string; style?: "pips" | "number"; size?: number }) {
  if (typeof value === "string") return <span className="line-clamp-2 max-w-full min-w-0 break-words font-semibold">{value}</span>;
  if (style === "pips") return <DieFace value={value} size={size} />;
  return <span className="font-semibold">{value}</span>;
}
