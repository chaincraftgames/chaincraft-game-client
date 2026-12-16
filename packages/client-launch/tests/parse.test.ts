import { describe, expect, test } from "bun:test";

import { addressWithoutFragment, parseFragment, parseLaunch, serverBase, stripFragment } from "#lib/parse";

const base = "v=1&mode=play&server=http%3A%2F%2F127.0.0.1%3A3790&session=abc12&player=p1&gameVersion=go-fish--3eee388";

describe("parseLaunch", () => {
  test("reads every field of a v1 launch and takes the token from the fragment", () => {
    const r = parseLaunch(`?${base}&config=https%3A%2F%2Fcc.test%2Fc.json&return=https%3A%2F%2Fcc.test%2Fback`, "#token=tok-secret-1234567");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.launch).toMatchObject({ v: 1, mode: "play", server: "http://127.0.0.1:3790", session: "abc12", player: "p1", gameVersion: "go-fish--3eee388", token: "tok-secret-1234567" });
    expect(r.launch.config).toBe("https://cc.test/c.json");
    expect(r.launch.return).toBe("https://cc.test/back");
  });

  test("refuses an unsupported launch version with a message that names it", () => {
    const r = parseLaunch(`?${base.replace("v=1", "v=2")}`, "#token=t");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.problem).toBe("unsupported-version");
      expect(r.message).toContain("launch version 2");
    }
  });

  test("refuses a missing or non-numeric version", () => {
    expect(parseLaunch("?mode=play", "#token=t")).toMatchObject({ ok: false, problem: "missing-param" });
    expect(parseLaunch(`?${base.replace("v=1", "v=one")}`, "#token=t")).toMatchObject({ ok: false, problem: "unsupported-version" });
  });

  test("refuses a missing mode, missing parameters, and a missing token", () => {
    expect(parseLaunch(`?${base.replace("mode=play", "mode=spectate")}`, "#token=t")).toMatchObject({ ok: false, problem: "bad-mode" });
    expect(parseLaunch("?v=1&mode=play&server=http%3A%2F%2F127.0.0.1%3A1", "#token=t")).toMatchObject({ ok: false, problem: "missing-param" });
    expect(parseLaunch(`?${base}`, "")).toMatchObject({ ok: false, problem: "no-token" });
  });

  test("the token is never read from the query string", () => {
    expect(parseLaunch(`?${base}&token=from-query`, "")).toMatchObject({ ok: false, problem: "no-token" });
  });

  test("a stored token is used only when the fragment has none", () => {
    const stored = parseLaunch(`?${base}`, "", { storedToken: "kept-token" });
    expect(stored.ok && stored.launch.token).toBe("kept-token");
    const fresh = parseLaunch(`?${base}`, "#token=fresh", { storedToken: "kept-token" });
    expect(fresh.ok && fresh.launch.token).toBe("fresh");
  });

  test("playtest-only fields are dropped in play mode and kept in playtest", () => {
    const extra = "&configSave=https%3A%2F%2Fcc.test%2Fsave&assets=https%3A%2F%2Fcc.test%2Fa";
    const play = parseLaunch(`?${base}${extra}`, "#token=t&grant=g");
    expect(play.ok && play.launch.configSave).toBeUndefined();
    expect(play.ok && play.launch.grant).toBeUndefined();
    const test_ = parseLaunch(`?${base.replace("mode=play", "mode=playtest")}${extra}`, "#token=t&grant=g");
    expect(test_.ok && test_.launch.configSave).toBe("https://cc.test/save");
    expect(test_.ok && test_.launch.grant).toBe("g");
  });

  test("a return or config that is not an http(s) URL is ignored", () => {
    const r = parseLaunch(`?${base}&return=javascript%3Aalert(1)&config=%2Fetc%2Fpasswd`, "#token=t");
    expect(r.ok && r.launch.return).toBeUndefined();
    expect(r.ok && r.launch.config).toBeUndefined();
  });

  test("onSecret is called with the token and the grant", () => {
    const secrets: string[] = [];
    parseLaunch(`?${base.replace("mode=play", "mode=playtest")}`, "#token=tok-1&grant=grant-1", { onSecret: (s) => secrets.push(s) });
    expect(secrets).toEqual(["tok-1", "grant-1"]);
  });

  test("onSecret is called with a stored token, and not at all when the launch is refused", () => {
    const secrets: string[] = [];
    parseLaunch(`?${base}`, "", { storedToken: "kept", onSecret: (s) => secrets.push(s) });
    expect(secrets).toEqual(["kept"]);
    const refused: string[] = [];
    parseLaunch(`?${base}`, "", { onSecret: (s) => refused.push(s) });
    expect(refused).toEqual([]);
  });

  test("a play launch drops configSave, assets and grant", () => {
    const extra = "&configSave=https%3A%2F%2Fcc.test%2Fsave&assets=https%3A%2F%2Fcc.test%2Fa";
    const r = parseLaunch(`?${base}${extra}`, "#token=t&grant=g");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.launch).not.toHaveProperty("configSave");
    expect(r.launch).not.toHaveProperty("assets");
    expect(r.launch).not.toHaveProperty("grant");
  });
});

describe("serverBase", () => {
  test("https anywhere, http only on loopback, no credentials, no trailing slash", () => {
    expect(serverBase("https://games.example.com/")).toBe("https://games.example.com");
    expect(serverBase("http://127.0.0.1:3790")).toBe("http://127.0.0.1:3790");
    expect(serverBase("http://localhost:3790/")).toBe("http://localhost:3790");
    expect(serverBase("http://games.example.com")).toBeUndefined();
    expect(serverBase("https://user:pw@games.example.com")).toBeUndefined();
    expect(serverBase("ftp://games.example.com")).toBeUndefined();
    expect(serverBase("not a url")).toBeUndefined();
  });
});

describe("parseFragment", () => {
  test("reads token and grant, with or without the leading #", () => {
    expect(parseFragment("#token=a&grant=b")).toEqual({ token: "a", grant: "b" });
    expect(parseFragment("token=a")).toEqual({ token: "a", grant: undefined });
    expect(parseFragment("")).toEqual({ token: undefined, grant: undefined });
  });
});

describe("stripFragment", () => {
  test("replaces the address with path and query only", () => {
    const replaced: string[] = [];
    const win = {
      location: { pathname: "/play", search: `?${base}`, hash: "#token=tok-secret" },
      history: { state: null, replaceState: (_s: unknown, _t: string, url: string) => void replaced.push(url) },
    };
    stripFragment(win as never);
    expect(replaced).toEqual([`/play?${base}`]);
    expect(replaced.join("")).not.toContain("tok-secret");
  });

  test("does nothing when there is no fragment", () => {
    const replaced: string[] = [];
    const win = {
      location: { pathname: "/play", search: `?${base}`, hash: "" },
      history: { state: null, replaceState: (_s: unknown, _t: string, url: string) => void replaced.push(url) },
    };
    stripFragment(win as never);
    expect(replaced).toEqual([]);
  });

  test("addressWithoutFragment joins path and query", () => {
    expect(addressWithoutFragment("/play", "?a=1")).toBe("/play?a=1");
  });
});
