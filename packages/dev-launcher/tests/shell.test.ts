import { afterEach, describe, expect, test } from "bun:test";
import { request } from "node:http";

import { startFakePlatform, type FakePlatform } from "#lib/platform";
import { renderShell, type ShellInfo } from "#lib/shell";

const TOKEN = "tok-secret-1234567";
const GRANT = "grant-secret-7654321";

const info: ShellInfo = {
  title: "go-fish",
  mode: "playtest",
  clientOrigin: "http://localhost:5173",
  seats: [
    { label: "Seat p1", url: `http://localhost:5173/play?player=p1#token=${TOKEN}` },
    { label: "Seat p2", url: "http://localhost:5173/play?player=p2#token=tok-other-7654321" },
  ],
};

let running: FakePlatform | undefined;
afterEach(async () => {
  await running?.close();
  running = undefined;
});

async function start(withShell = true): Promise<FakePlatform> {
  running = await startFakePlatform({ port: 0, grant: GRANT, secrets: [{ label: "token of seat p1", value: TOKEN }] });
  if (withShell) running.setShell(info);
  return running;
}

/** A GET with a chosen Host header, which fetch does not allow. */
function getWithHost(origin: string, path: string, host: string): Promise<number> {
  const { port } = new URL(origin);
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, headers: { host } }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("error", reject);
    req.end();
  });
}

describe("GET /", () => {
  test("serves the shell with a seat frame source per seat, without CORS", async () => {
    const p = await start();
    const res = await fetch(`${p.origin}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    const html = await res.text();
    expect(html).toContain("Seat p1");
    expect(html).toContain(`#token=${TOKEN}`);
  });

  test("locks the page down: CSP with a nonce, frames only from the client, never framed itself, no referrer", async () => {
    const p = await start();
    const res = await fetch(`${p.origin}/`);
    const csp = res.headers.get("content-security-policy") ?? "";
    const nonce = /script-src 'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce).toBeTruthy();
    expect(csp).toContain("frame-src http://localhost:5173");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("default-src 'none'");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).toContain(`<script nonce="${nonce}">`);
  });

  test("a new nonce per load", async () => {
    const p = await start();
    const a = (await fetch(`${p.origin}/`)).headers.get("content-security-policy");
    const b = (await fetch(`${p.origin}/`)).headers.get("content-security-policy");
    expect(a).not.toBe(b);
  });

  test("503 until the seats are set", async () => {
    const p = await start(false);
    expect((await fetch(`${p.origin}/`)).status).toBe(503);
  });

  test("a foreign Host header is refused, so a DNS-rebinding page cannot read the seat tokens", async () => {
    const p = await start();
    const { port } = new URL(p.origin);
    expect(await getWithHost(p.origin, "/", "evil.example")).toBe(403);
    expect(await getWithHost(p.origin, "/", `evil.example:${port}`)).toBe(403);
    expect(await getWithHost(p.origin, "/events", "evil.example")).toBe(403);
    expect(await getWithHost(p.origin, "/", `localhost:${port}`)).toBe(200);
  });

  test("loading the shell is not a leak, though the page holds the tokens", async () => {
    const p = await start();
    await fetch(`${p.origin}/`);
    expect(p.events).toEqual([]);
  });
});

describe("GET /events", () => {
  test("replays past events, then streams new ones, without the secret values", async () => {
    const p = await start();
    await fetch(`${p.origin}/config`);
    const controller = new AbortController();
    const res = await fetch(`${p.origin}/events`, { signal: controller.signal });
    expect(res.headers.get("content-type")).toBe("text/event-stream");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    const until = async (done: () => boolean) => {
      while (!done()) text += decoder.decode((await reader.read()).value);
    };
    const count = (needle: string) => text.split(needle).length - 1;
    await until(() => count("config fetched") === 1);
    await fetch(`${p.origin}/config?token=${TOKEN}`);
    await until(() => count("config fetched") === 2);
    controller.abort();

    const messages = text.split("\n\n").filter((m) => m.startsWith("data: ")).map((m) => JSON.parse(m.slice(6)));
    expect(messages.map((m) => m.text)).toEqual([
      "config fetched (204, no config served)",
      "CONTRACT VIOLATION: the token of seat p1 appeared in the URL of a GET request",
      "config fetched (204, no config served)",
    ]);
    expect(messages.map((m) => m.leak)).toEqual([false, true, false]);
    expect(typeof messages[0].at).toBe("number");
    expect(text).not.toContain(TOKEN);
  });

  test("close() ends open event streams", async () => {
    const p = await start();
    const res = await fetch(`${p.origin}/events`);
    const reader = res.body!.getReader();
    await p.close();
    running = undefined;
    let done = false;
    while (!done) done = (await reader.read().catch(() => ({ done: true }))).done;
    expect(done).toBe(true);
  });
});

describe("renderShell", () => {
  test("escapes the title and keeps the seat data from closing its script", () => {
    const html = renderShell({ ...info, title: "<b>x</b>", seats: [{ label: "</script><script>alert(1)</script>", url: "http://localhost:5173/" }] }, "n0nce");
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).not.toContain("<b>x</b>");
    expect(html.match(/<\/script>/g)).toHaveLength(2);
    expect(html).toContain("\\u003c/script>");
  });

  test("the seat data round-trips", () => {
    const html = renderShell(info, "n0nce");
    const json = /<script id="data" type="application\/json">([^<]*)<\/script>/.exec(html)![1]!;
    expect(JSON.parse(json)).toEqual({ mode: "playtest", seats: info.seats });
  });
});
