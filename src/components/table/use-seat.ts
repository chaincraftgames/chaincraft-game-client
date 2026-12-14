"use client";

// One seat's connection: its socket (src/lib/play/transport.ts), its log wiring (src/lib/play/log.ts), reconnect when the page comes
// back (src/lib/play/reconnect.ts), and the automatic Ready. The transport retries a lost connection on its own with a growing delay and
// ends in a "gone" state when the server says the seat or the match no longer exists.

import { useEffect, useRef, useState } from "react";

import { recordTransport, watchPage, type MatchLog } from "@/lib/play/log";
import { reconnectOnReturn } from "@/lib/play/reconnect";
import { markReadyOnce, type SeatIdentity } from "@/lib/play/seat";
import { openSeat, type Seat, type SeatState } from "@/lib/play/transport";

export function useSeat(session: string, base: string, identity: SeatIdentity | undefined, log: MatchLog | undefined) {
  const seatRef = useRef<Seat | undefined>(undefined);
  const [state, setState] = useState<SeatState>();

  useEffect(() => {
    if (!identity || !log) return;
    let seat: Seat | undefined;
    let unwatch: (() => void) | undefined;
    let unreturn: (() => void) | undefined;
    // Deferred so a mount that is immediately unmounted (React strict mode) never opens a socket: two sockets for one seat would race on the server.
    const timer = setTimeout(() => {
      unwatch = watchPage(log);
      seat = openSeat({
        sessionId: session,
        playerId: identity.playerId,
        token: identity.token,
        base,
        onChange: setState,
        onEvent: (event) => recordTransport(log, event),
      });
      seatRef.current = seat;
      unreturn = reconnectOnReturn(seat);
      setState(seat.snapshot());
    }, 0);
    return () => {
      clearTimeout(timer);
      unreturn?.();
      seat?.close();
      unwatch?.();
      seatRef.current = undefined;
    };
  }, [session, base, identity, log]);

  // Every launched seat is Ready as soon as its socket is open (there is no Ready button).
  useEffect(() => {
    if (identity && state) markReadyOnce(identity, state, () => seatRef.current?.ready());
  }, [state, identity]);

  return { state, seatRef };
}
