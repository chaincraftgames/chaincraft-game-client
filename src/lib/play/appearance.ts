// Pure: the appearance part of a client config (docs/CONFIG_FORMAT.md), checked and read here.
// {"version":1,"classColors":{"<class value>":"#rrggbb", ...}}. Presentation only, never rules.
// Optional keys: "modeProperty", "edits" and "compactZones" (the only zones compact mode collapses).
// Nothing here changes match state.

export const APPEARANCE_VERSION = 1;
/** Every appearance file ends so; every layouts reader skips these by this suffix. */
export const APPEARANCE_SUFFIX = ".appearance.json";
/** Unmapped classes, and every class when there is no valid file: the cards' existing grey (the --cc-line token). */
export const DEFAULT_CLASS_COLOR = "var(--cc-line)";

const HEX = /^#[0-9a-fA-F]{6}$/;

export type ClassColors = Record<string, string>;

/**
 * How the spec edits one property: the action that edits it, its
 * input roles in the order the engine asks (one "piece" and one "value"), and
 * the game property the spec sets true around the write.
 */
export type EditSpec = { action: string; inputs: string[]; flag: string };
/** Property name -> how the spec edits it. */
export type EditsTable = Record<string, EditSpec>;

/**
 * A zone compact mode may collapse: a spec inventory id and its
 * owner, resolved against the seat being viewed as layouts name zones.
 */
export type CompactZone = { inventory: string; owner: "self" | "opponent" | "game" };

export type ParsedAppearance =
  | { ok: true; classColors: ClassColors; classProperty?: string; modeProperty?: string; edits?: EditsTable; compactZones?: CompactZone[] }
  | { ok: false; reason: string };

/** Whether a file name in the layouts folder is an appearance file, never a layout or pointer. */
export function isAppearanceFile(name: string): boolean {
  return name.endsWith(APPEARANCE_SUFFIX);
}

export const isHexColor = (value: unknown): value is string => typeof value === "string" && HEX.test(value);

const KEYS = ["version", "classColors", "classProperty", "modeProperty", "edits", "compactZones"];
const EDIT_KEYS = ["action", "inputs", "flag"];
const COMPACT_ZONE_KEYS = ["inventory", "owner"];
const COMPACT_OWNERS = ["self", "opponent", "game"];
const nonEmpty = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

