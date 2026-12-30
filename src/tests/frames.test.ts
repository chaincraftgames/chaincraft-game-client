import { describe, expect, test } from "bun:test";
import { PROTOCOL_VERSION } from "@chaincraftgames/protocol";

import { checkFrame, checkProtocolVersion, mismatchText } from "@/lib/play/frames";
import { createLog, recordTransport } from "@/lib/play/log";
import { logLines } from "@/lib/play/log-lines";

describe("checkFrame", () => {
  test("known, unknown and malformed", () => {
    expect(checkFrame({ type: "turn-end", data: {} }).kind).toBe("ok");
    expect(checkFrame({ type: "from-the-future", data: 1, extra: true })).toEqual({ kind: "unknown", type: "from-the-future" });
    expect(checkFrame({ type: "state-change", seq: 1, data: {} }).kind).toBe("malformed");
    expect(checkFrame({ type: "state-change", seq: 1, data: [] }).kind).toBe("ok");
    expect(checkFrame(null).kind).toBe("malformed");
    expect(checkFrame({ data: {} }).kind).toBe("malformed");
  });
  test("protocol version", () => {
    expect(checkProtocolVersion({ protocolVersion: PROTOCOL_VERSION }).kind).toBe("match");
    expect(checkProtocolVersion({}).kind).toBe("absent");
    expect(checkProtocolVersion({ protocolVersion: 7 })).toEqual({ kind: "mismatch", server: 7 });
    expect(mismatchText(7)).toContain("version 7");
    expect(mismatchText("x")).toContain("cannot read");
  });
});

describe("the report", () => {
  const lines = (log: ReturnType<typeof createLog>) => logLines(log, true).map((l) => l.text).join("\n");
  test("an unknown frame type is noted as ignored, not as an error", () => {
    const log = createLog({ seat: "p1" });
    recordTransport(log, { type: "unknown-frame", frameType: "something-new" });
    expect(log.entries.some((e) => e.kind === "error")).toBe(false);
    expect(lines(log)).toContain("something-new");
    expect(lines(log)).toContain("ignored");
  });
  test("a malformed known frame is an error entry with its reason", () => {
    const log = createLog({ seat: "p1" });
    recordTransport(log, { type: "malformed-frame", frameType: "sync", reason: "data is not an object" });
    expect(log.entries.filter((e) => e.kind === "error").length).toBe(1);
    expect(lines(log)).toContain("data is not an object");
  });
  test("a protocol version mismatch is an error entry; a match is only a line", () => {
    const ok = createLog({ seat: "p1" });
    recordTransport(ok, { type: "protocol-version", server: 1, client: 1, matches: true });
    expect(ok.entries.some((e) => e.kind === "error")).toBe(false);
    const bad = createLog({ seat: "p1" });
    recordTransport(bad, { type: "protocol-version", server: 2, client: 1, matches: false });
    expect(bad.entries.some((e) => e.kind === "error")).toBe(true);
    expect(lines(bad)).toContain("different");
  });
});
