"use client";

// Where a seat's choice row goes. The short choices, a selection's confirm and Cancel, and a clicked piece's action list share
// one row (PinnedFrame, piece-actions.tsx). On a phone that row is pinned to the bottom edge of the screen. At every wider width it is
// drawn inside the player's own hand cell, directly under the cards, when the table has such a cell (the table puts a StripSlot there);
// a table with no such cell keeps the bottom bar. The slot is only a place: nothing here knows a game or sends anything.

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { PHONE_QUERY } from "@/lib/play/open-view";

interface SlotState {
  el: HTMLElement | null;
  setEl: (el: HTMLElement | null) => void;
  phone: boolean;
}

const SlotCtx = createContext<SlotState | undefined>(undefined);

/** True while the window is phone width (open-view.ts PHONE_QUERY). A bounded poll backs the media-query event, which can stay silent in a resized pane. */
export function usePhone(): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const read = () => window.matchMedia(PHONE_QUERY).matches;
    const sync = () => setPhone((cur) => (cur === read() ? cur : read()));
    sync();
    const mq = window.matchMedia(PHONE_QUERY);
    mq.addEventListener?.("change", sync);
    window.addEventListener("resize", sync);
    const timer = window.setInterval(sync, 500);
    return () => {
      mq.removeEventListener?.("change", sync);
      window.removeEventListener("resize", sync);
      window.clearInterval(timer);
    };
  }, []);
  return phone;
}

/** One per seat table: holds the element the hand cell registered. */
export function StripSlotProvider({ children }: { children: ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const phone = usePhone();
  return <SlotCtx.Provider value={{ el, setEl, phone }}>{children}</SlotCtx.Provider>;
}

/**
 * The place under the cards of the choices' cell. Empty (and invisible) until a row is drawn into it; absent outside a provider.
 * Once a row has been drawn, the slot keeps the tallest height it has had (a floor, never a cap), so a selection's row replacing the
 * short choices row (or the reverse) does not move the table below it.
 */
export function StripSlot() {
  const ctx = useContext(SlotCtx);
  const el = ctx?.el;
  useEffect(() => {
    if (!el || typeof ResizeObserver === "undefined") return;
    let tallest = 0;
    const watch = new ResizeObserver(() => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > tallest) {
        tallest = h;
        el.style.minHeight = `${h}px`;
      }
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [el]);
  if (!ctx) return null;
  return <div ref={ctx.setEl} data-strip-slot className="empty:hidden" />;
}

/** The element a choice row is drawn into: the hand cell's slot on a wider screen; null on a phone or with no slot (the bottom bar). */
export function useStripSlot(): HTMLElement | null {
  const ctx = useContext(SlotCtx);
  return ctx && !ctx.phone ? ctx.el : null;
}
