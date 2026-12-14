// Which property names a piece. The client knows no game's property names, so a piece is named by the property the
// game itself calls its name: an id of "name", or one that ends in "Name" ("cardName", "heroName"), or whose spec
// label is "Name" or ends in " name". The first such property with a readable text value wins; an exact "name" wins
// over the others. A layout's pieceTitle map (src/lib/play/place.ts) stays the fallback for a piece with none.

type Labels = Record<string, { label?: string }> | undefined;

const ID_NAME = /^name$|[a-z0-9]Name$|[_-]name$/;
const LABEL_NAME = /^name$|\sname$/;

/** The property of `props` that names the piece, or undefined when none holds a readable text. */
export function nameKey(props: Record<string, unknown> | undefined, labels?: Labels): string | undefined {
  if (!props) return undefined;
  let found: string | undefined;
  for (const [k, v] of Object.entries(props)) {
    if (typeof v !== "string" || !v.trim()) continue;
    if (k === "name") return k;
    const label = (labels?.[k]?.label ?? "").trim().toLowerCase();
    if (!found && (ID_NAME.test(k) || LABEL_NAME.test(label))) found = k;
  }
  return found;
}

/** The text that names the piece, or undefined. */
export function nameOf(props: Record<string, unknown> | undefined, labels?: Labels): string | undefined {
  const k = nameKey(props, labels);
  const v = k === undefined ? undefined : props?.[k];
  return typeof v === "string" ? v : undefined;
}
