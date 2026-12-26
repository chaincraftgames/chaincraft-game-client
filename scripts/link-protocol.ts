// Runs after `bun install` (postinstall), the same as chaincraft-web's scripts/link-engine.ts. Bun installs a file: dependency as a
// folder of per-file symlinks, and Turbopack can't read a symlinked package.json, so @chaincraftgames/protocol (game-server/packages/protocol,
// checked out next to this repo) would fail to resolve. Replace it with one directory link, as npm does.
import { lstatSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));

for (const [name, spec] of Object.entries<string>(pkg.dependencies)) {
  if (!spec.startsWith("file:")) continue;
  const target = path.resolve(root, spec.slice("file:".length));
  const at = path.join(root, "node_modules", name);
  try {
    if (lstatSync(at).isSymbolicLink()) continue;
  } catch {}
  rmSync(at, { recursive: true, force: true });
  symlinkSync(target, at, "dir");
  console.log(`linked ${name} -> ${path.relative(root, target)}`);
}
