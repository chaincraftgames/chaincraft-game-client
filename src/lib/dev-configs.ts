// Development only: configs kept in this checkout's .dev/configs folder (git-ignored), for games whose files must stay private.
// Only the dev routes read them; a production build answers 404 for those routes.
import { promises as fs } from "node:fs";
import path from "node:path";

export const LOCAL_CONFIG_DIR = path.join(process.cwd(), ".dev", "configs");
/** A bare .json file name: no folders, no dots at the start. */
export const LOCAL_CONFIG_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/;

export async function listLocalConfigs(dir = LOCAL_CONFIG_DIR): Promise<string[]> {
  try {
    return (await fs.readdir(dir)).filter((n) => LOCAL_CONFIG_NAME.test(n)).sort();
  } catch {
    return [];
  }
}

/** The file's text, or undefined when the name is not a bare .json name or no such file exists. */
export async function readLocalConfig(name: string, dir = LOCAL_CONFIG_DIR): Promise<string | undefined> {
  if (!LOCAL_CONFIG_NAME.test(name)) return undefined;
  try {
    return await fs.readFile(path.join(dir, name), "utf8");
  } catch {
    return undefined;
  }
}
