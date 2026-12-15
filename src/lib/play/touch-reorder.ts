// drag to rearrange your hand, with a mouse, a finger or a pen. Pure DOM, no React, no transport: it only calls `commit(from, to)`,
// which the hand's own arrange hook turns into a new view order. Nothing here can send a move.
//
//   - A mouse starts a drag once it has moved MOUSE_SLOP px with the button down. A finger or pen waits HOLD_MS first; if it moves more than SLOP before that
//     (a swipe) nothing happens and the page scrolls as usual. A press that never becomes a drag is a plain tap or click: the card's own click runs.
//   - While dragging, a copy of the card follows the pointer, with the point you grabbed staying under it. The card's own place in the row is left as a
//     blank space (the gap), and it moves: the cards on either side of where the card would land ease apart (FLIP, `order` plus a transform) so the gap
//     is always exactly one card, wherever the hand wraps. Where the gap is depends only on where the pointer is, so a pointer that stops changes nothing.
//   - Releasing over the hand lands the card in the gap (the copy slides into it first); Escape, or releasing outside the hand, puts everything back.
//   - The click that follows a drag is swallowed, so releasing never selects a card or opens a card's action list, and never reaches the game.

export const HOLD_MS = 350;
export const SLOP = 10;
export const MOUSE_SLOP = 4;
const EDGE = 44;
/** How far outside the hand's box a release still counts as over the hand. */
export const OUTSIDE = 24;
const EASE_MS = 160;
const LAND_MS = 120;

export interface HoldDragOptions {
  id: string;
  /** The ids of the hand, in the hand's drawn order. */
  ids: readonly string[];
  /** Move `from` to the place `to` holds (the hand's order helper). Called once, on a drop that changes the order. */
  commit: (from: string, to: string) => void;
  /**
   * the drag began (the card is lifted), and where it ended. `outside` is a release that is not over the hand:
   * the caller decides what that is (a lit cell is a move, anything else nothing). `hand` is a release over the hand (the order commits as always), `cancel` anything else.
   * Neither can change what the drag does to the hand.
   */
  lift?: () => void;
  end?: (x: number, y: number, where: "hand" | "outside" | "cancel") => void;
}

