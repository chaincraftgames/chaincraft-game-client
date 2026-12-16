import { afterEach, describe, expect, test } from "bun:test";

import { startFakePlatform, type FakePlatform, type FakePlatformOptions, type PlatformEvent } from "#lib/platform";

const TOKEN = "tok-secret-1234567";
const GRANT = "grant-secret-7654321";

let running: FakePlatform | undefined;
afterEach(async () => {
  await running?.close();
  running = undefined;
});

async function start(overrides: Partial<FakePlatformOptions> = {}): Promise<FakePlatform> {
  running = await startFakePlatform({
    port: 0,
    grant: GRANT,
    secrets: [{ label: "token of seat p1", value: TOKEN }, { label: "config grant", value: GRANT }],
    ...overrides,
  });
  return running;
}

const put = (p: FakePlatform, body: string, headers: Record<string, string> = {}) =>
  fetch(`${p.origin}/config`, { method: "PUT", headers: { authorization: `Bearer ${GRANT}`, "content-type": "application/json", ...headers }, body });

const types = (p: FakePlatform): PlatformEvent["type"][] => p.events.map((e) => e.type);

describe("GET /config and CORS", () => {
  test("204 when no config is served", async () => {
    const p = await start();
    const res = await fetch(`${p.origin}/config`);
    expect(res.status).toBe(204);
    expect(p.events).toEqual([{ type: "config-fetched", status: 204 }]);
  });

  test("200 with the file and an ETag, readable cross-origin", async () => {
    const p = await start({ config: '{"layout":"auto"}' });
    const res = await fetch(`${p.origin}/config`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('{"layout":"auto"}');
    expect(res.headers.get("etag")).toBe('"v1"');
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("access-control-expose-headers")).toContain("etag");
    expect(p.events).toEqual([{ type: "config-fetched", status: 200 }]);
  });

  test("a preflight allows the authorization and if-match headers", async () => {
    const p = await start();
    const res = await fetch(`${p.origin}/config`, { method: "OPTIONS", headers: { origin: "http://localhost:5173", "access-control-request-method": "PUT" } });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-methods")).toContain("PUT");
    expect(res.headers.get("access-control-allow-headers")).toContain("authorization");
    expect(res.headers.get("access-control-allow-headers")).toContain("if-match");
  });
});

describe("PUT /config", () => {
  test("with the grant and the current ETag it saves and returns a new ETag", async () => {
    const p = await start({ config: "{}" });
    const res = await put(p, '{"a":1}', { "if-match": '"v1"' });
    expect(res.status).toBe(200);
    expect(res.headers.get("etag")).toBe('"v2"');
    expect(p.config()).toBe('{"a":1}');
    const again = await fetch(`${p.origin}/config`);
    expect(await again.text()).toBe('{"a":1}');
    expect(again.headers.get("etag")).toBe('"v2"');
    expect(p.events[0]).toEqual({ type: "save-accepted", etag: '"v2"' });
  });

  test("the first save needs no If-Match when nothing is stored", async () => {
    const p = await start();
    const res = await put(p, '{"a":1}');
    expect(res.status).toBe(200);
    expect(res.headers.get("etag")).toBe('"v2"');
  });

  test("a stale or missing If-Match on a stored config is a 412 and changes nothing", async () => {
    const p = await start({ config: '{"a":0}' });
    expect((await put(p, '{"a":1}', { "if-match": '"v9"' })).status).toBe(412);
    expect((await put(p, '{"a":1}')).status).toBe(412);
    expect(p.config()).toBe('{"a":0}');
    expect(p.events).toEqual([
      { type: "save-rejected", reason: "conflict", status: 412 },
      { type: "save-rejected", reason: "conflict", status: 412 },
    ]);
  });

  test("a second save with the old ETag loses to the first", async () => {
    const p = await start({ config: "{}" });
    expect((await put(p, '{"seat":1}', { "if-match": '"v1"' })).status).toBe(200);
    expect((await put(p, '{"seat":2}', { "if-match": '"v1"' })).status).toBe(412);
    expect(p.config()).toBe('{"seat":1}');
  });

  test("a wrong or missing grant is a 401", async () => {
    const p = await start({ config: "{}" });
    expect((await put(p, "{}", { authorization: "Bearer wrong-grant-value", "if-match": '"v1"' })).status).toBe(401);
    const bare = await fetch(`${p.origin}/config`, { method: "PUT", headers: { "if-match": '"v1"' }, body: "{}" });
    expect(bare.status).toBe(401);
    expect(p.config()).toBe("{}");
    expect(p.events.map((e) => e.type === "save-rejected" && e.reason)).toEqual(["unauthorized", "unauthorized"]);
  });

  test("a body over maxBytes is a 413", async () => {
    const p = await start({ config: "{}", maxBytes: 20 });
    const res = await put(p, JSON.stringify({ text: "x".repeat(100) }), { "if-match": '"v1"' });
    expect(res.status).toBe(413);
    expect(p.config()).toBe("{}");
    expect(p.events).toEqual([{ type: "save-rejected", reason: "too-large", status: 413 }]);
  });

  test("a body that is not JSON is a 400", async () => {
    const p = await start({ config: "{}" });
    expect((await put(p, "{not json", { "if-match": '"v1"' })).status).toBe(400);
    expect(p.events).toEqual([{ type: "save-rejected", reason: "invalid-json", status: 400 }]);
  });
});

