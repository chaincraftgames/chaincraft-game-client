"use client";

// Arrange your hand (pure rules in src/lib/play/hand-order.ts).
//
// Drag your own visible cards left or right, or pick a sort order from the one Arrange menu. It is a per-seat view preference held in this tab
// (sessionStorage, so a reload keeps it; a seat's order is its own, so switching seats and back keeps each one). It is
// never sent to the engine: nothing here imports a transport, and releasing a drag changes only the order drawn.
// The drag is pointer-driven (lib/play/touch-reorder.ts), independent of the table's card-first drag (dnd-kit), which stays
// off the cards of any table that has it; there the hand is not rearranged.

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { humanize } from "@/lib/play/generic-table";
import type { NameSource } from "@/lib/play/piece-name";
import { isOwnHand, moveTo, orderPieces, sortIds, sortOptions } from "@/lib/play/hand-order";
import { startHoldDrag, type HoldDragOptions } from "@/lib/play/touch-reorder";
import type { ProjectedState } from "@chaincraftgames/protocol";

type Orders = Record<string, string[]>;
const keyOf = (seat: string, inventory: string) => `${seat}|${inventory}`;
const storeKey = (session: string) => `chaincraft.handOrder:${session}`;

function load(session: string): Orders {
  try {
    const raw = sessionStorage.getItem(storeKey(session));
    const v = raw ? (JSON.parse(raw) as unknown) : {};
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Orders) : {};
  } catch {
    return {};
  }
}

export interface HandArrangeStore {
  /** The seat being shown. */
  seat: string;
  orders: Orders;
  set: (seat: string, inventory: string, ids: string[]) => void;
}

const Ctx = createContext<HandArrangeStore | undefined>(undefined);

/** One match's hand orders, in this tab. Wrap the tables with HandArrangeProvider; outside it nothing is rearranged. */
export function HandArrangeProvider({ session, seat, children }: { session: string; seat: string; children: ReactNode }) {
  const [orders, setOrders] = useState<Orders>(() => (typeof sessionStorage === "undefined" ? {} : load(session)));
  const set = useCallback(
    (s: string, inventory: string, ids: string[]) =>
      setOrders((cur) => {
        const next = { ...cur, [keyOf(s, inventory)]: ids };
        try {
          sessionStorage.setItem(storeKey(session), JSON.stringify(next));
        } catch {
          /* the order stays in memory for this render */
        }
        return next;
      }),
    [session]
  );
  const value = useMemo(() => ({ seat, orders, set }), [seat, orders, set]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export type RowDragProps = Pick<React.HTMLAttributes<HTMLElement>, "onPointerDown"> & { "data-arrange"?: string };

/**
 * The drawn order and the controls for one zone. `enabled` is false for a zone that is not this seat's own visible hand
 * (or a table with its own card drag): the ids come back as given and there is no bar.
 */
export function useHandRow(opts: {
  inventory: string;
  ownerId: string | undefined;
  ids: readonly string[];
  view: ProjectedState;
  titleOf: (id: string) => string;
  /** where the config names a piece's name property, so the sort menu does not offer it twice. */
  naming?: NameSource | null;
  enabled?: boolean;
  /** on a declared grid, what lifting a card and releasing it outside the hand mean (see touch-reorder.ts). Absent: the hand drag is exactly as it was. */
  gridDrag?: (id: string) => Pick<HoldDragOptions, "lift" | "end"> | undefined;
}): { active: boolean; ids: string[]; bar: ReactNode; dragProps: (id: string) => RowDragProps | undefined } {
  const store = useContext(Ctx);
  const { inventory, ownerId, ids, view, titleOf } = opts;
  const on = !!store && opts.enabled !== false && ownerId !== undefined && ownerId === store.seat && ids.length > 0 && isOwnHand(view, ownerId, inventory);
  if (!on || !store || ownerId === undefined) return { active: false, ids: [...ids], bar: null, dragProps: () => undefined };
  const ordered = orderPieces(ids, store.orders[keyOf(ownerId, inventory)]);
  const options = sortOptions(ordered, view, humanize, opts.naming);
  const write = (next: string[]) => store.set(ownerId, inventory, next);
  const bar =
    ordered.length < 2 ? null : (
      <div data-arrange-bar className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline" data-arrange-menu>
              Arrange
              <ChevronDown aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="rounded-none">
            {options.map((o) => (
              <DropdownMenuItem
                key={o.key.kind === "title" ? "title" : `property:${o.key.property}`}
                data-arrange-sort={o.key.kind === "title" ? "title" : o.key.property}
                onSelect={() => write(sortIds(ordered, view, o.key, titleOf))}
              >
                {o.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="text-cc-muted">or drag cards (on a phone, press and hold first). Only your own view; nothing is sent to the game.</span>
      </div>
    );
  const dragProps = (id: string): RowDragProps => ({
    "data-arrange": id,
    // a mouse drags at once, a finger or pen presses and holds first (lib/play/touch-reorder.ts). The dragged card's gap
    // moves with the pointer and the cards on either side ease apart; the drop commits one new view order. No game submission is involved.
    onPointerDown: (e) => {
      const grid = opts.gridDrag?.(id);
      if (ordered.length > 1 || grid) {
        startHoldDrag(e, {
          id,
          ids: ordered,
          // The new order is drawn before the drag's temporary styles are removed, so the card never flashes back to its old place.
          commit: (from, to) => flushSync(() => write(moveTo(ordered, from, to))),
          ...grid,
        });
      }
    },
  });
  return { active: true, ids: ordered, bar, dragProps };
}
