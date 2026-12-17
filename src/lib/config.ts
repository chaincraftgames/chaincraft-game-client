// The client config: ChainCraft stores it with the game version and gives it back to this client unchanged, without reading it. The
// format and its versions are this client's own. One JSON document:
//
//   {
//     "format": "chaincraft-client-config",
//     "version": 1,
//     "layout":     { ...a table layout, docs/CONFIG_FORMAT.md: regions and zones for the Board },
//     "display":    { ...labels the game's spec gives its inventories, actions and pieces },
//     "appearance": { "version": 1, "classColors": { "<class>": "#rrggbb" }, ... },
//     "grids":      { "<inventory id>": { "columns": "<property>", "rows": "<property>", "pieces": [...] } },
//     "rules":      "plain text: how the game is played, shown by the menu's Rules item"
//   }
//
// Every part is optional and is checked on its own: a part that is not valid is dropped (and noted), never a reason to stop the match.
// Config is presentation only; it never changes a rule or what a seat may see.
//
// GET <config>: 200 is the document; 204 (or no config URL) means none, and the client draws an automatic table. Any other answer,
// a network failure, a body that is not JSON, or a format this client does not know also means none.

import { parseAppearance, type ClassColors, type CompactZone, type EditsTable } from "./play/appearance";
import { clean, type Shape } from "./play/clean";
import type { GameDisplay } from "./play/generic-table";
import type { GridDecls } from "./play/grid-decl";
import { checkLayout, type PlayLayout } from "./play/layout";

export const CONFIG_FORMAT = "chaincraft-client-config";
export const CONFIG_VERSION = 1;
/**
 * The most bytes of config the client reads (the contract's own size limit is still to be set; this is the client's). It is counted
 * in bytes as they arrive, so a body that is bigger is cut off at the limit and never held whole in memory.
 */
export const MAX_CONFIG_BYTES = 2_000_000;
export const CONFIG_TIMEOUT_MS = 8000;

export interface ClientAppearance {
  classColors: ClassColors;
  /** The piece property whose value picks the class color (the game's name for it); absent, no piece is colored by class. */
  classProperty?: string;
  modeProperty?: string;
  edits?: EditsTable;
  compactZones?: CompactZone[];
}

/** What the table reads from a config: every part present only when it was valid. */
export interface ClientConfig {
  layout?: PlayLayout;
  display?: GameDisplay;
  appearance?: ClientAppearance;
  grids?: GridDecls;
  /** Plain text on how the game is played. The menu's Rules item shows it, and only when it is here. */
  rules?: string;
}

const COUNT: Shape = { min: 0, max: 1000 };
/** What GameDisplay reads, except `details`: that is the viewer's own switch, never the config's. */
const DISPLAY: Shape = {
  fields: {
    name: "string",
    playerCount: { fields: { min: COUNT, max: COUNT } },
    inventories: {
      each: {
        fields: { label: "string", description: "string", displayHint: "string", visibility: "string", show: "boolean", pile: { oneOf: ["stack", "fan"] } },
      },
    },
    actions: { each: { fields: { label: "string", description: "string", inputs: { each: { fields: { label: "string" } } } } } },
    pieceTypes: {
      each: {
        fields: {
          description: "string",
          order: "strings",
          nameProperty: "string",
          properties: { each: { fields: { label: "string", description: "string", show: "boolean" } } },
        },
      },
    },
    state: {
      fields: {
        game: { each: { fields: { description: "string", show: "boolean" } } },
        player: { each: { fields: { description: "string", show: "boolean", out: "boolean" } } },
      },
    },
  },
};
/** Most columns or rows of a declared board: every cell is drawn, so a huge one would freeze the page. */
const MAX_GRID_SIDE = 100;
const SIDE: Shape = { min: 1, max: MAX_GRID_SIDE };
const GRIDS: Shape = {
  each: {
    fields: {
      columns: "string",
      rows: "string",
      pieces: "strings",
      size: { fields: { columns: SIDE, rows: SIDE, first: { oneOf: [0, 1] } }, required: ["columns", "rows", "first"] },
      answers: { each: { fields: { column: "string", row: "string" }, required: ["column", "row"] } },
      show: "strings",
      cellShape: { oneOf: ["square", "card"] },
    },
    required: ["columns", "rows", "pieces"],
  },
};

/** Most characters of rules text kept (a page of rules, not a book). */
export const MAX_RULES_CHARS = 20000;

export type ConfigOutcome =
  | { status: "loaded"; config: ClientConfig; etag?: string; notes: string[] }
  /** No config applies: the launch gave none, the server said 204, or it could not be used. `reason` is for the report only. */
  | { status: "none"; reason: "no-url" | "empty" | "unavailable" | "unusable"; notes: string[] };

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

const leftOutNote = (path: string) => `The config's ${path.slice(0, 120)} is not valid and was left out.`;

