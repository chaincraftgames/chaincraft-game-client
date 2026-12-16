import { describe, expect, test } from "bun:test";

import { getConfig, saveConfig, type FetchLike } from "#lib/config";

const URL_ = "https://cc.test/config";
const GRANT = "grant-secret-7654321";

function fakeFetch(respond: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, init: init ?? {} });
    return respond(url, init ?? {});
  };
  return { fetch, calls };
}

const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), init);
const headersOf = (init: RequestInit) => init.headers as Record<string, string>;

/** A body that emits `chunk` forever and counts how many times it was pulled. */
function endlessBody(chunk: string, headers?: Record<string, string>) {
  const state = { pulls: 0 };
  const bytes = new TextEncoder().encode(chunk);
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      state.pulls++;
      controller.enqueue(bytes);
    },
  });
  return { response: new Response(stream, { status: 200, headers }), state };
}

describe("getConfig", () => {
  test("200 loads the body unchanged, with the ETag", async () => {
    const { fetch, calls } = fakeFetch(() => json({ layout: "auto", n: [1, 2] }, { status: 200, headers: { etag: '"v1"' } }));
    expect(await getConfig(URL_, { fetch })).toEqual({ status: "loaded", body: { layout: "auto", n: [1, 2] }, etag: '"v1"' });
    expect(calls).toHaveLength(1);
  });

  test("200 without an ETag has no etag key", async () => {
    const { fetch } = fakeFetch(() => json({ a: 1 }));
    const r = await getConfig(URL_, { fetch });
    expect(r).toEqual({ status: "loaded", body: { a: 1 } });
    expect(r).not.toHaveProperty("etag");
  });

  test("no URL is none/no-url and nothing is fetched", async () => {
    const { fetch, calls } = fakeFetch(() => json({}));
    expect(await getConfig(undefined, { fetch })).toEqual({ status: "none", reason: "no-url" });
    expect(await getConfig("", { fetch })).toEqual({ status: "none", reason: "no-url" });
    expect(calls).toHaveLength(0);
  });

  test("204 is none/empty", async () => {
    const { fetch } = fakeFetch(() => new Response(null, { status: 204 }));
    expect(await getConfig(URL_, { fetch })).toEqual({ status: "none", reason: "empty" });
  });

  test("any other status is none/unusable", async () => {
    for (const status of [201, 304, 401, 404, 500]) {
      const { fetch } = fakeFetch(() => new Response("{}", { status }));
      expect(await getConfig(URL_, { fetch })).toEqual({ status: "none", reason: "unusable" });
    }
  });

  test("invalid JSON is none/unusable", async () => {
    const { fetch } = fakeFetch(() => new Response("{not json", { status: 200 }));
    expect(await getConfig(URL_, { fetch })).toEqual({ status: "none", reason: "unusable" });
  });

  test("a fetch that throws is none/unusable", async () => {
    const { fetch } = fakeFetch(() => {
      throw new Error("network down");
    });
    expect(await getConfig(URL_, { fetch })).toEqual({ status: "none", reason: "unusable" });
  });

  test("an oversized content-length is refused without reading the body", async () => {
    const { response, state } = endlessBody("0123456789", { "content-length": "1000" });
    const { fetch } = fakeFetch(() => response);
    expect(await getConfig(URL_, { fetch, maxBytes: 100 })).toEqual({ status: "none", reason: "unusable" });
    expect(state.pulls).toBeLessThanOrEqual(1);
  });

  test("an oversized streamed body is cut off at the cap", async () => {
    const { response, state } = endlessBody("0123456789");
    const { fetch } = fakeFetch(() => response);
    expect(await getConfig(URL_, { fetch, maxBytes: 25 })).toEqual({ status: "none", reason: "unusable" });
    expect(state.pulls).toBeLessThan(10);
  });

  test("a body of exactly maxBytes loads", async () => {
    const text = JSON.stringify({ a: 1 });
    const { fetch } = fakeFetch(() => new Response(text, { status: 200 }));
    expect(await getConfig(URL_, { fetch, maxBytes: text.length })).toMatchObject({ status: "loaded" });
    expect(await getConfig(URL_, { fetch, maxBytes: text.length - 1 })).toEqual({ status: "none", reason: "unusable" });
  });

  test("maxBytes counts bytes, not characters", async () => {
    const text = JSON.stringify({ a: "éééé" });
    const bytes = new TextEncoder().encode(text).length;
    expect(bytes).toBeGreaterThan(text.length);
    const { fetch } = fakeFetch(() => new Response(text, { status: 200 }));
    expect(await getConfig(URL_, { fetch, maxBytes: bytes })).toMatchObject({ status: "loaded" });
    expect(await getConfig(URL_, { fetch, maxBytes: text.length })).toEqual({ status: "none", reason: "unusable" });
  });

  test("a fetch that never answers times out, even if it ignores the signal", async () => {
    let signal: AbortSignal | undefined;
    const fetch: FetchLike = (_url, init) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>(() => undefined);
    };
    expect(await getConfig(URL_, { fetch, timeoutMs: 20 })).toEqual({ status: "none", reason: "unusable" });
    expect(signal?.aborted).toBe(true);
  });

  test("a body that never ends times out", async () => {
    const stream = new ReadableStream<Uint8Array>({ pull: () => new Promise<void>(() => undefined) });
    const { fetch } = fakeFetch(() => new Response(stream, { status: 200 }));
    expect(await getConfig(URL_, { fetch, timeoutMs: 20 })).toEqual({ status: "none", reason: "unusable" });
  });

  test("the request is a plain GET with no credentials and no authorization", async () => {
    const { fetch, calls } = fakeFetch(() => json({}));
    await getConfig(URL_, { fetch });
    const { init, url } = calls[0]!;
    expect(url).toBe(URL_);
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("omit");
    expect(Object.keys(headersOf(init)).map((k) => k.toLowerCase())).not.toContain("authorization");
  });
});

