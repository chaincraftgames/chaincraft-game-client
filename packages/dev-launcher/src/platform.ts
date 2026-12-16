// The local platform: serves the playtest shell and an event stream, serves and accepts the client config,
// records the return hit, and checks every request for a leaked token or grant. Binds to loopback only.

import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { formatEvent } from "#lib/report";
import { renderShell, shellCsp, type ShellInfo } from "#lib/shell";

export type PlatformEvent =
  | { type: "config-fetched"; status: 200 | 204 }
  | { type: "save-accepted"; etag: string }
  | { type: "save-rejected"; reason: "unauthorized" | "conflict" | "too-large" | "invalid-json"; status: 400 | 401 | 412 | 413 }
  | { type: "return-hit" }
  /** `secret` is a label, never the value. */
  | { type: "leak"; secret: string; where: "url" | "referer"; method: string };

export interface Secret {
  label: string;
  value: string;
}

export interface FakePlatformOptions {
  /** 0 picks a free port. */
  port: number;
  /** The only grant a save is accepted with. */
  grant: string;
  /** Values that must never appear in a request URL or `Referer`. */
  secrets: Secret[];
  /** Raw JSON served as the config; without it GET answers 204. */
  config?: string;
  /** Largest config body accepted. Default 1,000,000. */
  maxBytes?: number;
  onEvent?: (event: PlatformEvent) => void;
}

export interface FakePlatform {
  /** e.g. `http://127.0.0.1:3799`; serves the shell at `/`, `/events`, `/config` and `/return`. */
  origin: string;
  events: readonly PlatformEvent[];
  /** The config as last saved (or as given), if any. */
  config(): string | undefined;
  /** Until this is called, `/` answers 503: the seat URLs need `origin` first. */
  setShell(info: ShellInfo): void;
  close(): Promise<void>;
}

const DEFAULT_MAX_BYTES = 1_000_000;
// Shorter values would match unrelated text.
const MIN_SECRET_LENGTH = 8;

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, PUT, OPTIONS",
  "access-control-allow-headers": "authorization, if-match, content-type, accept",
  "access-control-expose-headers": "etag",
  "access-control-max-age": "600",
};

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Reads the whole body, keeping at most `maxBytes` of it. */
async function readBody(req: IncomingMessage, maxBytes: number): Promise<{ text: string; tooLarge: boolean }> {
  const chunks: Buffer[] = [];
  let total = 0;
  let tooLarge = false;
  for await (const chunk of req) {
    total += (chunk as Buffer).length;
    if (total > maxBytes) {
      tooLarge = true;
      chunks.length = 0;
      continue;
    }
    chunks.push(chunk as Buffer);
  }
  return { text: Buffer.concat(chunks).toString("utf8"), tooLarge };
}

function send(res: ServerResponse, status: number, headers: Record<string, string> = {}, body?: string): void {
  res.writeHead(status, { ...CORS, ...headers });
  res.end(body);
}