/** Reads a config document that was already parsed from JSON. */
export function parseConfig(raw: unknown): { config: ClientConfig; notes: string[] } | { problem: string } {
  if (!isRecord(raw)) return { problem: "The config is not a JSON object." };
  if (raw.format !== CONFIG_FORMAT) return { problem: "The config is not in a format this client knows." };
  if (raw.version !== CONFIG_VERSION) return { problem: `The config is version ${String(raw.version).slice(0, 12)}; this client reads version ${CONFIG_VERSION}.` };
  const config: ClientConfig = {};
  const notes: string[] = [];
  if (raw.layout !== undefined) {
    const checked = checkLayout(raw.layout);
    if (checked.ok) config.layout = checked.layout;
    else notes.push(`The config's layout is not valid and was left out (${checked.reason}).`);
  }
  if (raw.display !== undefined) {
    const leftOut: string[] = [];
    const display = clean(raw.display, DISPLAY, "display", leftOut);
    if (display) config.display = display as GameDisplay;
    notes.push(...leftOut.map(leftOutNote));
  }
  // A piece type's name property named in the display part also names its pieces on a layout's table, unless the layout names one itself.
  if (config.layout && config.display?.pieceTypes) {
    const named: Record<string, string> = {};
    for (const [typeId, spec] of Object.entries(config.display.pieceTypes)) {
      if (typeof spec?.nameProperty === "string" && spec.nameProperty && config.layout.pieceTitle?.[typeId] === undefined) named[typeId] = spec.nameProperty;
    }
    if (Object.keys(named).length > 0) config.layout = { ...config.layout, pieceTitle: { ...named, ...config.layout.pieceTitle } };
  }
  if (raw.appearance !== undefined) {
    const parsed = parseAppearance(raw.appearance);
    if (parsed.ok) {
      const { ok: _ok, ...appearance } = parsed;
      void _ok;
      config.appearance = appearance;
    } else notes.push(`The config's appearance is not valid and was left out (${parsed.reason}).`);
  }
  if (raw.grids !== undefined) {
    const leftOut: string[] = [];
    const grids = clean(raw.grids, GRIDS, "grids", leftOut) as GridDecls | undefined;
    if (grids && (leftOut.length === 0 || Object.keys(grids).length > 0)) config.grids = grids;
    notes.push(...leftOut.map(leftOutNote));
  }
  if (raw.rules !== undefined) {
    if (typeof raw.rules === "string" && raw.rules.trim() !== "" && raw.rules.length <= MAX_RULES_CHARS) config.rules = raw.rules;
    else notes.push("The config's rules are not valid text and were left out.");
  }
  return { config, notes };
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Pick<Response, "status" | "ok" | "headers" | "text"> & { body?: ReadableStream<Uint8Array> | null }>;

/**
 * The body as text, or "too-large" as soon as it passes `max` bytes. A Content-Length over the limit is refused without reading; a
 * streamed body is counted chunk by chunk and cancelled at the limit; a response that cannot be streamed is read once and then counted in bytes.
 */
export async function readLimited(res: Awaited<ReturnType<FetchLike>>, max: number): Promise<string | "too-large"> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) {
    void res.body?.cancel().catch(() => undefined);
    return "too-large";
  }
  const reader = res.body?.getReader();
  if (!reader) {
    const text = await res.text();
    return new TextEncoder().encode(text).byteLength > max ? "too-large" : text;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      void reader.cancel().catch(() => undefined);
      return "too-large";
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

/**
 * GET <config>: 200 loads, 204 means none. Never throws: whatever goes wrong is "none" with a reason, because the client must work with no config.
 * The request carries no cookies and no credentials.
 */
export async function loadConfig(url: string | undefined, fetchImpl: FetchLike = (u, i) => fetch(u, i)): Promise<ConfigOutcome> {
  if (!url) return { status: "none", reason: "no-url", notes: [] };
  const controller = typeof AbortController === "undefined" ? undefined : new AbortController();
  const timer = controller ? setTimeout(() => controller.abort(), CONFIG_TIMEOUT_MS) : undefined;
  try {
    const res = await fetchImpl(url, { method: "GET", credentials: "omit", cache: "no-store", headers: { accept: "application/json" }, signal: controller?.signal });
    if (res.status === 204) return { status: "none", reason: "empty", notes: [] };
    if (res.status !== 200) return { status: "none", reason: "unavailable", notes: [`The config answered ${res.status}; an automatic table is used.`] };
    const text = await readLimited(res, MAX_CONFIG_BYTES);
    if (text === "too-large") return { status: "none", reason: "unusable", notes: ["The config is too large; an automatic table is used."] };
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return { status: "none", reason: "unusable", notes: ["The config is not JSON; an automatic table is used."] };
    }
    const parsed = parseConfig(body);
    if ("problem" in parsed) return { status: "none", reason: "unusable", notes: [`${parsed.problem} An automatic table is used.`] };
    const etag = res.headers.get("etag") ?? undefined;
    return { status: "loaded", config: parsed.config, ...(etag ? { etag } : {}), notes: parsed.notes };
  } catch {
    return { status: "none", reason: "unavailable", notes: ["The config could not be fetched; an automatic table is used."] };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
