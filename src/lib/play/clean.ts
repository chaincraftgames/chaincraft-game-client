// Checks a part of the config against the shape this client reads, and leaves out only what does not fit. A config is written by hand or by
// a tool, and one wrong value (a label that is an object, a list that is a number) must never reach the page, where it would stop the match.

export type Shape =
  | "string"
  | "boolean"
  | "strings"
  /** A whole number from `min` to `max`. */
  | { min: number; max: number }
  | { oneOf: readonly (string | number)[] }
  /** Any keys, each value of the same shape. */
  | { each: Shape }
  /** Known keys only; any other is ignored. An entry missing a `required` key is left out. */
  | { fields: Record<string, Shape>; required?: readonly string[] };

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The parts of `value` that fit `shape`, or undefined when none of it does. `leftOut` gets the path of everything that did not fit. */
export function clean(value: unknown, shape: Shape, path: string, leftOut: string[]): unknown {
  const drop = () => {
    leftOut.push(path);
    return undefined;
  };
  if (shape === "strings") return Array.isArray(value) && value.every((v) => typeof v === "string") ? value : drop();
  if (typeof shape === "string") return typeof value === shape ? value : drop();
  if ("oneOf" in shape) return shape.oneOf.includes(value as string | number) ? value : drop();
  if ("min" in shape) return Number.isInteger(value) && (value as number) >= shape.min && (value as number) <= shape.max ? value : drop();
  if (!isRecord(value)) return drop();
  const out: [string, unknown][] = [];
  for (const [key, v] of Object.entries(value)) {
    const inner = "each" in shape ? shape.each : Object.hasOwn(shape.fields, key) ? shape.fields[key] : undefined;
    // null says "none", the same as leaving the key out.
    if (!inner || v === undefined || v === null) continue;
    const kept = clean(v, inner, `${path}.${key}`, leftOut);
    if (kept !== undefined) out.push([key, kept]);
  }
  const result = Object.fromEntries(out);
  if ("fields" in shape && shape.required?.some((key) => !Object.hasOwn(result, key))) return drop();
  return result;
}
