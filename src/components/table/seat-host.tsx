"use client";

// One seat's connection on a page that holds several (the test page, ). It opens the seat once, keeps it open while the page lives,
// and hands its latest state up; it draws nothing. A seat stays connected whether or not the page is showing it, so switching seats never
// closes or reopens a socket and a prompt the engine is waiting on is still there when the seat is shown again.

import { useEffect, useMemo } from "react";

import { useSeat } from "./use-seat";
import { logForSeat } from "@/lib/play/log";
import type { NameSource } from "@/lib/play/piece-name";
import { addSecret } from "@/lib/play/redact";
import type { SeatIdentity } from "@/lib/play/seat";
import type { SeatConn } from "@/components/play/seat-table";

export function SeatHost({
  session,
  server,
  gameVersion,
  player,
  token,
  naming,
  onConn,
}: {
  session: string;
  server: string;
  gameVersion: string;
  player: string;
  token: string;
  /** where the config names a piece's name property (for the report only). */
  naming?: NameSource;
  onConn: (player: string, conn: SeatConn) => void;
}) {
  // The token joins the redaction list before anything can be logged for this seat.
  useMemo(() => addSecret(token), [token]);
  const identity = useMemo<SeatIdentity>(() => ({ playerId: player, token }), [player, token]);
  const log = useMemo(() => {
    const l = logForSeat(session, player, gameVersion);
    l.naming = naming;
    return l;
  }, [session, player, gameVersion, naming]);
  const { state, seatRef } = useSeat(session, server, identity, log);
  useEffect(() => {
    onConn(player, { state, seatRef });
  }, [onConn, player, state, seatRef]);
  return null;
}
