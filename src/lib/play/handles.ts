// An opaque stand-in for the id of a piece this seat cannot read. A piece id can spell the piece ("queen-of-spades-77"), so an id never goes
// into the page for a concealed piece. The page still has to find the piece again when it is clicked or dropped on, so it carries a handle
// that says nothing about the piece: a counter value, handed out in the order pieces are first drawn, only ever resolved back here.
// Memory only, per page load; a handle means nothing to anyone else.

const handles = new Map<string, string>();
const ids = new Map<string, string>();
let next = 0;

/** The handle for a concealed piece's id: the same handle every time for the same id. */
export function handleFor(id: string): string {
  let handle = handles.get(id);
  if (handle === undefined) {
    handle = `h${++next}`;
    handles.set(id, handle);
    ids.set(handle, id);
  }
  return handle;
}

/** The piece id a handle stands for, or undefined for a handle this page never gave out. */
export function idForHandle(handle: string | null | undefined): string | undefined {
  return handle ? ids.get(handle) : undefined;
}

/** The marks that let the page find a piece again: its id, or for a concealed piece only a handle. */
export function pieceMark(id: string, concealed: boolean): { "data-piece": string } | { "data-piece-handle": string } {
  return concealed ? { "data-piece-handle": handleFor(id) } : { "data-piece": id };
}

/** The piece id marked on an element (or the nearest marked ancestor): a plain id, or the id behind a handle. */
export function pieceIdOf(el: Element | null | undefined): string | undefined {
  const marked = el?.closest("[data-piece], [data-piece-handle]");
  if (!marked) return undefined;
  return marked.getAttribute("data-piece") ?? idForHandle(marked.getAttribute("data-piece-handle"));
}
