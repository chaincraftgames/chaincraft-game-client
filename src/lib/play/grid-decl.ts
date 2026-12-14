// The declared-grid shapes a client config may carry (config.grids): places the game says to draw as a board. Pure types, no file access.
// Game-scope inventory ids and property ids only. Never a piece id, a seat or any match state.

/**
 * `columns` and `rows` are numeric piece properties of the inventory's own pieces; `pieces` are other game-scope inventories drawn on its cells.
 */
export interface GridDecl {
  columns: string;
  rows: string;
  pieces: string[];
  /**
   * the board's size when the game keeps positions only as two numeric properties of its pieces (no tile pieces): every cell is drawn,
   * counting from `first` (0 or 1), and each piece stands on the cell its own two numbers name. Absent: the place's own pieces are the cells.
   */
  size?: GridSize;
  /**
   * which two inputs of an action answer the column and the row, by input id (the key is an action id, or "*" for any action).
   * With it, picking a piece up asks the engine which (column, row) pairs it would take and lights those cells.
   */
  answers?: GridAnswers;
  /**
   * property ids (up to 6) of the pieces drawn on the cells, shown under the piece's name in its cell. Chosen per game, never guessed; the two position
   * properties (`columns` and `rows`) are never among them. Absent: the cell shows the name only, as before.
   */
  show?: string[];
  /** "card" draws the cells in the table's own card proportion (taller than wide); absent or "square": as before. */
  cellShape?: CellShape;
}
export type CellShape = "square" | "card";
export interface GridSize {
  columns: number;
  rows: number;
  first: 0 | 1;
}
export type GridAnswers = Record<string, { column: string; row: string }>;
export type GridDecls = Record<string, GridDecl>;
export interface SavedGrids {
  savedAt: string;
  inventories: GridDecls;
}
