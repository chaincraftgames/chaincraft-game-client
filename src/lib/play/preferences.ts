// How the selected card is marked on the table: one fixed color, the --cc-select token (src/theme.css). There is no viewer choice for it.

/** The selected card's border and glow. */
export const DEFAULT_SELECTION_COLOR = "var(--cc-green)";

/** The selection color for rendering. */
export function useSelectionColor(): string {
  return DEFAULT_SELECTION_COLOR;
}
