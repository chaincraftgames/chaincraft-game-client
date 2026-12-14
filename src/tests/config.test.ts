import { describe, expect, test } from "bun:test";

import { CONFIG_FORMAT, CONFIG_VERSION, loadConfig, parseConfig, type FetchLike } from "@/lib/config";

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
