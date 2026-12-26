import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const PACKAGE = join(import.meta.dir, "..");
const SCRIPT = join(PACKAGE, "scripts", "check-browser-safe.sh");

/** The same script the pre-commit hook runs, so the hook and this test cannot disagree. */
function scan(dir: string): { status: number | null; found: string[] } {
  const r = spawnSync("sh", [SCRIPT, dir], { encoding: "utf8" });
  return { status: r.status, found: r.stderr.split("\n").filter((l) => l.includes(" imports ")) };
}

function withFiles<T>(files: Record<string, string>, run: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "browser-safe-"));
  try {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), content);
    }
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("the main entry is browser-safe", () => {
  test("no file under src/ imports node:, a Node builtin, or a dependency", () => {
    expect(scan(join(PACKAGE, "src"))).toEqual({ status: 0, found: [] });
  });

  test("index.ts re-exports the contract, parse, build and config modules, and nothing else", () => {
    const lines = readFileSync(join(PACKAGE, "src", "index.ts"), "utf8").split("\n").filter((l) => l.trim() !== "");
    expect(lines.sort()).toEqual(["contract", "parse", "build", "config"].map((m) => `export * from "#lib/${m}";`).sort());
  });
});

describe("the import scan", () => {
  test("catches node: imports, bare builtins, dependencies and dynamic forms, in nested folders", () => {
    const result = withFiles(
      {
        "a.ts": [
          'import { readFile } from "node:fs/promises";',
          'import path from "path";',
          'import type { T } from "@chaincraftgames/protocol";',
          'export * from "zod";',
          'import "side-effect";',
          'const x = await import("node:crypto");',
          'const y = require("fs");',
          'import { ok } from "#lib/parse";',
          'import { ok2 } from "./config.js";',
          'export { ok3 } from "../x";',
        ].join("\n"),
        "nested/b.ts": 'import { a } from "node:os";',
      },
      scan,
    );
    expect(result.status).toBe(1);
    const specifiers = result.found.map((l) => /imports "(.+)"$/.exec(l)![1]).sort();
    expect(specifiers).toEqual(["@chaincraftgames/protocol", "fs", "node:crypto", "node:fs/promises", "node:os", "path", "side-effect", "zod"].sort());
    expect(result.found.some((l) => l.includes("nested/b.ts"))).toBe(true);
  });

  test("reads a multi-line import by its closing line", () => {
    const result = withFiles({ "m.ts": 'import {\n  a,\n  b,\n} from "node:os";\n' }, scan);
    expect(result.status).toBe(1);
    expect(result.found).toHaveLength(1);
  });

  test("ignores comments", () => {
    const source = '// reads from "node:fs" when run\n/* import x from "zod" */\n * from "path"\nimport { a } from "#lib/contract";\n';
    expect(withFiles({ "c.ts": source }, scan)).toEqual({ status: 0, found: [] });
  });

  test("passes a clean tree", () => {
    expect(withFiles({ "ok.ts": 'import { a } from "#lib/contract";\nexport const b = 1;\n' }, scan)).toEqual({ status: 0, found: [] });
  });
});
