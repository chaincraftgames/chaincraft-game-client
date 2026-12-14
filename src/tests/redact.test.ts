import { describe, expect, test } from "bun:test";

import { addSecret, isSecretName, redactString, redactValue, REDACTED, stripUrl } from "@/lib/play/redact";

describe("redaction strips real credentials", () => {
  test("a secret this window holds is removed wherever it appears", () => {
    addSecret("player-token-0123456789");
    expect(redactString("wss://x/ws?playerToken=player-token-0123456789 failed")).not.toContain("0123456789");
    expect(redactString("oops player-token-0123456789 here")).toBe(`oops ${REDACTED} here`);
  });

  test("credential names are removed from objects, query strings and JSON text", () => {
    expect(redactValue({ playerToken: "abc", authorization: "Bearer zzz", nested: { password: "p" } })).toEqual({ playerToken: REDACTED, authorization: REDACTED, nested: { password: REDACTED } });
    expect(redactString("https://x/y?joinCode=AB12&keep=1")).toBe(`https://x/y?joinCode=${REDACTED}&keep=1`);
    expect(redactString('{"grant":"g1","other":"o"}')).toBe(`{"grant":"${REDACTED}","other":"o"}`);
    expect(redactString("Authorization: Bearer abc.def-ghi")).toContain(`Bearer ${REDACTED}`);
  });

  test("names match exactly, whatever the spelling of separators", () => {
    expect(isSecretName("player_token")).toBe(true);
    expect(isSecretName("Player-Token")).toBe(true);
    expect(isSecretName("configGrant")).toBe(true);
  });
});

describe("redaction keeps game data", () => {
  test("a game property that merely contains the word token is not blanked", () => {
    for (const name of ["tokenCount", "tokens", "token", "secretPlan", "signature", "tokenOwner", "grants"]) {
      expect(isSecretName(name)).toBe(false);
    }
    const value = { tokenCount: 3, tokens: ["a"], secretPlan: "x", name: "Token Dragon" };
    expect(redactValue(value)).toEqual(value);
    expect(redactString("tokenCount=3&tokens=2")).toBe("tokenCount=3&tokens=2");
    expect(redactString('{"tokenCount":"3"}')).toBe('{"tokenCount":"3"}');
  });

  test("a short secret does not garble a longer word", () => {
    addSecret("AB12");
    expect(redactString("TAB123 and AB12 and xAB12")).toBe(`TAB123 and ${REDACTED} and xAB12`);
  });

  test("handles cycles and depth without throwing", () => {
    const a: Record<string, unknown> = {};
    a.self = a;
    expect(() => redactValue(a)).not.toThrow();
  });
});

describe("stripUrl", () => {
  test("drops query and fragment", () => {
    expect(stripUrl("https://cc.test/play?x=1#token=abc")).toBe("https://cc.test/play");
    expect(stripUrl(undefined)).toBeNull();
  });
});
