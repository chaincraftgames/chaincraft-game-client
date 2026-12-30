// Readable lines and the Copy JSON for the play log.
//
// A line is built only from its entry's own data and this seat's piece
// context: the names and owners this seat's own seat views showed it
// (src/lib/play/log.ts learnPieces). A field the frame does not carry reads
// "unknown <field>" or "not sent"; nothing is guessed.
// Every line is redacted again before it is returned.

import { REDACTED_PIECE_ID } from "@chaincraftgames/protocol";
import type { LogEntry, LogKind, MatchLog, PieceContext } from "@/lib/play/log";
import { numberRange, planPrompt, promptLabel } from "@/lib/play/prompt";
import { redactString, redactValue, stripUrl } from "@/lib/play/redact";
import type { IssuedPrompt } from "@chaincraftgames/protocol";

/** The pieceId the server sends for a piece this seat may not see (runtime state/projection.ts:552, 600). */

/** Shown with Details off; Details shows every kind. */
export const DEFAULT_KINDS: ReadonlySet<LogKind> = new Set<LogKind>(["lifecycle", "game", "error", "client"]);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

export function formatValue(v: unknown): string {
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean" || v === null) return String(v);
  if (v === undefined) return "not sent";
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/** An InventoryRef: "<ownerId> <inventoryId>", or the id alone when no owner is given (game-scoped). */
export function inventoryName(ref: unknown): string {
  const id = isObj(ref) ? str(ref.inventoryId) : undefined;
  if (!id) return "unknown zone";
  const owner = str((ref as Obj).ownerId);
  return owner ? `${owner} ${id}` : id;
}

/** One side of a move ({ inventory, position? }). */
export function zoneName(side: unknown): string {
  return inventoryName(isObj(side) ? side.inventory : undefined);
}

/** "<owner> <name>" from this seat's context; a piece it may not see is "a hidden piece". */
export function pieceName(id: unknown, pieces: PieceContext): string {
  if (id === REDACTED_PIECE_ID) return "a hidden piece";
  const pid = str(id);
  if (!pid) return "unknown piece";
  const known = pieces[pid];
  return `${known?.ownerId ?? "unknown owner"} ${known?.name ?? `unknown name (${pid})`}`;
}

function propertyLine(target: string, e: Obj): string {
  const property = str(e.property) ?? "unknown property";
  const to = "newValue" in e ? formatValue(e.newValue) : "new value not sent";
  return "oldValue" in e
    ? `${target} ${property} ${formatValue(e.oldValue)} to ${to}`
    : `${target} ${property} to ${to} (old value not sent)`;
}

/** Consecutive identical lines become one, with "×N". */
function collapse(lines: string[]): string[] {
  const out: { text: string; count: number }[] = [];
  for (const text of lines) {
    const last = out[out.length - 1];
    if (last && last.text === text) last.count++;
    else out.push({ text, count: 1 });
  }
  return out.map(({ text, count }) => (count > 1 ? `${text} ×${count}` : text));
}

/** One readable line for one state-change event (game-server api-types.ts:23-122). */
export function eventLine(event: unknown, pieces: PieceContext): string {
  if (!isObj(event)) return `unreadable event: ${formatValue(event)}`;
  const kind = str(event.kind);
  switch (kind) {
    case "piece:moved":
      return `${pieceName(event.pieceId, pieces)}: ${zoneName(event.from)} to ${zoneName(event.to)}`;
    case "piece:property-changed":
      return propertyLine(pieceName(event.pieceId, pieces), event);
    case "state:property-changed": {
      const target =
        event.scope === "game"
          ? "game"
          : event.scope === "player"
            ? (str(event.playerId) ?? "unknown player")
            : "unknown target";
      return propertyLine(target, event);
    }
    case "pieces:distributed": {
      const from = zoneName(event.from);
      if (!Array.isArray(event.deals)) return `pieces:distributed from ${from}: deals not sent`;
      const deals = event.deals.map((d) =>
        isObj(d) ? `${pieceName(d.pieceId, pieces)} to ${zoneName(d.to)}` : "unreadable deal"
      );
      return `pieces:distributed from ${from}: ${deals.length ? collapse(deals).join(", ") : "no deals"}`;
    }
    default: {
      // Any other kind, known or not: the kind and every field it carries.
      const fields = Object.entries(event)
        .filter(([key]) => key !== "kind")
        .map(([key, v]) => {
          if (key === "pieceId") return `piece ${pieceName(v, pieces)}`;
          if (key === "inventory") return `inventory ${inventoryName(v)}`;
          if (key === "from" || key === "to") return `${key} ${zoneName(v)}`;
          return `${key} ${formatValue(v)}`;
        });
      return `${kind ?? "unknown kind"}${fields.length ? `: ${fields.join(", ")}` : ""}`;
    }
  }
}

function optionName(option: unknown, pieces: PieceContext): string {
  const id = str(option);
  return id && pieces[id] ? `${pieceName(id, pieces)} (${id})` : formatValue(option);
}

/** The prompt as this seat received it. */
export function promptLine(prompt: unknown, pieces: PieceContext): string {
  if (!isObj(prompt) || !isObj(prompt.input) || !isObj(prompt.input.type)) return `Prompt: ${formatValue(prompt)}`;
  const p = prompt as unknown as IssuedPrompt;
  const kind = str(p.input.type.kind) ?? "unknown kind";
  const head = `Prompt: ${promptLabel(p)} (${kind})`;
  const plan = planPrompt(p);
  switch (plan.kind) {
    case "actions":
      return `${head}: ${[...plan.actions, ...(plan.canPass ? ["pass"] : [])].join(", ")}`;
    case "options":
      return `${head}: ${plan.options.map((o) => optionName(o, pieces)).join(", ")}`;
    case "number": {
      const range = numberRange(plan);
      return `${head}: ${plan.integer ? "a whole number" : "a number"}${range ? ` (${range})` : ""}`;
    }
    case "no-choices": {
      const what = kind === "action-select" ? "no actions and no pass offered" : "options" in p ? "options: [] (none offered)" : "options not sent";
      return `${head}: ${what}; nothing can be sent${plan.issue14 ? "; matches game-server issue #14" : ""}`;
    }
    default:
      return `${head}: unsupported prompt`;
  }
}

function answerValue(value: unknown, pieces: PieceContext): string {
  if (isObj(value) && value.kind === "act") return str(value.actionId) ?? formatValue(value);
  if (isObj(value) && value.kind === "pass") return "pass";
  return optionName(value, pieces);
}

const promptSuffix = (prompt: unknown) =>
  isObj(prompt) ? `prompt: ${formatValue(prompt.label)}, ${formatValue(prompt.kind)}` : "no prompt";

/** "<label> (<kind>, <n> options | options absent | <n> actions [and pass])". */
function promptResult(d: Obj): string {
  const p = isObj(d.prompt) ? d.prompt : {};
  const c = isObj(d.choices) ? d.choices : {};
  const count =
    "actions" in c
      ? `${formatValue(c.actions)} actions${c.canPass ? " and pass" : ""}`
      : c.options === "absent"
        ? "options absent"
        : `${formatValue(c.options)} options`;
  return `${formatValue(p.label)} (${formatValue(p.kind)}, ${count})`;
}

/**
 * What followed each answer: rejected, else an update, else a
 * follow-up prompt, else nothing yet. An update beats a prompt because the
 * runtime sends a step's prompts before its state-change.
 */
export function answerResults(entries: LogEntry[]): Record<number, string> {
  const update: Record<number, string> = {};
  const rejected: Record<number, string> = {};
  const prompt: Record<number, string> = {};
  for (const e of entries) {
    const answers = Array.isArray(e.data.answers) ? e.data.answers.filter((a): a is number => typeof a === "number") : [];
    if (e.kind === "received" && e.data.result === "update") {
      for (const a of answers) update[a] = `followed by update ${formatValue(e.data.seq)}`;
    }
    if (e.kind === "received" && e.data.result === "prompt") {
      for (const a of answers) prompt[a] ??= `followed by prompt ${promptResult(e.data)}`;
    }
    if (e.kind === "error" && e.data.result === "rejected" && typeof e.data.answer === "number") {
      rejected[e.data.answer] = `rejected: ${formatValue(e.data.code)}`;
    }
  }
  return { ...prompt, ...update, ...rejected };
}

function lifecycleLine(d: Obj): string {
  switch (d.event) {
    case "create-attempt":
      return `Creating a match for ${formatValue(d.gameId)}`;
    case "create-result":
      return d.ok ? `Match created: ${formatValue(d.matchId)}` : `Create match failed: ${failure(d)}`;
    case "join-attempt":
      return `Joining match ${formatValue(d.matchId)} as ${formatValue(d.playerId)}`;
    case "join-result":
      return d.ok
        ? `Joined match ${formatValue(d.matchId)} as ${formatValue(d.playerId)}`
        : `Join failed: ${failure(d)}`;
    case "status": {
      const who = formatValue(d.playerId);
      if (d.status === "joined") return `${who} joined`;
      if (d.status === "ready") return `${who} is ready`;
      return `${who} status: ${formatValue(d.status)}`;
    }
    case "initial-state":
      return "Initial match state received";
    case "restart": {
      const closed = Array.isArray(d.closed) ? d.closed.filter(isObj) : [];
      const how = closed.map((c) =>
        c.noSocket
          ? `${formatValue(c.seat)} had no open socket`
          : `${formatValue(c.seat)} closed (code ${formatValue(c.code)}, ${c.wasClean ? "clean" : "not clean"})`
      );
      return (
        `Restarted from match ${formatValue(d.previousMatch)}${how.length ? `; its sockets were closed first: ${how.join("; ")}` : ""}` +
        (d.partnerMustRejoin === true ? "; the other player must rejoin with the new share link" : "")
      );
    }
    case "connection-lost":
      return (
        `Connection lost (socket ${formatValue(d.attempt)}: code ${formatValue(d.code)}, ` +
        `${d.wasClean ? "clean" : "not clean"}, reason ${str(d.reason) ?? "none given"}); moves are off until this tab reconnects`
      );
    case "reconnect":
      return `Reconnecting once (${formatValue(d.trigger)}) as socket ${formatValue(d.attempt)}, same match and seat`;
    case "resumed":
      return `Reconnected on socket ${formatValue(d.attempt)}: fresh state received; moves enabled`;
    case "complete": {
      const o = isObj(d.outcome) ? d.outcome : {};
      const parts = ["Match complete"];
      if ("reason" in o) parts.push(`reason: ${formatValue(o.reason)}`);
      if (Array.isArray(o.winnerIds)) {
        parts.push(o.winnerIds.length ? `winner: ${o.winnerIds.map(formatValue).join(", ")}` : "winnerIds: [] (no winner named)");
      }
      return parts.join(" · ");
    }
    case "aborted":
      return `Match stopped by the server · reason: ${formatValue(d.reason)} · no result`;
    default:
      return `lifecycle: ${formatValue(d)}`;
  }
}

const failure = (d: Obj) => `${formatValue(d.error)}${typeof d.status === "number" && d.status ? ` (HTTP ${d.status})` : ""}`;

function receivedLine(d: Obj): string {
  if (d.result === "update" || d.result === "prompt") {
    const answers = Array.isArray(d.answers) ? d.answers.map(formatValue) : [];
    const what = d.result === "update" ? `update ${formatValue(d.seq)}` : `prompt ${promptResult(d)}`;
    return `Answer${answers.length > 1 ? "s" : ""} ${answers.join(", ")} followed by ${what}`;
  }
  if (d.malformed === true) return `Received ${formatValue(d.frame)}: not shaped as the protocol says, not used`;
  if (d.ignored === true) return `Received ${formatValue(d.frame)}: a frame type this client does not know, ignored`;
  switch (d.frame) {
    case "sync": {
      const seqs = `update seq ${formatValue(d.stateChangeSeq)}, message seq ${formatValue(d.messageSeq)}`;
      const prompt = isObj(d.prompt) ? `, prompt: ${formatValue(d.prompt.label)}` : ", no prompt";
      const queued = typeof d.messages === "number" && d.messages > 0 ? `, ${d.messages} queued messages` : "";
      if (d.state === "fresh") return `Fresh state received (sync: ${seqs}${prompt}${queued})`;
      if (d.state === "initial") return `Received sync with game state (${seqs}${prompt}${queued})`;
      return `Received sync, no game state yet (${seqs}${queued})`;
    }
    case "prompt": {
      const p = isObj(d.prompt) ? d.prompt : {};
      return `Received prompt for ${formatValue(d.awaiting)}: ${formatValue(p.label)} (${formatValue(p.kind)}), options ${formatValue(d.options)}`;
    }
    case "state-change":
      return `Received state-change seq ${formatValue(d.seq)} (${formatValue(d.events)} events)${d.repeat === true ? ", already received; not shown again" : ""}`;
    case "message":
      return `Received message seq ${formatValue(d.seq)}`;
    case "complete":
      return "Received complete";
    case "aborted":
      return "Received aborted";
    case "player-status-update":
      return `Received player-status-update: ${formatValue(d.id)} ${formatValue(d.status)}`;
    case "error":
      return `Received error: ${formatValue(d.code)}: ${formatValue(d.message)}`;
    case "action-forfeited":
      return `Received action-forfeited: ${formatValue(d.actionId)} (input ${formatValue(d.inputId)})`;
    case "turn-start":
    case "turn-end": {
      const actors = Array.isArray(d.actors)
        ? d.actors.length
          ? d.actors.map(formatValue).join(", ")
          : "none"
        : "not sent";
      return `Received ${d.frame}: ${formatValue(d.label)} (node ${formatValue(d.nodeId)}), seats: ${actors}`;
    }
    default:
      return `Received unsupported frame: ${formatValue(d.frame)}`;
  }
}

function socketLine(d: Obj): string {
  switch (d.event) {
    case "connecting":
      return `Socket ${formatValue(d.attempt)} connecting`;
    case "open":
      return `Socket ${formatValue(d.attempt)} open`;
    case "closed":
      return (
        `Socket ${formatValue(d.attempt)} closed: code ${formatValue(d.code)}, ` +
        `reason ${str(d.reason) ?? "none given"}, ${d.wasClean ? "clean" : "not clean"}` +
        (d.resync ? ", closed to re-sync" : "")
      );
    case "resync-close":
      return `Quiet for ${formatValue(d.quietMs)} ms after ${formatValue(d.after)}; closing the socket to re-sync`;
    case "reconnect-wait":
      return `Reconnecting in ${formatValue(d.settleMs)} ms as socket ${formatValue(d.attempt)}`;
    case "closed-by-page":
      return "Socket closed by the page (table left)";
    default:
      return `socket: ${formatValue(d)}`;
  }
}

function pageLine(d: Obj): string {
  switch (d.event) {
    case "hidden":
      return "Page hidden";
    case "visible":
      return "Page visible";
    case "online":
      return "Browser online";
    case "offline":
      return "Browser offline";
    case "table-opened":
      return `Table opened (page ${formatValue(d.visibility)}, browser ${d.online ? "online" : "offline"})`;
    case "table-left":
      return "Table left";
    default:
      return `page: ${formatValue(d)}`;
  }
}

function errorLine(d: Obj): string {
  const what = `${formatValue(d.code)}: ${formatValue(d.message)}`;
  if (d.result === "rejected") return `Answer ${formatValue(d.answer)} rejected: ${what} (${promptSuffix(d.prompt)})`;
  return `Error during ${formatValue(d.operation)}: ${what} (${promptSuffix(d.prompt)})`;
}

/** A client-recorded event. Says plainly that the server did not send it. */
function clientLine(entry: LogEntry): string {
  const d = entry.data;
  if (d.event === "protocol-version") {
    return `Protocol version: server ${formatValue(d.server)}, this client ${formatValue(d.client)}${d.matches ? "" : " (different)"}`;
  }
  if (d.event !== "state-saved") return `Client-recorded (not a server event): ${formatValue(d.event)}`;
  const time = entry.at.slice(11, 19);
  const note = typeof d.note === "string" && d.note ? ` · note: ${d.note}` : "";
  return `Client-recorded (not a server event): the player saved a state at ${time} UTC, step ${formatValue(d.step)} · link: ${formatValue(d.link)}${note}`;
}

/** The readable lines for one entry (a state-change gives one line per event). */
export function entryLines(entry: LogEntry, pieces: PieceContext, results: Record<number, string> = {}): string[] {
  const d = entry.data;
  let lines: string[];
  switch (entry.kind) {
    case "lifecycle":
      lines = [lifecycleLine(d)];
      break;
    case "game":
      if ("events" in d) {
        lines = Array.isArray(d.events)
          ? collapse(d.events.map((e) => eventLine(e, pieces)))
          : [`update ${formatValue(d.seq)}: events not sent as a list`];
        if (lines.length === 0) lines = [`update ${formatValue(d.seq)}: no events`];
      } else if ("prompt" in d) {
        lines = [promptLine(d.prompt, pieces)];
      } else {
        lines = [`Message: ${formatValue(d.message)}${d.via === "sync" ? " (delivered with a re-sync)" : ""}`];
      }
      break;
    case "sent":
      if (d.message === "prompt-response") {
        const n = typeof d.answer === "number" ? d.answer : 0;
        const p = isObj(d.prompt) ? `${formatValue(d.prompt.label)} (${formatValue(d.prompt.kind)})` : "no prompt";
        lines = [`Sent answer ${n} to ${p}: ${answerValue(d.value, pieces)} · result: ${results[n] ?? "nothing yet"}`];
      } else {
        lines = [
          d.message === "undo"
            ? `Sent undo for prompt ${formatValue(d.promptId)}`
            : `Sent ${formatValue(d.message)}${d.status ? ` ${formatValue(d.status)}` : ""}`,
        ];
      }
      break;
    case "received":
      lines = [receivedLine(d)];
      break;
    case "socket":
      lines = [socketLine(d)];
      break;
    case "page":
      lines = [pageLine(d)];
      break;
    case "error":
      lines = [errorLine(d)];
      break;
    case "client":
      lines = [clientLine(entry)];
      break;
    default:
      lines = [`${formatValue(entry.kind)}: ${formatValue(d)}`];
  }
  return lines.map(redactString);
}

export interface LogLine {
  key: string;
  kind: LogKind;
  elapsed: string;
  text: string;
}

export const formatElapsed = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/** The lines to show: lifecycle, game and error lines, or every entry with Details on. */
export function logLines(log: MatchLog, details: boolean): LogLine[] {
  const results = answerResults(log.entries);
  const out: LogLine[] = [];
  for (const entry of log.entries) {
    if (!details && !DEFAULT_KINDS.has(entry.kind)) continue;
    entryLines(entry, log.pieces, results).forEach((text, i) =>
      out.push({ key: `${entry.n}.${i}`, kind: entry.kind, elapsed: formatElapsed(entry.elapsedMs), text })
    );
  }
  return out;
}

/** What the page knows for the Copy header. */
export interface CopyContext {
  revisionId?: string | null;
  layout?: { id: string | null; inherited?: boolean; reason?: string } | null;
  userAgent?: string;
  pageUrl?: string;
  serverUrl?: string;
  /** client, engine and served revision (src/lib/play/build-info.ts); "unknown" until read. */
  build?: unknown;
  /** the reporter's own words ("I expected X, but saw Y"). */
  note?: string;
}

/** Copy all: the whole log as JSON, every kind whatever the Details switch says. */
export function copyLog(log: MatchLog, ctx: CopyContext): string {
  const results = answerResults(log.entries);
  const header = redactValue({
    matchId: log.matchId ?? null,
    seat: log.seat ?? null,
    revisionId: ctx.revisionId ?? log.gameId ?? null,
    layout: ctx.layout ?? null,
    userAgent: ctx.userAgent ?? null,
    pageUrl: stripUrl(ctx.pageUrl),
    serverUrl: stripUrl(ctx.serverUrl),
    logStartedAt: log.startedAt,
    build: ctx.build ?? "unknown",
    note: ctx.note ?? "",
    entryCount: log.entries.length,
    droppedEntries: log.dropped,
  });
  const entries = log.entries.map((e) => ({ ...e, lines: entryLines(e, log.pieces, results) }));
  return JSON.stringify({ format: "chaincraft-play-log/1", header, entries }, null, 2);
}