describe("other routes", () => {
  test("GET /return records that the client sent the player back", async () => {
    const p = await start();
    expect((await fetch(`${p.origin}/return`)).status).toBe(200);
    expect(types(p)).toEqual(["return-hit"]);
  });

  test("unknown paths are 404 and other methods on /config are 405", async () => {
    const p = await start();
    expect((await fetch(`${p.origin}/nope`)).status).toBe(404);
    expect((await fetch(`${p.origin}/config`, { method: "DELETE" })).status).toBe(405);
  });
});

describe("leak check", () => {
  test("a token or grant in the query is reported by label, never by value", async () => {
    const p = await start();
    await fetch(`${p.origin}/config?token=${TOKEN}&grant=${GRANT}`);
    expect(p.events.filter((e) => e.type === "leak")).toEqual([
      { type: "leak", secret: "token of seat p1", where: "url", method: "GET" },
      { type: "leak", secret: "config grant", where: "url", method: "GET" },
    ]);
    expect(JSON.stringify(p.events)).not.toContain(TOKEN);
    expect(JSON.stringify(p.events)).not.toContain(GRANT);
  });

  test("a token in a Referer is reported, raw or percent-encoded", async () => {
    const p = await start();
    await fetch(`${p.origin}/config`, { headers: { referer: `http://localhost:5173/play#token=${TOKEN}` } });
    await fetch(`${p.origin}/config`, { headers: { referer: `http://localhost:5173/play?t=${encodeURIComponent(TOKEN)}` } });
    expect(p.events.filter((e) => e.type === "leak")).toEqual([
      { type: "leak", secret: "token of seat p1", where: "referer", method: "GET" },
      { type: "leak", secret: "token of seat p1", where: "referer", method: "GET" },
    ]);
  });

  test("a Referer with the fragment stripped is clean", async () => {
    const p = await start();
    await fetch(`${p.origin}/config`, { headers: { referer: "http://localhost:5173/play?session=abc12&player=p1" } });
    expect(p.events.filter((e) => e.type === "leak")).toEqual([]);
  });

  test("the grant in the Authorization header of a save is not a leak", async () => {
    const p = await start({ config: "{}" });
    await put(p, "{}", { "if-match": '"v1"' });
    expect(p.events.filter((e) => e.type === "leak")).toEqual([]);
  });

  test("a leak is reported on a preflight and on a PUT as well", async () => {
    const p = await start();
    await fetch(`${p.origin}/config?token=${TOKEN}`, { method: "OPTIONS" });
    await put(p, "{}");
    expect(p.events.filter((e) => e.type === "leak")).toEqual([{ type: "leak", secret: "token of seat p1", where: "url", method: "OPTIONS" }]);
  });
});

describe("startFakePlatform", () => {
  test("onEvent sees each event as it happens", async () => {
    const seen: PlatformEvent["type"][] = [];
    const p = await start({ onEvent: (e) => seen.push(e.type) });
    await fetch(`${p.origin}/config`);
    await fetch(`${p.origin}/return`);
    expect(seen).toEqual(["config-fetched", "return-hit"]);
  });

  test("a port that is taken is an error", async () => {
    const p = await start();
    const port = Number(new URL(p.origin).port);
    await expect(startFakePlatform({ port, grant: GRANT, secrets: [] })).rejects.toThrow();
  });
});
