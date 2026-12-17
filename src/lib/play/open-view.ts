// the readable table's opening view on a phone. The page above the table (header, Options, the seat switcher) is about a
// phone screen tall, so the first sync used to open on that and leave the hand below the fold. At phone width the page now scrolls the
// table to the top of the screen once, when the match first has a table on screen, and only if the person has not scrolled yet; and
// the controlled seat's hand row, which scrolls sideways, is moved once so that its first playable card (the one the open prompt offers)
// is in view. Wider screens are untouched. Nothing here reads a game: it moves the page, it does not change what the table shows or sends.

/** The phone line (globals.css): 480 css px and below. */
export const PHONE_QUERY = "(max-width: 480px)";

/** A little air above the table's first block. */
export const OPEN_MARGIN = 8;

export interface OpenViewInput {
  phone: boolean;
  /** Where the page is scrolled to now. */
  scrollY: number;
  /** The table's top edge relative to the document, or undefined when no readable table is drawn. */
  tableTop: number | undefined;
}

/** The scroll position to move to, or undefined to leave the page where it is. */
export function openViewTarget(input: OpenViewInput): number | undefined {
  if (!input.phone || input.tableTop === undefined) return undefined;
  // A person who already scrolled keeps their place; a table already at the top of the screen needs no move.
  if (input.scrollY > OPEN_MARGIN) return undefined;
  const to = Math.max(0, Math.round(input.tableTop - OPEN_MARGIN));
  return to > input.scrollY ? to : undefined;
}

export interface RowReveal {
  rowLeft: number;
  rowRight: number;
  scrollLeft: number;
  cardLeft: number;
  cardRight: number;
}

/** Where to scroll a sideways row so the card is in view (a little air at its left), or undefined when it already is. */
export function rowRevealTarget(i: RowReveal): number | undefined {
  if (i.cardLeft >= i.rowLeft && i.cardRight <= i.rowRight) return undefined;
  return Math.max(0, Math.round(i.scrollLeft + (i.cardLeft - i.rowLeft) - OPEN_MARGIN));
}

/**
 * Reads the page, moves it (instantly) when openViewTarget says to, then brings the first offered card of the controlled seat's hand
 * into view in its row. Reports whether the page moved. Phone width only; nothing here reads a game or sends anything.
 */
export function scrollTableToTop(doc: Document, win: Window): boolean {
  const table = doc.querySelector("[data-generic-table]");
  const phone = typeof win.matchMedia === "function" && win.matchMedia(PHONE_QUERY).matches;
  const to = openViewTarget({ phone, scrollY: win.scrollY, tableTop: table ? table.getBoundingClientRect().top + win.scrollY : undefined });
  if (to === undefined) return false;
  win.scrollTo(0, to);
  const card = table?.querySelector<HTMLElement>("[data-self] [data-role='hand'] [data-offered]");
  const row = card?.parentElement;
  if (card && row && row.scrollWidth > row.clientWidth) {
    const r = row.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    const left = rowRevealTarget({ rowLeft: r.left, rowRight: r.right, scrollLeft: row.scrollLeft, cardLeft: c.left, cardRight: c.right });
    if (left !== undefined) row.scrollLeft = left;
  }
  return true;
}
