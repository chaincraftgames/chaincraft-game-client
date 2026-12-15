// What the automatic table shows. The client knows no game, so it does not guess which values matter from their names or
// what they look like: it shows what the server sends to this seat, and the config can keep a single value behind the menu's
// "Details" switch (`show: false` on the property in the config's display part; `show: true` is the same as saying nothing).
// Nothing is deleted: Details shows it again.
//
// The only checks left here are about form, not meaning: a value a person can read as text (a string, a number or a
// true/false), and a string that holds no characters.

export interface PropertySpec {
  /** The config's say: false keeps the value behind Details. */
  show?: boolean;
}

/** A value that can be written as plain text. Anything else (an object, a list) has no plain-text form here. */
export const isPlainValue = (v: unknown): v is string | number | boolean => (typeof v === "string" && v.trim() !== "") || typeof v === "number" || typeof v === "boolean";

/** Plain text for a value: true/false read as yes/no. */
export const plainText = (v: string | number | boolean): string => (typeof v === "boolean" ? (v ? "yes" : "no") : String(v));

/** Whether the config keeps this value behind Details. Absent or `show: true` means shown. */
export const hiddenByConfig = (spec?: PropertySpec): boolean => spec?.show === false;
