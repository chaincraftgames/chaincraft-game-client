import { describe, expect, test } from "bun:test";

import { parseCliArgs, type CliOptions } from "#lib/args";

const minimal = ["--client", "http://localhost:5173/play", "--game", "go-fish"];

function options(argv: string[]): CliOptions {
  const r = parseCliArgs(argv);
  if (r.kind !== "run") throw new Error(`expected run, got ${JSON.stringify(r)}`);
  return r.options;
}

const errorOf = (argv: string[]): string => {
  const r = parseCliArgs(argv);
  if (r.kind !== "error") throw new Error(`expected error, got ${r.kind}`);
  return r.message;
};

describe("parseCliArgs", () => {
  test("defaults", () => {
    expect(options(minimal)).toEqual({ client: "http://localhost:5173/play", server: "http://127.0.0.1:3790", game: "go-fish", seats: 2, mode: "playtest", write: false, port: 3799, open: true });
  });

  test("every option", () => {
    const o = options([...minimal, "--server", "https://games.example.com/", "--seats", "4", "--mode", "play", "--config", "cfg.json", "--write", "--port", "4000", "--no-open"]);
    expect(o).toEqual({ client: "http://localhost:5173/play", server: "https://games.example.com", game: "go-fish", seats: 4, mode: "play", config: "cfg.json", write: true, port: 4000, open: false });
  });

  test("--help wins over everything else", () => {
    expect(parseCliArgs(["--help"])).toEqual({ kind: "help" });
    expect(parseCliArgs(["-h"])).toEqual({ kind: "help" });
    expect(parseCliArgs([...minimal, "--help"])).toEqual({ kind: "help" });
  });

  test("--client and --game are required", () => {
    expect(errorOf(["--game", "g"])).toContain("--client is required");
    expect(errorOf(["--client", "http://localhost:5173"])).toContain("--game is required");
  });

  test("--client must be an http(s) URL", () => {
    expect(errorOf(["--client", "javascript:alert(1)", "--game", "g"])).toContain("--client");
    expect(errorOf(["--client", "/play", "--game", "g"])).toContain("--client");
  });

  test("--server must be https, or http on loopback, without credentials", () => {
    expect(errorOf([...minimal, "--server", "http://games.example.com"])).toContain("--server");
    expect(errorOf([...minimal, "--server", "https://u:p@games.example.com"])).toContain("--server");
    expect(errorOf([...minimal, "--server", "nope"])).toContain("--server");
  });

  test("--seats is a whole number from 1 to 16", () => {
    for (const bad of ["0", "17", "-1", "2.5", "two", ""]) expect(errorOf([...minimal, "--seats", bad])).toContain("--seats");
    expect(options([...minimal, "--seats", "16"]).seats).toBe(16);
    expect(options([...minimal, "--seats", "1"]).seats).toBe(1);
  });

  test("--mode is playtest or play", () => {
    expect(errorOf([...minimal, "--mode", "spectate"])).toContain("--mode");
  });

  test("--port is a whole number from 0 to 65535", () => {
    for (const bad of ["65536", "-1", "http", "80.5"]) expect(errorOf([...minimal, "--port", bad])).toContain("--port");
    expect(options([...minimal, "--port", "0"]).port).toBe(0);
  });

  test("--write needs --config", () => {
    expect(errorOf([...minimal, "--write"])).toContain("--write needs --config");
  });

  test("unknown options and positionals are errors", () => {
    expect(errorOf([...minimal, "--nope"])).toContain("nope");
    expect(errorOf([...minimal, "extra"])).toContain("extra");
  });
});