type PointerLike = { pointerType: string; isPrimary: boolean; pointerId: number; clientX: number; clientY: number; currentTarget: EventTarget | null; button?: number };

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The slot whose box is nearest the point (0 distance inside a box); the lower index wins a tie. Pure. */
export function slotAt(slots: readonly Box[], x: number, y: number): number {
  let best = 0;
  let bestD = Infinity;
  slots.forEach((s, i) => {
    const dx = Math.max(s.left - x, 0, x - (s.left + s.width));
    const dy = Math.max(s.top - y, 0, y - (s.top + s.height));
    const d = Math.hypot(dx, dy);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/** The order with `from` taken out and put back at `slot` (the place a card dropped on that slot takes). Pure. */
export function previewOrder(ids: readonly string[], from: string, slot: number): string[] {
  if (!ids.includes(from)) return [...ids];
  const rest = ids.filter((x) => x !== from);
  rest.splice(Math.max(0, Math.min(slot, rest.length)), 0, from);
  return rest;
}

const ARR = "data-arrange";

function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let n: HTMLElement | null = el.parentElement; n; n = n.parentElement) {
    const ox = n.ownerDocument.defaultView?.getComputedStyle(n).overflowX;
    if ((ox === "auto" || ox === "scroll") && n.scrollWidth > n.clientWidth + 1) return n;
  }
  return null;
}

/** One drag at a time on the page. */
let busy = false;

/** Start a press on a card. Returns a function that cancels it (used by tests); undefined when it does not apply. */
export function startHoldDrag(e: PointerLike, opts: HoldDragOptions): (() => void) | undefined {
  const mouse = e.pointerType === "mouse";
  if (busy || !e.isPrimary || (mouse && e.button !== undefined && e.button !== 0)) return undefined;
  const target = e.currentTarget as HTMLElement | null;
  const found = target?.ownerDocument;
  const view = found?.defaultView;
  const home = target?.parentElement;
  if (!target || !found || !view || !home) return undefined;
  const el: HTMLElement = target, doc: Document = found, win: Window = view, container: HTMLElement = home;
  const pid = e.pointerId, sx = e.clientX, sy = e.clientY;
  const ids = [...opts.ids];
  const from = opts.id;
  const origin = ids.indexOf(from);
  if (origin < 0) return undefined;
  const kids = () => Array.from(container.children) as HTMLElement[];
  const byId = new Map<string, HTMLElement>();
  for (const k of kids()) {
    const id = k.getAttribute(ARR);
    if (id) byId.set(id, k);
  }
  if (!ids.every((id) => byId.has(id)) || byId.get(from) !== el) return undefined;
  const reduce = !!win.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const ease = reduce ? 0 : EASE_MS;

  busy = true;
  let phase: "pending" | "dragging" | "cancelled" | "landing" | "done" = "pending";
  let x = sx, y = sy, raf = 0, hold = 0, landTimer = 0, cur = origin;
  let scroller: HTMLElement | null = null;
  let base: HTMLElement = container;
  let slots: Box[] = [];
  let ghost: HTMLElement | null = null;
  let gx = 0, gy = 0;
  const saved = new Map<HTMLElement, string>();

  const baseBox = () => {
    const r = base.getBoundingClientRect();
    return { l: r.left - base.scrollLeft, t: r.top - base.scrollTop };
  };
  const insideHand = (px: number, py: number) => {
    const r = container.getBoundingClientRect();
    let left = r.left, right = r.right;
    if (scroller && scroller !== container) {
      const s = scroller.getBoundingClientRect();
      left = Math.max(left, s.left);
      right = Math.min(right, s.right);
    }
    return px >= left - OUTSIDE && px <= right + OUTSIDE && py >= r.top - OUTSIDE && py <= r.bottom + OUTSIDE;
  };

  const blockScroll = (ev: TouchEvent) => {
    if (phase === "dragging" && ev.cancelable) ev.preventDefault();
  };
  const noMenu = (ev: Event) => ev.preventDefault();
  const noNativeDrag = (ev: Event) => ev.preventDefault(); // an image or link inside a card must not start the browser's own drag
  const swallowClick = () => {
    const eat = (ev: Event) => {
      ev.stopPropagation();
      ev.preventDefault();
    };
    win.addEventListener("click", eat, true);
    win.setTimeout(() => win.removeEventListener("click", eat, true), 600);
  };

  /** Draw the hand in `order`, easing every card from where it is drawn now to where it goes (FLIP). */
  const draw = (order: readonly string[]) => {
    const all = kids();
    const pos = ids.map((id) => all.indexOf(byId.get(id)!)).sort((a, b) => a - b);
    const mine = ids.map((id) => byId.get(id)!);
    const first = mine.map((m) => m.getBoundingClientRect());
    order.forEach((id, j) => {
      byId.get(id)!.style.order = String(pos[j]);
    });
    mine.forEach((m) => {
      m.style.transition = "none";
      m.style.transform = "";
    });
    const last = mine.map((m) => m.getBoundingClientRect());
    mine.forEach((m, i) => {
      if (m === el || ease === 0) return;
      const dx = first[i].left - last[i].left, dy = first[i].top - last[i].top;
      if (dx || dy) m.style.transform = `translate(${dx}px, ${dy}px)`;
    });
    void container.offsetWidth; // the start positions are painted before the move begins
    mine.forEach((m) => {
      if (m === el || ease === 0) return;
      m.style.transition = `transform ${ease}ms ease`;
      m.style.transform = "";
    });
  };

  const aim = () => {
    const b = baseBox();
    const s = insideHand(x, y) ? slotAt(slots, x - b.l, y - b.t) : origin;
    if (s !== cur) {
      cur = s;
      draw(previewOrder(ids, from, s));
    }
    return s;
  };

  /** Everything back as the page drew it, the copy gone. */
  const restore = () => {
    win.clearTimeout(hold);
    win.clearTimeout(landTimer);
    if (raf) win.cancelAnimationFrame(raf);
    for (const k of kids()) {
      if (saved.has(k)) k.style.order = saved.get(k)!;
      if (byId.get(k.getAttribute(ARR) ?? "") === k) {
        k.style.transition = "";
        k.style.transform = "";
      }
    }
    ghost?.remove();
    ghost = null;
    el.removeAttribute("data-arrange-lifted");
    doc.body.removeAttribute("data-arranging");
  };
  const unlisten = () => {
    win.removeEventListener("pointermove", onMove);
    win.removeEventListener("pointerup", onUp);
    win.removeEventListener("pointercancel", onCancel);
    win.removeEventListener("touchmove", blockScroll);
    win.removeEventListener("keydown", onKey, true);
    win.removeEventListener("blur", onBlur);
    el.removeEventListener("contextmenu", noMenu);
    el.removeEventListener("dragstart", noNativeDrag);
  };
  let lifted = false;
  let ended = false;
  const end = (where: "hand" | "outside" | "cancel") => {
    if (!lifted || ended) return;
    ended = true;
    try {
      opts.end?.(x, y, where);
    } catch {
      /* the hand's own drag never depends on it */
    }
  };
  const finish = () => {
    end("cancel");
    restore();
    unlisten();
    phase = "done";
    busy = false;
  };

  const begin = () => {
    if (phase !== "pending") return;
    scroller = scrollerOf(el);
    base = scroller ?? container;
    const b = baseBox();
    const mine = ids.map((id) => byId.get(id)!);
    slots = mine.map((m) => {
      const r = m.getBoundingClientRect();
      return { left: r.left - b.l, top: r.top - b.t, width: r.width, height: r.height };
    });
    kids().forEach((k, i) => {
      saved.set(k, k.style.order);
      k.style.order = String(i);
    });
    const r = el.getBoundingClientRect();
    gx = sx - r.left;
    gy = sy - r.top;
    ghost = el.cloneNode(true) as HTMLElement;
    for (const n of [ghost, ...Array.from(ghost.querySelectorAll<HTMLElement>("*"))]) {
      n.removeAttribute("id");
      n.removeAttribute("data-piece");
      n.removeAttribute("data-piece-handle");
      n.removeAttribute("data-arrange");
    }
    ghost.setAttribute("data-arrange-ghost", "");
    ghost.setAttribute("aria-hidden", "true");
    ghost.tabIndex = -1;
    ghost.style.cssText += `;position:fixed;left:0;top:0;width:${r.width}px;height:${r.height}px;margin:0;z-index:2147483000;pointer-events:none;transform:translate(${x - gx}px, ${y - gy}px);transition:none;`;
    doc.body.append(ghost);
    el.setAttribute("data-arrange-lifted", "");
    doc.body.setAttribute("data-arranging", "");
    phase = "dragging";
    lifted = true;
    try {
      opts.lift?.();
    } catch {
      /* the hand's own drag never depends on it */
    }
    try {
      win.navigator.vibrate?.(12);
    } catch {
      /* not everywhere */
    }
    raf = win.requestAnimationFrame(tick);
    aim();
  };

  let lastScroll = -1;
  const tick = () => {
    raf = 0;
    if (phase !== "dragging") return;
    if (!el.isConnected) {
      cancel();
      return;
    }
    const sc = scroller;
    if (sc) {
      const r = sc.getBoundingClientRect();
      if (x < r.left + EDGE) sc.scrollLeft -= 10;
      else if (x > r.right - EDGE) sc.scrollLeft += 10;
    }
    const at = base.scrollLeft + base.scrollTop * 4096;
    if (at !== lastScroll) {
      lastScroll = at;
      aim(); // the hand scrolled under a still pointer: the slot under it may now be a different one
    }
    raf = win.requestAnimationFrame(tick);
  };

  /** Put everything back; the release (or Escape) is still to come, and is not a tap. */
  function cancel() {
    if (phase !== "dragging") return;
    end("cancel");
    restore();
    phase = "cancelled";
  }

  function onMove(ev: PointerEvent) {
    if (ev.pointerId !== pid) return;
    x = ev.clientX;
    y = ev.clientY;
    if (phase === "pending") {
      if (Math.hypot(x - sx, y - sy) > (mouse ? MOUSE_SLOP : SLOP)) {
        if (mouse) begin();
        else finish(); // a swipe, not a hold: the page scrolls
      }
      return;
    }
    if (phase === "dragging") {
      if (ghost) ghost.style.transform = `translate(${x - gx}px, ${y - gy}px)`;
      aim();
    }
  }
  function onUp(ev: PointerEvent) {
    if (ev.pointerId !== pid) return;
    x = ev.clientX;
    y = ev.clientY;
    if (phase === "pending") {
      finish(); // a tap or click: the card's own click runs
      return;
    }
    if (phase === "cancelled") {
      swallowClick();
      finish();
      return;
    }
    if (phase !== "dragging") return;
    const inside = insideHand(x, y);
    const slot = aim();
    end(inside ? "hand" : "outside");
    swallowClick(); // a drag's release is never a tap
    win.removeEventListener("pointermove", onMove);
    if (!inside || slot === origin) {
      finish();
      return;
    }
    // Land: the copy slides into the gap, then the new order is committed and the temporary styles go in the same turn.
    phase = "landing";
    el.style.transition = "none";
    el.style.transform = "";
    const g = el.getBoundingClientRect();
    if (ghost) {
      ghost.style.transition = reduce ? "none" : `transform ${LAND_MS}ms ease-out`;
      ghost.style.transform = `translate(${g.left}px, ${g.top}px)`;
    }
    landTimer = win.setTimeout(
      () => {
        const to = ids[slot];
        try {
          opts.commit(from, to);
        } finally {
          finish();
        }
      },
      reduce ? 0 : LAND_MS
    );
  }
  function onCancel(ev: PointerEvent) {
    if (ev.pointerId === pid && phase !== "landing") finish();
  }
  function onKey(ev: KeyboardEvent) {
    if (ev.key !== "Escape" || phase !== "dragging") return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    cancel();
  }
  function onBlur() {
    if (phase === "dragging") cancel();
  }

  if (!mouse) {
    el.addEventListener("contextmenu", noMenu);
    hold = win.setTimeout(begin, HOLD_MS);
  }
  el.addEventListener("dragstart", noNativeDrag);
  win.addEventListener("pointermove", onMove);
  win.addEventListener("pointerup", onUp);
  win.addEventListener("pointercancel", onCancel);
  win.addEventListener("touchmove", blockScroll, { passive: false });
  win.addEventListener("keydown", onKey, true);
  win.addEventListener("blur", onBlur);
  return () => {
    if (phase !== "done") finish();
  };
}
