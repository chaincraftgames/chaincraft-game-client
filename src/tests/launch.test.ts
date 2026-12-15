import { beforeEach, describe, expect, test } from "bun:test";

import { captureLaunch, forgetToken, keepToken, parseFragment, parseLaunch, readStoredToken, resetCapturedLaunch, serverBase, tokenKey, type TokenStorage } from "@/lib/launch";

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
    const stored = parseLaunch(`?${base}`, "", "kept-token");
    expect(stored.ok && stored.launch.token).toBe("kept-token");
    const fresh = parseLaunch(`?${base}`, "#token=fresh", "kept-token");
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

function fakeWindow(search: string, hash: string) {
  const store = new Map<string, string>();
  const replaced: string[] = [];
  const win = {
    location: { pathname: "/play", search, hash },
    history: {
      state: null,
      replaceState(_s: unknown, _t: string, url: string) {
        replaced.push(url);
        const i = url.indexOf("#");
        win.location.hash = i === -1 ? "" : url.slice(i);
      },
    },
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  };
  return { win, store, replaced };
}

describe("captureLaunch (fragment stripping)", () => {
  beforeEach(() => resetCapturedLaunch());

  test("removes the fragment from the address at once and keeps only path and query", () => {
    const { win, replaced } = fakeWindow(`?${base}`, "#token=tok-secret-1234567");
    const r = captureLaunch(win as never);
    expect(r.ok).toBe(true);
    expect(replaced).toEqual([`/play?${base}`]);
    expect(win.location.hash).toBe("");
    expect(replaced.join("")).not.toContain("tok-secret");
  });

  test("a second call (strict mode, remount) returns the same launch even though the fragment is gone", () => {
    const { win } = fakeWindow(`?${base}`, "#token=tok-secret-1234567");
    const a = captureLaunch(win as never);
    const b = captureLaunch(win as never);
    expect(b).toBe(a);
  });

  test("the token is kept only in this tab's session storage, under a key that does not hold it, and a reload resumes", () => {
    const { win, store } = fakeWindow(`?${base}`, "#token=tok-secret-1234567");
    captureLaunch(win as never);
    expect([...store.keys()].join("")).not.toContain("tok-secret");
    expect(store.get(tokenKey("abc12", "p1"))).toBe("tok-secret-1234567");
    resetCapturedLaunch();
    const reload = fakeWindow(`?${base}`, "");
    reload.store.set(tokenKey("abc12", "p1"), "tok-secret-1234567");
    const again = captureLaunch(reload.win as never);
    expect(again.ok && again.launch.token).toBe("tok-secret-1234567");
  });

  test("a refresh mid-match resumes, and once the match is complete the token is gone so a refresh needs a new launch", () => {
    const { win, store } = fakeWindow(`?${base}`, "#token=tok-secret-1234567");
    captureLaunch(win as never);
    // refresh while the match is going on: the stored token resumes the seat
    resetCapturedLaunch();
    const midMatch = fakeWindow(`?${base}`, "");
    midMatch.store.set(tokenKey("abc12", "p1"), store.get(tokenKey("abc12", "p1"))!);
    const resumed = captureLaunch(midMatch.win as never);
    expect(resumed.ok && resumed.launch.token).toBe("tok-secret-1234567");
    // the match completes: the page forgets the token (match.tsx), as it does when the seat is gone
    forgetToken(midMatch.win.sessionStorage as never, "abc12", "p1");
    expect(midMatch.store.size).toBe(0);
    resetCapturedLaunch();
    const afterEnd = fakeWindow(`?${base}`, "");
    expect(captureLaunch(afterEnd.win as never)).toMatchObject({ ok: false, problem: "no-token" });
  });

  test("with no fragment and nothing stored, the launch is refused (no token)", () => {
    const { win, replaced } = fakeWindow(`?${base}`, "");
    expect(captureLaunch(win as never)).toMatchObject({ ok: false, problem: "no-token" });
    expect(replaced).toEqual([]);
  });

  test("works where storage is blocked", () => {
    const { win } = fakeWindow(`?${base}`, "#token=t");
    Object.defineProperty(win, "sessionStorage", { get() { throw new Error("blocked"); } });
    expect(captureLaunch(win as never).ok).toBe(true);
  });
});

describe("token storage helpers", () => {
  test("never throw when storage refuses", () => {
    const bad: TokenStorage = { getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); }, removeItem() { throw new Error("x"); } };
    expect(readStoredToken(bad, "s", "p")).toBeUndefined();
    expect(() => keepToken(bad, "s", "p", "t")).not.toThrow();
    expect(() => forgetToken(bad, "s", "p")).not.toThrow();
    expect(readStoredToken(undefined, "s", "p")).toBeUndefined();
  });
});
