// The read-only query client for card-first play: POST
// /sessions/:id/query (the protocol's QueryRequest and QueryResponse). It asks what each response sequence would lead to
// for this seat's own pending prompt, without applying anything.
//
// The seat token is a bearer credential: it goes only in the Authorization
// header, never in a URL, a log line, an error text or storage. Nothing here
// retries; a failed or refused query only means the table offers no targets
// for that view and Moves remains.

import { MAX_PROMPT_RESPONSES, MAX_QUERIES } from "@chaincraftgames/protocol";
import type { QueryRequest, QueryResponse, QueryResult } from "@chaincraftgames/protocol";
import { type PromptAnswer } from "@/lib/play/transport";

export type QueryOutcome =
  | { ok: true; results: QueryResult[] }
  /** code: the server's error code ("stale-prompt", "unauthorized", ...), or "unreachable" / "bad-response". */
  | { ok: false; code: string };

const isResult = (r: unknown): r is QueryResult => {
  if (!r || typeof r !== "object") return false;
  const kind = (r as { kind?: unknown }).kind;
  if (kind === "complete" || kind === "boundary") return true;
  if (kind === "illegal") return typeof (r as { index?: unknown }).index === "number";
  if (kind !== "next") return false;
  const input = (r as { input?: unknown }).input;
  return !!input && typeof input === "object" && typeof (input as { id?: unknown }).id === "string" && typeof (input as { type?: unknown }).type === "object";
};

/**
 * One query request. `sequences` must each be 1 to MAX_PROMPT_RESPONSES long
 * and at most MAX_QUERIES in number; anything else is refused here, unsent.
 */
export async function queryResponses(opts: {
  sessionId: string;
  token: string;
  promptId: number;
  sequences: PromptAnswer[][];
  /** The game server's base URL: the launch URL's `server`. */
  base: string;
  fetchImpl?: typeof fetch;
}): Promise<QueryOutcome> {
  const { sequences } = opts;
  if (sequences.length < 1 || sequences.length > MAX_QUERIES) return { ok: false, code: "invalid-request" };
  if (sequences.some((s) => s.length < 1 || s.length > MAX_PROMPT_RESPONSES)) return { ok: false, code: "invalid-request" };
  const doFetch = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${opts.base}/sessions/${encodeURIComponent(opts.sessionId)}/query`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${opts.token}` },
      body: JSON.stringify({ promptId: opts.promptId, queries: sequences.map((responses) => ({ responses })) } satisfies QueryRequest),
    });
  } catch {
    return { ok: false, code: "unreachable" };
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { ok: false, code: "bad-response" };
  }
  if (!res.ok) {
    const error = body && typeof body === "object" ? (body as { error?: unknown }).error : undefined;
    const code = error && typeof error === "object" ? (error as { code?: unknown }).code : undefined;
    return { ok: false, code: typeof code === "string" && code ? code : `http-${res.status}` };
  }
  const results = body && typeof body === "object" ? (body as Partial<QueryResponse>).results : undefined;
  if (!Array.isArray(results) || results.length !== sequences.length || !results.every(isResult)) return { ok: false, code: "bad-response" };
  return { ok: true, results };
}
