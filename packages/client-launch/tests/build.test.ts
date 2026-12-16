import { describe, expect, test } from "bun:test";

import { buildLaunchUrl, type LaunchParams } from "#lib/build";
import { parseLaunch } from "#lib/parse";

const LAUNCH_URL = "https://client.example.com/play";

const play: LaunchParams = {
  v: 1,
  mode: "play",
  server: "http://127.0.0.1:3790",
  session: "abc12",
  player: "p1",
  gameVersion: "go-fish--3eee388",
  token: "tok-secret-1234567",
};

const playtest: LaunchParams = {
  ...play,
  mode: "playtest",
  config: "https://cc.test/config",
  definition: "https://cc.test/definition",
  configSave: "https://cc.test/save",
  assets: "https://cc.test/assets",
  return: "https://cc.test/back",
  grant: "grant-secret-7654321",
};

function roundTrip(launchUrl: string, params: LaunchParams) {
  const built = new URL(buildLaunchUrl(launchUrl, params));
  return parseLaunch(built.search, built.hash);
}

describe("buildLaunchUrl round trip", () => {
  test("play without optional fields", () => {
    const r = roundTrip(LAUNCH_URL, play);
    expect(r).toEqual({ ok: true, launch: play });
  });

  test("play with config and return", () => {
    const params = { ...play, config: "https://cc.test/config", return: "https://cc.test/back" };
    const r = roundTrip(LAUNCH_URL, params);
    expect(r).toEqual({ ok: true, launch: params });
  });

  test("playtest without optional fields", () => {
    const params = { ...play, mode: "playtest" as const };
    expect(roundTrip(LAUNCH_URL, params)).toEqual({ ok: true, launch: params });
  });

  test("playtest with every field", () => {
    expect(roundTrip(LAUNCH_URL, playtest)).toEqual({ ok: true, launch: playtest });
  });

  test("ids with & # / = and spaces survive", () => {
    const params = { ...play, session: "a&b#c/d e=f", player: "p 1/&#", gameVersion: "v 1&x=y#z", token: "t&k#n=1 /+" };
    expect(roundTrip(LAUNCH_URL, params)).toEqual({ ok: true, launch: params });
  });

  test("a nested URL with its own query and fragment stays one parameter", () => {
    const params = { ...play, return: "https://cc.test/back?a=1&b=2#frag", config: "https://cc.test/c?x=1&token=leak" };
    const r = roundTrip(LAUNCH_URL, params);
    expect(r.ok && r.launch.return).toBe("https://cc.test/back?a=1&b=2#frag");
    expect(r.ok && r.launch.config).toBe("https://cc.test/c?x=1&token=leak");
    const built = new URL(buildLaunchUrl(LAUNCH_URL, params));
    expect([...built.searchParams.keys()].sort()).toEqual(["config", "gameVersion", "mode", "player", "return", "server", "session", "v"]);
  });
});

describe("buildLaunchUrl output", () => {
  test("secrets are in the fragment and never in the part before it", () => {
    const built = buildLaunchUrl(LAUNCH_URL, playtest);
    const before = built.slice(0, built.indexOf("#"));
    expect(before).not.toContain(playtest.token);
    expect(before).not.toContain(playtest.grant!);
    expect(before).not.toContain("token=");
    expect(before).not.toContain("grant=");
    expect(new URL(built).hash).toContain(`token=${playtest.token}`);
  });

  test("query parameters already on the launch URL are kept", () => {
    const built = new URL(buildLaunchUrl(`${LAUNCH_URL}?theme=dark&lang=en`, play));
    expect(built.searchParams.get("theme")).toBe("dark");
    expect(built.searchParams.get("lang")).toBe("en");
    expect(built.pathname).toBe("/play");
  });

  test("the launch URL's own fragment is replaced and a stray token or grant in its query is dropped", () => {
    const built = new URL(buildLaunchUrl(`${LAUNCH_URL}?token=old&grant=old#old`, play));
    expect(built.searchParams.has("token")).toBe(false);
    expect(built.searchParams.has("grant")).toBe(false);
    expect(built.hash).toBe(`#token=${play.token}`);
  });

  test("the server is normalized without a trailing slash", () => {
    const r = roundTrip(LAUNCH_URL, { ...play, server: "https://games.example.com/" });
    expect(r.ok && r.launch.server).toBe("https://games.example.com");
  });
});

describe("buildLaunchUrl throws", () => {
  const throws = (params: unknown, launchUrl = LAUNCH_URL) => () => buildLaunchUrl(launchUrl, params as LaunchParams);

  test("on a missing required field", () => {
    for (const name of ["server", "session", "player", "gameVersion", "token"]) {
      expect(throws({ ...play, [name]: "" })).toThrow(`missing required field ${name}`);
      expect(throws({ ...play, [name]: undefined })).toThrow(`missing required field ${name}`);
    }
  });

  test("on an invalid mode or an unsupported version", () => {
    expect(throws({ ...play, mode: "spectate" })).toThrow("invalid mode");
    expect(throws({ ...play, v: 2 })).toThrow("unsupported launch version 2");
    expect(throws({ ...play, v: undefined })).toThrow("unsupported launch version");
  });

  test("when play mode carries grant, configSave or assets", () => {
    expect(throws({ ...play, grant: "g" })).toThrow("grant is only allowed in playtest mode");
    expect(throws({ ...play, configSave: "https://cc.test/save" })).toThrow("configSave is only allowed in playtest mode");
    expect(throws({ ...play, assets: "https://cc.test/a" })).toThrow("assets is only allowed in playtest mode");
  });

  test("when a URL parameter is not http(s)", () => {
    for (const name of ["config", "definition", "return"]) {
      expect(throws({ ...play, [name]: "javascript:alert(1)" })).toThrow(`${name} must be an absolute http(s) URL`);
      expect(throws({ ...play, [name]: "/relative" })).toThrow(`${name} must be an absolute http(s) URL`);
      expect(throws({ ...play, [name]: "" })).toThrow(`${name} must be an absolute http(s) URL`);
    }
    for (const name of ["configSave", "assets"]) {
      expect(throws({ ...playtest, [name]: "ftp://cc.test/x" })).toThrow(`${name} must be an absolute http(s) URL`);
    }
    expect(throws(play, "javascript:alert(1)")).toThrow("launchUrl must be an absolute http(s) URL");
    expect(throws(play, "/play")).toThrow("launchUrl must be an absolute http(s) URL");
  });

  test("when the server is http on a non-loopback host, has credentials, or is not http(s)", () => {
    expect(throws({ ...play, server: "http://games.example.com" })).toThrow("server must be");
    expect(throws({ ...play, server: "https://user:pw@games.example.com" })).toThrow("server must be");
    expect(throws({ ...play, server: "ftp://games.example.com" })).toThrow("server must be");
  });

  test("when session or player is longer than the parser accepts", () => {
    expect(throws({ ...play, session: "s".repeat(201) })).toThrow("at most 200");
    expect(throws({ ...play, player: "p".repeat(201) })).toThrow("at most 200");
  });

  test("without putting the token or grant in the message", () => {
    for (const params of [{ ...play, grant: "grant-secret-7654321" }, { ...playtest, mode: "bad" }, { ...playtest, server: "ftp://x" }]) {
      try {
        buildLaunchUrl(LAUNCH_URL, params as unknown as LaunchParams);
      } catch (e) {
        expect((e as Error).message).not.toContain("tok-secret");
        expect((e as Error).message).not.toContain("grant-secret");
      }
    }
  });
});
