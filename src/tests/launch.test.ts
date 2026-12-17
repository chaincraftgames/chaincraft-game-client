import { beforeEach, describe, expect, test } from "bun:test";

// parseLaunch, serverBase and parseFragment are tested in packages/client-launch/tests/parse.test.ts.
import { captureLaunch, forgetToken, keepToken, readStoredToken, resetCapturedLaunch, tokenKey, type TokenStorage } from "@/lib/launch";

const base = "v=1&mode=play&server=http%3A%2F%2F127.0.0.1%3A3790&session=abc12&player=p1&gameVersion=go-fish--3eee388";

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