/** Checks an edits table; the table, or why it is not valid. */
export function parseEdits(raw: unknown): { ok: true; edits: EditsTable } | { ok: false; reason: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, reason: "edits must be an object." };
  const edits: EditsTable = {};
  const actions: string[] = [];
  for (const [property, entry] of Object.entries(raw)) {
    const at = `edits ${JSON.stringify(property)}`;
    if (property.trim() === "") return { ok: false, reason: "An edits property name is empty." };
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return { ok: false, reason: `${at} must be an object.` };
    const e = entry as Record<string, unknown>;
    const extra = Object.keys(e).filter((key) => !EDIT_KEYS.includes(key));
    if (extra.length > 0) return { ok: false, reason: `${at}: unknown key ${extra.map((k) => JSON.stringify(k)).join(", ")}.` };
    if (!nonEmpty(e.action)) return { ok: false, reason: `${at}: action must be a non-empty action id.` };
    if (actions.includes(e.action)) return { ok: false, reason: `${at}: action ${JSON.stringify(e.action)} already edits another property.` };
    const inputs = e.inputs;
    if (!Array.isArray(inputs) || inputs.length === 0 || !inputs.every(nonEmpty))
      return { ok: false, reason: `${at}: inputs must be a non-empty list of input roles.` };
    if (new Set(inputs).size !== inputs.length) return { ok: false, reason: `${at}: an input role is listed twice.` };
    if (!inputs.includes("piece") || !inputs.includes("value")) return { ok: false, reason: `${at}: inputs must name the "piece" and "value" roles.` };
    if (!nonEmpty(e.flag)) return { ok: false, reason: `${at}: flag must be a non-empty game property name.` };
    actions.push(e.action);
    Object.defineProperty(edits, property, {
      value: { action: e.action, inputs: [...inputs], flag: e.flag },
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return { ok: true, edits };
}

/** Checks a compactZones list; the list, or why it is not valid. */
export function parseCompactZones(raw: unknown): { ok: true; compactZones: CompactZone[] } | { ok: false; reason: string } {
  if (!Array.isArray(raw)) return { ok: false, reason: "compactZones must be a list." };
  const compactZones: CompactZone[] = [];
  for (const [i, entry] of raw.entries()) {
    const at = `compactZones entry ${i + 1}`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return { ok: false, reason: `${at} must be an object.` };
    const e = entry as Record<string, unknown>;
    const extra = Object.keys(e).filter((key) => !COMPACT_ZONE_KEYS.includes(key));
    if (extra.length > 0) return { ok: false, reason: `${at}: unknown key ${extra.map((k) => JSON.stringify(k)).join(", ")}.` };
    if (!nonEmpty(e.inventory)) return { ok: false, reason: `${at}: inventory must be a non-empty inventory id.` };
    if (typeof e.owner !== "string" || !COMPACT_OWNERS.includes(e.owner))
      return { ok: false, reason: `${at}: owner must be "self", "opponent" or "game".` };
    const zone = { inventory: e.inventory, owner: e.owner as CompactZone["owner"] };
    if (compactZones.some((z) => z.inventory === zone.inventory && z.owner === zone.owner))
      return { ok: false, reason: `${at}: ${JSON.stringify(zone.inventory)} for ${zone.owner} is already listed.` };
    compactZones.push(zone);
  }
  return { ok: true, compactZones };
}

/**
 * Checks a whole appearance file, strictly: version 1, classColors (non-empty
 * keys, 6-digit hex values), optionally classProperty (the piece property whose
 * value picks a class color), modeProperty (a non-empty game
 * property name, ), edits (parseEdits, ) and compactZones
 * (parseCompactZones, ); no other key.
 */
export function parseAppearance(raw: unknown): ParsedAppearance {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, reason: "The file is not a JSON object." };
  const value = raw as Record<string, unknown>;
  const extra = Object.keys(value).filter((key) => !KEYS.includes(key));
  if (extra.length > 0) return { ok: false, reason: `Unknown key ${extra.map((k) => JSON.stringify(k)).join(", ")}.` };
  if (value.version !== APPEARANCE_VERSION) return { ok: false, reason: `version must be ${APPEARANCE_VERSION}.` };
  const colors = value.classColors;
  if (!colors || typeof colors !== "object" || Array.isArray(colors)) return { ok: false, reason: "classColors must be an object." };
  const classColors: ClassColors = {};
  for (const [key, color] of Object.entries(colors)) {
    if (key === "") return { ok: false, reason: "A class name is empty." };
    if (!isHexColor(color)) return { ok: false, reason: `${JSON.stringify(key)} is not a 6-digit hex color (#rrggbb).` };
    Object.defineProperty(classColors, key, { value: color, enumerable: true, writable: true, configurable: true });
  }
  const classProperty = value.classProperty;
  if (classProperty !== undefined && !nonEmpty(classProperty)) return { ok: false, reason: "classProperty must be a non-empty piece property name." };
  const mode = value.modeProperty;
  if (mode !== undefined && (typeof mode !== "string" || mode.trim() === ""))
    return { ok: false, reason: "modeProperty must be a non-empty game property name." };
  let edits: EditsTable | undefined;
  if (value.edits !== undefined) {
    const parsed = parseEdits(value.edits);
    if (!parsed.ok) return parsed;
    edits = parsed.edits;
  }
  let compactZones: CompactZone[] | undefined;
  if (value.compactZones !== undefined) {
    const parsed = parseCompactZones(value.compactZones);
    if (!parsed.ok) return parsed;
    compactZones = parsed.compactZones;
  }
  return {
    ok: true,
    classColors,
    ...(classProperty === undefined ? {} : { classProperty }),
    ...(mode === undefined ? {} : { modeProperty: mode as string }),
    ...(edits === undefined ? {} : { edits }),
    ...(compactZones === undefined ? {} : { compactZones }),
  };
}

/**
 * The mode a seat view is in: the file's modeProperty when the
 * projection's game property of that name is exactly true, else undefined.
 * Presentation only; no modeProperty, no check.
 */
export function activeMode(modeProperty: string | undefined, view: { gameProperties?: Record<string, unknown> } | undefined): string | undefined {
  if (!modeProperty || !view?.gameProperties || !Object.hasOwn(view.gameProperties, modeProperty)) return undefined;
  return view.gameProperties[modeProperty] === true ? modeProperty : undefined;
}

/** The file's whole text. */
export function appearanceText(classColors: ClassColors): string {
  return `${JSON.stringify({ version: APPEARANCE_VERSION, classColors }, null, 2)}\n`;
}

/** The color a class value maps to, or undefined (grey) when it is not a mapped string. */
export function classColorFor(classColors: ClassColors | null | undefined, value: unknown): string | undefined {
  if (!classColors || typeof value !== "string" || !Object.hasOwn(classColors, value)) return undefined;
  const color = classColors[value];
  return isHexColor(color) ? color : undefined;
}