/** For the shell routes, which carry seat tokens: no CORS, so other origins can't read them. */
function sendPrivate(res: ServerResponse, status: number, headers: Record<string, string> = {}, body?: string): void {
  res.writeHead(status, { "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers });
  res.end(body);
}

const eventData = (event: PlatformEvent, at: number): string =>
  `data: ${JSON.stringify({ at, text: formatEvent(event), leak: event.type === "leak" })}\n\n`;

export async function startFakePlatform(opts: FakePlatformOptions): Promise<FakePlatform> {
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  const secrets = opts.secrets.filter((s) => s.value.length >= MIN_SECRET_LENGTH);
  const events: PlatformEvent[] = [];
  const times: number[] = [];
  const listeners = new Set<ServerResponse>();
  let shell: ShellInfo | undefined;
  let config = opts.config;
  let version = 1;
  let etag = config === undefined ? undefined : `"v${version}"`;

  const emit = (event: PlatformEvent): void => {
    const at = Date.now();
    events.push(event);
    times.push(at);
    for (const listener of listeners) listener.write(eventData(event, at));
    opts.onEvent?.(event);
  };

  const checkLeaks = (method: string, url: string, referer: string | undefined): void => {
    const places: ["url" | "referer", string | undefined][] = [["url", url], ["referer", referer]];
    for (const [where, text] of places) {
      if (!text) continue;
      const haystacks = [text, safeDecode(text)];
      for (const secret of secrets) {
        const needles = [secret.value, encodeURIComponent(secret.value)];
        if (needles.some((n) => haystacks.some((h) => h.includes(n)))) emit({ type: "leak", secret: secret.label, where, method });
      }
    }
  };

  const handleGet = (res: ServerResponse): void => {
    if (config === undefined || etag === undefined) {
      emit({ type: "config-fetched", status: 204 });
      send(res, 204);
      return;
    }
    emit({ type: "config-fetched", status: 200 });
    send(res, 200, { "content-type": "application/json", etag }, config);
  };

  const handlePut = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const { text, tooLarge } = await readBody(req, maxBytes);
    const reject = (reason: "unauthorized" | "conflict" | "too-large" | "invalid-json", status: 400 | 401 | 412 | 413): void => {
      emit({ type: "save-rejected", reason, status });
      send(res, status);
    };

    const authorization = req.headers.authorization;
    if (!authorization || !sameSecret(authorization, `Bearer ${opts.grant}`)) return reject("unauthorized", 401);
    if (tooLarge) return reject("too-large", 413);

    const ifMatch = req.headers["if-match"];
    const matches = etag === undefined ? ifMatch === undefined || ifMatch === "*" : ifMatch === etag || ifMatch === "*";
    if (!matches) return reject("conflict", 412);

    try {
      JSON.parse(text);
    } catch {
      return reject("invalid-json", 400);
    }

    config = text;
    version += 1;
    etag = `"v${version}"`;
    emit({ type: "save-accepted", etag });
    send(res, 200, { etag });
  };

  let port = 0;
  // A page on another origin, including one that rebinds DNS to 127.0.0.1, sends some other Host.
  const ownHost = (req: IncomingMessage): boolean => req.headers.host === `127.0.0.1:${port}` || req.headers.host === `localhost:${port}`;

  const handleShell = (req: IncomingMessage, res: ServerResponse): void => {
    if (!ownHost(req)) return sendPrivate(res, 403);
    if (!shell) return sendPrivate(res, 503, { "content-type": "text/plain; charset=utf-8", "retry-after": "1" }, "Starting.\n");
    const nonce = randomBytes(16).toString("base64");
    sendPrivate(
      res,
      200,
      { "content-type": "text/html; charset=utf-8", "content-security-policy": shellCsp(shell, nonce), "referrer-policy": "no-referrer", "x-frame-options": "DENY" },
      renderShell(shell, nonce),
    );
  };

  const handleEvents = (req: IncomingMessage, res: ServerResponse): void => {
    if (!ownHost(req)) return sendPrivate(res, 403);
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
    // A comment line, so the headers go out before the first event.
    res.write(": connected\n\n");
    events.forEach((event, i) => res.write(eventData(event, times[i]!)));
    listeners.add(res);
    req.on("close", () => listeners.delete(res));
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = req.url ?? "/";
    const path = url.split("?")[0];
    const method = req.method ?? "GET";
    checkLeaks(method, url, req.headers.referer);

    if (method === "GET" && path === "/") return handleShell(req, res);
    if (method === "GET" && path === "/events") return handleEvents(req, res);
    if (method === "OPTIONS") return send(res, 204);
    if (path === "/config") {
      if (method === "GET") return handleGet(res);
      if (method === "PUT") return handlePut(req, res);
      return send(res, 405);
    }
    if (path === "/return" && method === "GET") {
      emit({ type: "return-hit" });
      return send(res, 200, { "content-type": "text/plain; charset=utf-8" }, "The client sent the player back (chaincraft-dev-launcher).\n");
    }
    send(res, 404);
  };

  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (res.headersSent) res.end();
      else send(res, 500);
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });

  port = (server.address() as AddressInfo).port;
  return {
    origin: `http://127.0.0.1:${port}`,
    events,
    config: () => config,
    setShell: (info) => {
      shell = info;
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const listener of listeners) listener.end();
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
