// Reads and saves the client config (docs/client-launch-contract.md, sections 4 and 5).
// The config is opaque: this module never looks inside it. Neither function throws, and the grant
// appears only in the Authorization header, never in a result.

/** The subset of `fetch` used here. */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface ConfigOptions {
  fetch?: FetchLike;
  /** Limit in bytes for a config body, read or written. No default: the contract has not settled a size limit. */
  maxBytes?: number;
  /** Covers the whole exchange, body included. Default 8000. */
  timeoutMs?: number;
}

export type GetConfigResult =
  | { status: "loaded"; body: unknown; etag?: string }
  | { status: "none"; reason: "no-url" | "empty" | "unusable" };

export type SaveConfigResult =
  | { ok: true; etag?: string }
  /** `status` is 0 when there was no response (network error, timeout, nothing sent). */
  | {
      ok: false;
      reason:
        | "unauthorized"
        | "forbidden"
        | "conflict"
        | "too-large"
        | "failed";
      status: number;
    };

const DEFAULT_TIMEOUT_MS = 8000;

const defaultFetch: FetchLike = (url, init) => fetch(url, init);

/** Aborts `run` and rejects when `timeoutMs` passes, even if `run` ignores the signal. */
async function withTimeout<T>(
  timeoutMs: number,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("timeout"));
    }, timeoutMs);
  });
  try {
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** The body as text, or undefined when it is over `maxBytes`. Stops reading as soon as the cap is passed. */
async function readBody(
  res: Response,
  maxBytes: number | undefined,
): Promise<string | undefined> {
  const tooBig = (bytes: number): boolean =>
    maxBytes !== undefined && bytes > maxBytes;

  if (tooBig(Number(res.headers.get("content-length")))) {
    await res.body?.cancel().catch(() => undefined);
    return undefined;
  }
  if (!res.body) {
    const text = await res.text();
    return tooBig(new TextEncoder().encode(text).length) ? undefined : text;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (tooBig(total)) {
      await reader.cancel().catch(() => undefined);
      return undefined;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** GET the config. `200` loads, `204` is "none", and anything that goes wrong is "none" too: a client must work without config. */
export async function getConfig(
  url: string | undefined,
  opts: ConfigOptions = {},
): Promise<GetConfigResult> {
  if (!url) return { status: "none", reason: "no-url" };
  const doFetch = opts.fetch ?? defaultFetch;
  try {
    return await withTimeout<GetConfigResult>(
      opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      async (signal) => {
        const res = await doFetch(url, {
          method: "GET",
          credentials: "omit",
          cache: "no-store",
          headers: { accept: "application/json" },
          signal,
        });
        if (res.status === 204) return { status: "none", reason: "empty" };
        if (res.status !== 200) return { status: "none", reason: "unusable" };
        const text = await readBody(res, opts.maxBytes);
        if (text === undefined) return { status: "none", reason: "unusable" };
        const body: unknown = JSON.parse(text);
        const etag = res.headers.get("etag") ?? undefined;
        return { status: "loaded", body, ...(etag ? { etag } : {}) };
      },
    );
  } catch {
    return { status: "none", reason: "unusable" };
  }
}

/** PUT the config with the grant. `etag` is the one from the last GET or PUT; without one, no `If-Match` is sent. */
export async function saveConfig(
  url: string,
  grant: string,
  body: unknown,
  etag: string | undefined,
  opts: ConfigOptions = {},
): Promise<SaveConfigResult> {
  const doFetch = opts.fetch ?? defaultFetch;
  let json: string;
  try {
    json = JSON.stringify(body);
  } catch {
    return { ok: false, reason: "failed", status: 0 };
  }
  if (json === undefined) return { ok: false, reason: "failed", status: 0 };
  if (
    opts.maxBytes !== undefined &&
    new TextEncoder().encode(json).length > opts.maxBytes
  ) {
    return { ok: false, reason: "too-large", status: 0 };
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${grant}`,
    "Content-Type": "application/json",
  };
  if (etag) headers["If-Match"] = etag;
  try {
    return await withTimeout<SaveConfigResult>(
      opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      async (signal) => {
        const res = await doFetch(url, {
          method: "PUT",
          credentials: "omit",
          cache: "no-store",
          headers,
          body: json,
          signal,
        });
        await res.body?.cancel().catch(() => undefined);
        if (res.status === 200) {
          const newEtag = res.headers.get("etag") ?? undefined;
          return { ok: true, ...(newEtag ? { etag: newEtag } : {}) };
        }
        if (res.status === 401)
          return { ok: false, reason: "unauthorized", status: 401 };
        if (res.status === 403)
          return { ok: false, reason: "forbidden", status: 403 };
        if (res.status === 412)
          return { ok: false, reason: "conflict", status: 412 };
        if (res.status === 413)
          return { ok: false, reason: "too-large", status: 413 };
        return { ok: false, reason: "failed", status: res.status };
      },
    );
  } catch {
    return { ok: false, reason: "failed", status: 0 };
  }
}
