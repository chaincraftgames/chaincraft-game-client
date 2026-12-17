// Reconnect on return. A seat whose connection was lost
// (transport.ts: a close this client did not make, or a failed connect) retries on its own with a growing delay, and also
// reconnects at once when the page becomes visible again
// or the browser fires online; the Reconnect button does the same by
// hand. Each trigger is one attempt: Seat.reconnect does nothing unless the
// connection is lost.

import type { ReconnectTrigger } from "@/lib/play/transport";

interface PageTargets {
  doc: Pick<Document, "addEventListener" | "removeEventListener" | "visibilityState">;
  win: Pick<Window, "addEventListener" | "removeEventListener">;
}

/** Wires the page's visible and online events to seat.reconnect. Returns the cleanup. */
export function reconnectOnReturn(
  seat: { reconnect(trigger: ReconnectTrigger): boolean },
  targets: PageTargets = { doc: document, win: window }
): () => void {
  const { doc, win } = targets;
  const onVisibility = () => {
    if (doc.visibilityState === "visible") seat.reconnect("page visible");
  };
  const onOnline = () => seat.reconnect("browser online");
  doc.addEventListener("visibilitychange", onVisibility);
  win.addEventListener("online", onOnline);
  return () => {
    doc.removeEventListener("visibilitychange", onVisibility);
    win.removeEventListener("online", onOnline);
  };
}
