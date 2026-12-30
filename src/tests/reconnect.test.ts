import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { PROTOCOL_VERSION } from "@chaincraftgames/protocol";

import { createLog, recordFrame } from "@/lib/play/log";
import { openSeat, POLICY_CLOSE_CODE, RETRY_DELAYS_MS, retryDelay, SEAT_GONE_CODES, type Seat, type SeatState } from "@/lib/play/transport";

class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static all: FakeSocket[] = [];
  readyState = 0;
  url: string;
  sent: string[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onerror?: () => void;
  onclose?: (e: { code: number; reason: string; wasClean: boolean }) => void;
  constructor(url: string) {
    this.url = url;
    FakeSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close(code = 1000) {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.({ code, reason: "", wasClean: true });
  }
  // test helpers
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  frame(msg: unknown) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  drop(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code, reason: "", wasClean: false });
  }
}

const realWS = globalThis.WebSocket;
const realSetTimeout = globalThis.setTimeout;
let timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
let seat: Seat;
let last: SeatState;

beforeEach(() => {
  FakeSocket.all = [];
  timers = [];
  (globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeSocket;
  (globalThis as unknown as { setTimeout: unknown }).setTimeout = ((fn: () => void, ms: number) => {
    const t = { fn, ms, cleared: false };
    timers.push(t);
    return t;
  }) as unknown;
  (globalThis as unknown as { clearTimeout: unknown }).clearTimeout = (t: { cleared: boolean }) => {
    if (t) t.cleared = true;
  };
  seat = openSeat({ sessionId: "s1", playerId: "p1", token: "tok-abc-0123456789", base: "http://127.0.0.1:3790", onChange: (s) => (last = s) });
});

afterEach(() => {
  (globalThis as unknown as { WebSocket: unknown }).WebSocket = realWS;
  (globalThis as unknown as { setTimeout: unknown }).setTimeout = realSetTimeout;
  (globalThis as unknown as { clearTimeout: unknown }).clearTimeout = clearTimeout;
});

const pending = () => timers.filter((t) => !t.cleared);

describe("backoff", () => {
  test("delays grow, then repeat the last, with up to 20% jitter", () => {
    expect(retryDelay(1, () => 0)).toBe(RETRY_DELAYS_MS[0]);
    expect(retryDelay(3, () => 0)).toBe(RETRY_DELAYS_MS[2]);
    expect(retryDelay(99, () => 0)).toBe(RETRY_DELAYS_MS.at(-1)!);
    expect(retryDelay(1, () => 1)).toBe(Math.round(RETRY_DELAYS_MS[0] * 1.2));
    expect(retryDelay(0, () => 0)).toBe(RETRY_DELAYS_MS[0]);
  });
});

describe("the seat connection", () => {
  test("connects to the given server with the seat's identity", () => {
    expect(FakeSocket.all).toHaveLength(1);
    expect(FakeSocket.all[0].url.startsWith("ws://127.0.0.1:3790/sessions/s1/ws?")).toBe(true);
    expect(FakeSocket.all[0].url).toContain("playerId=p1");
  });

  test("an unexpected drop is a loss with an automatic retry, and the retry opens a new socket", () => {
    FakeSocket.all[0].open();
    FakeSocket.all[0].drop(1006);
    expect(last.connection).toBe("lost");
    expect(last.retry?.attempt).toBe(1);
    const retry = pending().at(-1)!;
    expect(retry.ms).toBeGreaterThanOrEqual(RETRY_DELAYS_MS[0]);
    retry.fn();
    expect(FakeSocket.all).toHaveLength(2);
    expect(last.connection).toBe("connecting");
  });

  test("a second loss waits longer", () => {
    FakeSocket.all[0].drop(1006);
    pending().at(-1)!.fn();
    FakeSocket.all[1].drop(1006);
    expect(last.retry?.attempt).toBe(2);
    expect(pending().at(-1)!.ms).toBeGreaterThanOrEqual(RETRY_DELAYS_MS[1]);
  });

  test("the Try now button reconnects at once, once", () => {
    FakeSocket.all[0].drop(1006);
    expect(seat.reconnect("Reconnect button")).toBe(true);
    expect(FakeSocket.all).toHaveLength(2);
    expect(seat.reconnect("Reconnect button")).toBe(false);
  });

  test("a policy close means the seat is no longer valid: no retry", () => {
    FakeSocket.all[0].open();
    FakeSocket.all[0].drop(POLICY_CLOSE_CODE);
    expect(last.connection).toBe("gone");
    expect(last.gone).toBe("seat");
    expect(pending().length).toBe(0);
    expect(FakeSocket.all).toHaveLength(1);
  });

  test("error frames from the server end the seat for good, with the right reason", () => {
    expect(Object.keys(SEAT_GONE_CODES).sort()).toEqual(["player-not-joined", "session-not-found", "unauthorized"]);
    FakeSocket.all[0].open();
    FakeSocket.all[0].frame({ type: "error", data: { code: "session-not-found", message: "no such match" } });
    expect(last.connection).toBe("gone");
    expect(last.gone).toBe("match");
    expect(seat.reconnect("Reconnect button")).toBe(false);
  });

  test("leaving on purpose is closed, not lost, and does not retry", () => {
    FakeSocket.all[0].open();
    seat.close();
    expect(seat.snapshot().connection).toBe("closed");
    expect(pending().length).toBe(0);
  });

  test("nothing is sent while the connection is lost", () => {
    FakeSocket.all[0].open();
    FakeSocket.all[0].drop(1006);
    expect(seat.ready()).toBe(false);
    expect(FakeSocket.all[0].sent).toHaveLength(0);
  });
});

describe("a match that ended while this seat was not connected", () => {
  const sync = (extra: Record<string, unknown>) => ({ type: "sync", data: { protocolVersion: PROTOCOL_VERSION, messages: [], stateChangeSeq: 0, messageSeq: 0, ...extra } });

  test("the sync brings the result, and a later sync without one keeps it", () => {
    const s = FakeSocket.all[0];
    s.open();
    s.frame(sync({}));
    expect(last.outcome).toBeUndefined();
    s.frame(sync({ outcome: { winnerIds: ["p1"], reason: "win-conditions" } }));
    expect(last.outcome).toEqual({ winnerIds: ["p1"], reason: "win-conditions" });
    s.frame(sync({}));
    expect(last.outcome?.winnerIds).toEqual(["p1"]);
  });

  test("a result that is not shaped as the protocol says is not used, and the rest of the sync is", () => {
    const s = FakeSocket.all[0];
    s.open();
    for (const outcome of [null, "won", {}, { reason: 3 }, { reason: "x", winnerIds: "p1" }, { reason: "x", winnerIds: [1] }]) {
      s.frame(sync({ outcome }));
      expect(last.outcome).toBeUndefined();
      expect(last.connection).toBe("open");
    }
  });

  test("the game report says once that the match ended", () => {
    const log = createLog({ matchId: "s1", seat: "p1" });
    const outcome = { winnerIds: ["p1"], reason: "win-conditions" };
    for (const f of [{ type: "complete", data: outcome }, sync({ outcome }), sync({ outcome })]) recordFrame(log, f as never);
    expect(log.entries.filter((e) => e.data.event === "complete")).toHaveLength(1);
  });
});

describe("a match the server aborted", () => {
  const sync = (extra: Record<string, unknown> = {}) => ({ type: "sync", data: { protocolVersion: PROTOCOL_VERSION, messages: [], stateChangeSeq: 0, messageSeq: 0, ...extra } });
  const aborted = { reason: "internal-error" };
  const prompt = { promptId: 1, awaiting: "p1", label: "Pick", input: { id: "t", type: { kind: "number" } }, options: [1] };

  const expectStopped = () => {
    expect(last.aborted).toEqual({ reason: "internal-error" });
    expect(last.stopped).toContain("stopped by a server error");
    expect(last.connection).toBe("closed");
    expect(last.prompt).toBeUndefined();
    expect(last.turn).toBeUndefined();
    expect(pending().length).toBe(0);
    expect(seat.reconnect("page visible")).toBe(false);
    expect(seat.ready()).toBe(false);
    expect(seat.respond(1)).toBe(false);
    expect(FakeSocket.all).toHaveLength(1);
    expect(FakeSocket.all[0].sent).toHaveLength(0);
  };

  const openWithPrompt = () => {
    const s = FakeSocket.all[0];
    s.open();
    s.frame(sync({ prompt, turn: { actors: ["p1"], label: "x", nodeId: "n" } }));
    expect(last.prompt).toBeDefined();
    return s;
  };

  test("the aborted frame stops the match; the internal-error that follows it is not read", () => {
    const s = openWithPrompt();
    s.frame({ type: "aborted", data: aborted });
    s.frame({ type: "error", data: { code: "internal-error", message: "boom" } });
    expectStopped();
    expect(last.errors).not.toContain("internal-error: boom");
  });

  test("a sync for an aborted match, with no game state, stops it", () => {
    const s = FakeSocket.all[0];
    s.open();
    s.frame(sync({ aborted }));
    expectStopped();
  });

  test("a session-aborted error stops the match", () => {
    openWithPrompt().frame({ type: "error", data: { code: "session-aborted", message: "stopped" } });
    expectStopped();
  });

  test("the game report says once that the match was stopped", () => {
    const log = createLog({ matchId: "s1", seat: "p1" });
    for (const f of [{ type: "aborted", data: aborted }, sync({ aborted }), sync({ aborted })]) recordFrame(log, f as never);
    expect(log.entries.filter((e) => e.data.event === "aborted")).toHaveLength(1);
  });
});

describe("frames the client does not expect", () => {
  const open = () => {
    const s = FakeSocket.all[0];
    s.open();
    return s;
  };
  const sync = (extra: Record<string, unknown> = {}) => ({ type: "sync", data: { protocolVersion: PROTOCOL_VERSION, messages: [], stateChangeSeq: 0, messageSeq: 0, ...extra } });

  test("a frame type this client does not know is ignored: no error, the match goes on", () => {
    const s = open();
    s.frame(sync());
    s.frame({ type: "something-new", data: { a: 1 } });
    expect(last.unsupported).toEqual(["Unsupported message: something-new"]);
    expect(last.errors).toEqual([]);
    expect(last.connection).toBe("open");
    s.frame({ type: "turn-start", data: { actors: ["p1"], label: "x", nodeId: "n" } });
    expect(last.turn).toBeDefined();
  });

  test("fields this client does not know are ignored", () => {
    const s = open();
    s.frame(sync({ futureField: { deep: true } }));
    expect(last.errors).toEqual([]);
    expect(last.connection).toBe("open");
  });

  test("a known frame that is not shaped as the protocol says is reported and not used", () => {
    const s = open();
    s.frame(sync());
    for (const bad of [{ type: "state-change", seq: 1, data: "nope" }, { type: "sync" }, { type: "error", data: {} }, { type: "player-status-update", data: { id: 3 } }, { type: "message", seq: "x", data: {} }, { type: "prompt", data: null }]) {
      const before = last.errors.length;
      s.frame(bad);
      expect(last.errors.length).toBe(before + 1);
      expect(last.errors.at(-1)).toContain(`"${bad.type}" frame`);
    }
    expect(last.frames).toEqual([]);
    expect(last.connection).toBe("open");
  });

  test("a frame with no type, or not an object, is reported", () => {
    const s = open();
    s.frame({ data: {} });
    s.frame([1, 2]);
    expect(last.errors.length).toBe(2);
  });

  test("a sync with another protocol version stops the match with a clear message and no reconnect", () => {
    const s = open();
    s.frame(sync({ protocolVersion: PROTOCOL_VERSION + 1 }));
    expect(last.stopped).toContain(`version ${PROTOCOL_VERSION + 1}`);
    expect(last.stopped).toContain(`version ${PROTOCOL_VERSION}`);
    expect(last.connection).toBe("closed");
    expect(pending().length).toBe(0);
    expect(FakeSocket.all.length).toBe(1);
  });

  test("a sync with the same protocol version, or none, carries on", () => {
    const s = open();
    s.frame(sync());
    expect(last.stopped).toBeUndefined();
    expect(last.connection).toBe("open");
    const d = sync();
    delete (d.data as { protocolVersion?: number }).protocolVersion;
    s.frame(d);
    expect(last.stopped).toBeUndefined();
  });
});
