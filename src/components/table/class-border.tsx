// A card's class border: a band of the class color just inside the
// card's own border. The border, hover and focus outline stay exactly as they
// were, so a selected card (green border) and a focused one (the browser's
// outline) read the same as before. No color, no band: the existing grey card.

export function ClassBorder({ color }: { color: string | undefined }) {
  if (!color) return null;
  return (
    <span
      aria-hidden="true"
      data-class-border={color}
      className="pointer-events-none absolute inset-0"
      style={{ boxShadow: `inset 0 0 0 3px ${color}` }}
    />
  );
}