describe("saveConfig", () => {
  test("200 saves and returns the new ETag; the request carries the grant, If-Match and the JSON", async () => {
    const { fetch, calls } = fakeFetch(() => new Response(null, { status: 200, headers: { etag: '"v2"' } }));
    const r = await saveConfig(URL_, GRANT, { layout: "auto" }, '"v1"', { fetch });
    expect(r).toEqual({ ok: true, etag: '"v2"' });
    const { init, url } = calls[0]!;
    expect(url).toBe(URL_);
    expect(init.method).toBe("PUT");
    expect(init.credentials).toBe("omit");
    expect(headersOf(init)).toEqual({ Authorization: `Bearer ${GRANT}`, "If-Match": '"v1"', "Content-Type": "application/json" });
    expect(init.body).toBe('{"layout":"auto"}');
  });

  test("no If-Match is sent without an ETag", async () => {
    const { fetch, calls } = fakeFetch(() => new Response(null, { status: 200 }));
    expect(await saveConfig(URL_, GRANT, {}, undefined, { fetch })).toEqual({ ok: true });
    expect(headersOf(calls[0]!.init)).not.toHaveProperty("If-Match");
  });

  test("each status maps to its reason", async () => {
    const cases: [number, string][] = [[401, "unauthorized"], [403, "forbidden"], [412, "conflict"], [413, "too-large"], [500, "failed"], [404, "failed"]];
    for (const [status, reason] of cases) {
      const { fetch } = fakeFetch(() => new Response("no", { status }));
      expect(await saveConfig(URL_, GRANT, {}, '"v1"', { fetch })).toEqual({ ok: false, reason: reason as never, status });
    }
  });

  test("a network error and a timeout are failed with status 0", async () => {
    const down = fakeFetch(() => {
      throw new Error("network down");
    });
    expect(await saveConfig(URL_, GRANT, {}, undefined, { fetch: down.fetch })).toEqual({ ok: false, reason: "failed", status: 0 });
    const hang: FetchLike = () => new Promise<Response>(() => undefined);
    expect(await saveConfig(URL_, GRANT, {}, undefined, { fetch: hang, timeoutMs: 20 })).toEqual({ ok: false, reason: "failed", status: 0 });
  });

  test("a config over maxBytes is too-large and nothing is sent", async () => {
    const { fetch, calls } = fakeFetch(() => new Response(null, { status: 200 }));
    const body = { text: "x".repeat(100) };
    expect(await saveConfig(URL_, GRANT, body, undefined, { fetch, maxBytes: 50 })).toEqual({ ok: false, reason: "too-large", status: 0 });
    expect(calls).toHaveLength(0);
  });

  test("a body that cannot be serialized is failed and nothing is sent", async () => {
    const { fetch, calls } = fakeFetch(() => new Response(null, { status: 200 }));
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(await saveConfig(URL_, GRANT, circular, undefined, { fetch })).toEqual({ ok: false, reason: "failed", status: 0 });
    expect(await saveConfig(URL_, GRANT, undefined, undefined, { fetch })).toEqual({ ok: false, reason: "failed", status: 0 });
    expect(calls).toHaveLength(0);
  });

  test("the grant is in no returned value, even when the server or fetch echoes it", async () => {
    const results: unknown[] = [];
    for (const status of [200, 401, 403, 412, 413, 500]) {
      const { fetch } = fakeFetch(() => new Response(`echo ${GRANT}`, { status, headers: { etag: '"v2"', "x-echo": GRANT } }));
      results.push(await saveConfig(URL_, GRANT, {}, '"v1"', { fetch }));
    }
    const leaky = fakeFetch(() => {
      throw new Error(`failed with Authorization: Bearer ${GRANT}`);
    });
    results.push(await saveConfig(URL_, GRANT, {}, undefined, { fetch: leaky.fetch }));
    results.push(await saveConfig(URL_, GRANT, { text: "x".repeat(100) }, undefined, { fetch: leaky.fetch, maxBytes: 5 }));
    expect(JSON.stringify(results)).not.toContain(GRANT);
  });
});
