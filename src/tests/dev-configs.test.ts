import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { listLocalConfigs, LOCAL_CONFIG_NAME, readLocalConfig } from "@/lib/dev-configs";

// Local configs are read from one folder, by bare file name only.
let dir = "";
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "cfg-"));
  writeFileSync(path.join(dir, "one.json"), '{"a":1}');
  writeFileSync(path.join(dir, "notes.txt"), "x");
  writeFileSync(path.join(dir, ".hidden.json"), "{}");
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("local configs", () => {
  test("only bare .json files are listed", async () => {
    expect(await listLocalConfigs(dir)).toEqual(["one.json"]);
    expect(await listLocalConfigs(path.join(dir, "missing"))).toEqual([]);
  });
  test("a file is read by its bare name", async () => {
    expect(await readLocalConfig("one.json", dir)).toBe('{"a":1}');
    expect(await readLocalConfig("two.json", dir)).toBeUndefined();
  });
  test("a name with a folder, a dot start or another extension is refused", async () => {
    for (const bad of ["../one.json", "a/b.json", ".hidden.json", "one.txt", "", "one.json/../x.json"]) {
      expect(LOCAL_CONFIG_NAME.test(bad)).toBe(false);
      expect(await readLocalConfig(bad, dir)).toBeUndefined();
    }
  });
});
