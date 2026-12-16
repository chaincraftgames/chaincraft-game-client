import { describe, expect, test } from "bun:test";

import type { PlatformEvent } from "#lib/platform";
import { formatEvent, summarize } from "#lib/report";
import { createAndJoin } from "#lib/session";

const SERVER = "http://127.0.0.1:3790";

function fakeServer(over: { create?: () => Response; join?: (playerId: string) => Response } = {}) {
  const calls: { url: string; body: unknown }[] = [];
  let n = 0;
  const fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    const body = JSON.parse(String(init?.body));
    calls.push({ url, body });
    if (url.endsWith("/session")) return over.create?.() ?? Response.json({ sessionId: "abc12", joinCode: "JOIN1" });
    return over.join?.(body.playerId) ?? Response.json({ token: `token-${++n}` });
  };
  return { fetch, calls };
}

describe("createAndJoin", () => {
  test("creates the session, then joins p1..pN in order with the join code", async () => {
    const { fetch, calls } = fakeServer();
    const s = await createAndJoin(SERVER, "go fish", 3, fetch);
    expect(s).toEqual({ sessionId: "abc12", seats: [{ player: "p1", token: "token-1" }, { player: "p2", token: "token-2" }, { player: "p3", token: "token-3" }] });
    expect(calls.map((c) => c.url)).toEqual([
      `${SERVER}/sessions/go%20fish/session`,
      `${SERVER}/sessions/abc12/join`,
      `${SERVER}/sessions/abc12/join`,
      `${SERVER}/sessions/abc12/join`,
    ]);
    expect(calls.slice(1).map((c) => c.body)).toEqual([
      { playerId: "p1", joinCode: "JOIN1" },
      { playerId: "p2", joinCode: "JOIN1" },
      { playerId: "p3", joinCode: "JOIN1" },
    ]);
  });

  test("a refused create names the server's reason", async () => {
    const { fetch } = fakeServer({ create: () => Response.json({ error: "No such game" }, { status: 404 }) });
    await expect(createAndJoin(SERVER, "nope", 2, fetch)).rejects.toThrow("No such game");
  });

  test("a refused join names the server's reason, nested or flat, and falls back to the status", async () => {
    const nested = fakeServer({ join: () => Response.json({ error: { code: "full", message: "Session is full" } }, { status: 409 }) });
    await expect(createAndJoin(SERVER, "g", 1, nested.fetch)).rejects.toThrow("Session is full");
    const bare = fakeServer({ join: () => new Response("oops", { status: 500 }) });
    await expect(createAndJoin(SERVER, "g", 1, bare.fetch)).rejects.toThrow("HTTP 500");
  });

  test("an unreachable server says so", async () => {
    const fetch = async (): Promise<Response> => {
      throw new Error("ECONNREFUSED");
    };
    await expect(createAndJoin(SERVER, "g", 1, fetch)).rejects.toThrow(`Could not reach the game server at ${SERVER}.`);
  });
});

describe("report", () => {
  const leak: PlatformEvent = { type: "leak", secret: "token of seat p1", where: "referer", method: "GET" };

  test("a leak line names the secret by label and the place", () => {
    expect(formatEvent(leak)).toBe("CONTRACT VIOLATION: the token of seat p1 appeared in the Referer of a GET request");
  });

  test("the summary counts events and fails on a leak", () => {
    const events: PlatformEvent[] = [
      { type: "config-fetched", status: 200 },
      { type: "save-accepted", etag: '"v2"' },
      { type: "save-rejected", reason: "conflict", status: 412 },
      { type: "return-hit" },
      leak,
    ];
    const { lines, leaks } = summarize(events, "playtest");
    expect(leaks).toBe(1);
    expect(lines).toContain("  saves rejected:  1 (conflict)");
    expect(lines.some((l) => l.startsWith("FAIL"))).toBe(true);
    expect(lines.some((l) => l.startsWith("Not seen"))).toBe(false);
  });

  test("a clean run notes what the client never did; return is expected only in play mode, saves only in playtest", () => {
    const { lines, leaks } = summarize([], "playtest");
    expect(leaks).toBe(0);
    expect(lines.find((l) => l.startsWith("Not seen"))).toBe("Not seen: the client never fetched the config; the client never tried to save.");
    const play = summarize([], "play").lines.find((l) => l.startsWith("Not seen"));
    expect(play).toBe("Not seen: the client never fetched the config; the client never sent the player to the return URL.");
  });
});
