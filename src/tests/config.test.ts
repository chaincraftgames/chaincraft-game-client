import { describe, expect, test } from "bun:test";

import { CONFIG_FORMAT, CONFIG_VERSION, MAX_CONFIG_BYTES, loadConfig, parseConfig, type FetchLike } from "@/lib/config";

const reply = (status: number, body = "", headers: Record<string, string> = {}) =>
  (async () => ({ status, ok: status >= 200 && status < 300, headers: new Headers(headers), text: async () => body })) as FetchLike;

const good = JSON.stringify({ format: CONFIG_FORMAT, version: CONFIG_VERSION, display: { name: "Go Fish" }, grids: {} });

describe("loadConfig", () => {
  test("200 with our JSON loads, with its etag", async () => {
    const r = await loadConfig("https://cc.test/c.json", reply(200, good, { etag: '"abc"' }));
    expect(r.status).toBe("loaded");
    if (r.status === "loaded") {
      expect(r.config.display).toEqual({ name: "Go Fish" });
      expect(r.etag).toBe('"abc"');
    }
  });

  test("204 means no config, with no complaint", async () => {
    expect(await loadConfig("https://cc.test/c.json", reply(204))).toEqual({ status: "none", reason: "empty", notes: [] });
  });

  test("no config URL means no config", async () => {
    expect(await loadConfig(undefined)).toMatchObject({ status: "none", reason: "no-url" });
  });

  test("a failed request, a 404, bad JSON and the wrong format all fall back to no config and never throw", async () => {
    const throwing: FetchLike = async () => {
      throw new Error("network");
    };
    expect(await loadConfig("https://cc.test/c.json", throwing)).toMatchObject({ status: "none", reason: "unavailable" });
    expect(await loadConfig("https://cc.test/c.json", reply(404))).toMatchObject({ status: "none", reason: "unavailable" });
    expect(await loadConfig("https://cc.test/c.json", reply(200, "{nope"))).toMatchObject({ status: "none", reason: "unusable" });
    expect(await loadConfig("https://cc.test/c.json", reply(200, JSON.stringify({ format: "other", version: 1 })))).toMatchObject({ status: "none", reason: "unusable" });
    expect(await loadConfig("https://cc.test/c.json", reply(200, JSON.stringify({ format: CONFIG_FORMAT, version: 9 })))).toMatchObject({ status: "none", reason: "unusable" });
  });

  test("the request carries no credentials", async () => {
    let seen: RequestInit | undefined;
    await loadConfig("https://cc.test/c.json", (async (_u: string, init?: RequestInit) => {
      seen = init;
      return { status: 204, ok: true, headers: new Headers(), text: async () => "" };
    }) as FetchLike);
    expect(seen?.credentials).toBe("omit");
    expect(seen?.method).toBe("GET");
  });
});

describe("the size limit is counted in bytes while reading", () => {
  const enc = new TextEncoder();
  /** A response whose body arrives in chunks; `pulled` counts what the reader took. */
  const streamed = (chunks: Uint8Array[], headers: Record<string, string> = {}) => {
    const seen = { pulled: 0, cancelled: false };
    let i = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (i >= chunks.length) return controller.close();
        seen.pulled += 1;
        controller.enqueue(chunks[i++]);
      },
      cancel() {
        seen.cancelled = true;
      },
    });
    const fetchLike: FetchLike = async () => ({ status: 200, ok: true, headers: new Headers(headers), text: async () => "never read", body });
    return { fetchLike, seen };
  };
  const doc = JSON.stringify({ format: CONFIG_FORMAT, version: CONFIG_VERSION, rules: "x" });

  test("a body that fits is read from its chunks", async () => {
    const bytes = enc.encode(doc);
    const { fetchLike } = streamed([bytes.slice(0, 10), bytes.slice(10)]);
    expect(await loadConfig("https://cc.test/c.json", fetchLike)).toMatchObject({ status: "loaded" });
  });

  test("a streamed body over the limit is cut off at the limit and the rest is never read", async () => {
    const big = new Uint8Array(MAX_CONFIG_BYTES / 4);
    const { fetchLike, seen } = streamed(Array.from({ length: 40 }, () => big));
    expect(await loadConfig("https://cc.test/c.json", fetchLike)).toMatchObject({ status: "none", reason: "unusable" });
    expect(seen.cancelled).toBe(true);
    expect(seen.pulled).toBeLessThan(40);
  });

  test("a Content-Length over the limit is refused without reading it", async () => {
    const { fetchLike, seen } = streamed([enc.encode(doc)], { "content-length": String(MAX_CONFIG_BYTES + 1) });
    expect(await loadConfig("https://cc.test/c.json", fetchLike)).toMatchObject({ status: "none", reason: "unusable" });
    expect(seen.cancelled).toBe(true); // the stream is dropped; the page never reads it
  });

  test("with no stream the text is counted in bytes, not characters", async () => {
    const wide = "é".repeat(MAX_CONFIG_BYTES / 2 + 1); // fewer characters than the limit, more bytes
    expect(wide.length).toBeLessThan(MAX_CONFIG_BYTES);
    expect(await loadConfig("https://cc.test/c.json", reply(200, wide))).toMatchObject({ status: "none", reason: "unusable" });
  });
});

describe("parseConfig", () => {
  test("keeps what is valid and notes what it left out", () => {
    const r = parseConfig({ format: CONFIG_FORMAT, version: 1, layout: { nonsense: true }, display: "nope", grids: { board: { columns: "x" } } });
    expect("config" in r).toBe(true);
    if ("config" in r) {
      expect(r.config).toEqual({});
      expect(r.notes.length).toBe(3);
    }
  });

  test("an empty config is valid", () => {
    expect(parseConfig({ format: CONFIG_FORMAT, version: 1 })).toEqual({ config: {}, notes: [] });
  });
});
