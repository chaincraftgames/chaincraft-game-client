// Redaction for the play log. Applied before a log entry is stored,
// again to every line before it is shown, and to the Copy header.
//
// Removed: credentials, three ways:
// - by value: any secret this window has been handed (the player token, the config grant, a join code), wherever it appears inside a
//   string. This is the real protection: it does not depend on how a key is named.
// - by name: a value under a key or parameter that names a credential EXACTLY (CREDENTIAL_NAMES below), at any depth.
// - inside URLs and query-like text: the value of any query or fragment parameter with such a name.
//
// By name is deliberately NOT a substring match. A game's own properties and piece ids are put in these logs, and a game may have a
// property called "tokenCount", "tokens", "secretPlan", "signature" or even "token"; none of those is a credential and none is blanked.
// A real credential this window holds is caught by value whatever it is called.
//
// No imports: pure string and object work, so the tests run it directly.

export const REDACTED = "[redacted]";

/**
 * Key and parameter names that are credentials by themselves (compared lower-case, letters and digits only, so `player_token`,
 * `playerToken` and `player-token` are one name). Exact names only: see the note at the top of this file.
 */
export const CREDENTIAL_NAMES: ReadonlySet<string> = new Set([
  "playertoken",
  "accesstoken",
  "authtoken",
  "bearertoken",
  "refreshtoken",
  "idtoken",
  "sessiontoken",
  "configgrant",
  "grant",
  "joincode",
  "password",
  "passwd",
  "clientsecret",
  "apikey",
  "privatekey",
  "authorization",
  "cookie",
  "setcookie",
]);

export function isSecretName(name: string): boolean {
  return CREDENTIAL_NAMES.has(name.toLowerCase().replace(/[^a-z0-9]/g, ""));
}

/** Secrets this window holds, kept in memory only, so they can be removed from any text. */
const secrets = new Set<string>();

/**
 * Registers a secret value (the player token, the config grant, a join code). Short values (join
 * codes are 4 characters) are removed only where they stand alone, so a code
 * that happens to spell part of a longer word does not garble it.
 */
export function addSecret(value: unknown): void {
  if (typeof value === "string" && value.trim().length > 0) secrets.add(value.trim());
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function decodeName(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

export function redactString(text: string): string {
  let out = text;
  for (const secret of secrets) {
    if (!out.includes(secret)) continue;
    out =
      secret.length >= 12
        ? out.split(secret).join(REDACTED)
        : out.replace(new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(secret)}(?![A-Za-z0-9])`, "g"), `$1${REDACTED}`);
  }
  // name=value pairs: URL query strings, fragments, and the same shape in plain text.
  out = out.replace(/(^|[?&#;\s])([^=&#?\s"']+)=([^&#\s"']*)/g, (whole, pre: string, name: string) =>
    isSecretName(decodeName(name)) ? `${pre}${name}=${REDACTED}` : whole
  );
  // "name": "value" pairs inside JSON text (an error message can quote a frame).
  out = out.replace(/"([^"\\]+)"(\s*:\s*)"(?:[^"\\]|\\.)*"/g, (whole, name: string, colon: string) =>
    isSecretName(name) ? `"${name}"${colon}"${REDACTED}"` : whole
  );
  out = out.replace(/\b(bearer)\s+[A-Za-z0-9._~+/=-]+/gi, `$1 ${REDACTED}`);
  return out;
}

/** A redacted copy of any JSON-like value: strings, arrays and objects at any depth. */
export function redactValue(value: unknown): unknown {
  return redactAt(value, new WeakSet(), 0);
}

function redactAt(value: unknown, seen: WeakSet<object>, depth: number): unknown {
  if (typeof value === "string") return redactString(value);
  if (value === null || typeof value !== "object") return value;
  if (depth > 32 || seen.has(value)) return "[not copied]";
  seen.add(value);
  if (Array.isArray(value)) return value.map((v) => redactAt(v, seen, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    out[redactString(key)] = isSecretName(key) && v !== undefined && v !== null ? REDACTED : redactAt(v, seen, depth + 1);
  }
  return out;
}

/** A URL with its query string and fragment removed, then redacted. */
export function stripUrl(url: string | undefined): string | null {
  if (!url) return null;
  let bare: string;
  try {
    const u = new URL(url);
    bare = `${u.origin}${u.pathname}`;
  } catch {
    bare = url.split(/[?#]/)[0];
  }
  return redactString(bare);
}
