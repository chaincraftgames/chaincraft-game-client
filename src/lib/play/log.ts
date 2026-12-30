// The play log: what this tab saw and did in one match, as one seat.
//
// Memory only. Nothing is persisted: a reload or a closed tab loses it. One log
// per match and seat; another match (or another seat) starts another log, and
// entries never move between logs. Each log keeps at most LOG_CAP entries,
// dropping the oldest and counting them.
//
// Every entry is redacted before it is stored (src/lib/play/redact.ts).
// Readable lines are built from entries by src/lib/play/log-lines.ts.
// Every fact comes from a frame this seat received, a message it sent, or the
// browser; nothing is inferred. Capture always happens;
// the Details switch only changes what is shown.

import { promptLabel } from "@/lib/play/prompt";
import { redactValue } from "@/lib/play/redact";
import type { IssuedPrompt, ProjectedState, ServerMessage } from "@chaincraftgames/protocol";
import type { TransportEvent } from "@/lib/play/transport";
import { nameOf, type NameSource } from "@/lib/play/piece-name";
import { isConcealed } from "@/lib/play/place";

export const LOG_CAP = 2000;

/**
 * lifecycle: match and seat events (create, join, statuses, initial state, completion).
 * game: readable game lines (state-change events, server messages, prompts).
 * sent / received: every message sent and frame received.
 * socket: opens, closes, re-sync waits. page: visibility, online, table opened or left.
 * error: server error frames and client failures, with their context.
 * client: events this page recorded itself (a saved state); never a server event.
 */
export type LogKind = "lifecycle" | "game" | "sent" | "received" | "socket" | "page" | "error" | "client";

export interface LogEntry {
  /** Position in this log, from 1. Kept when older entries are dropped. */
  n: number;
  /** ISO timestamp. */
  at: string;
  /** Milliseconds since the log started. */
  elapsedMs: number;
  kind: LogKind;
  data: Record<string, unknown>;
  /**
   * set only where the recording code knows one event is seen by
   * more than one seat (`complete:<matchId>`, `state-saved:<file>`). The
   * two-seat combined report merges entries from different seats only on an
   * equal sharedId; nothing else is ever treated as the same event.
   */
  sharedId?: string;
}

export interface PromptRef {
  id?: string;
  kind?: string;
  label: string;
  /** The prompt's promptId, only when its frame carried one. */
  promptId?: number;
}

/** What this seat's own seat views have shown it about each piece. */
export type PieceContext = Record<string, { ownerId?: string; name?: string }>;

export interface MatchLog {
  matchId?: string;
  seat?: string;
  /** The revision id the match was created for, when the page knew it. */
  gameId?: string;
  startedAt: string;
  startMs: number;
  entries: LogEntry[];
  dropped: number;
  /** Bumped on every change, for subscribers. */
  version: number;
  /** Names and owners from this seat's seat views only. */
  pieces: PieceContext;
  // Tracking, from this seat's frames and sends only.
  nextN: number;
  attempt: number;
  started: boolean;
  /** The match's end is in the log. */
  over?: boolean;
  prompt?: PromptRef & { key: string };
  answers: number;
  /** Answers sent with no update or error after them yet. */
  pending: number[];
  /**
   * Pending answers a new prompt has already followed. They stay
   * pending until the next answer is sent: an update in the same step (a draw,
   * then the next turn prompt) is still their result.
   */
  prompted: number[];
  answerPrompts: Record<number, PromptRef | null>;
  /**
   * the highest state-change seq whose events became game lines.
   * The server's seq is per seat and only rises (session-manager.ts
   * pushStateChanges), so a frame at or below it is a repeat: its receipt is
   * logged, its lines are not shown again.
   */
  stateSeq?: number;
  lastSent?: { message: string; answer?: number; attempt: number };
  listeners: Set<() => void>;
  /** where the config names a piece's name property; absent, a piece is known by its id only. */
  naming?: NameSource;
}

export function createLog(init: { matchId?: string; seat?: string; gameId?: string } = {}): MatchLog {
  const now = Date.now();
  return {
    ...init,
    startedAt: new Date(now).toISOString(),
    startMs: now,
    entries: [],
    dropped: 0,
    version: 0,
    pieces: {},
    nextN: 1,
    attempt: 0,
    started: false,
    answers: 0,
    pending: [],
    prompted: [],
    answerPrompts: {},
    listeners: new Set(),
  };
}

export function addEntry(log: MatchLog, kind: LogKind, data: Record<string, unknown>, sharedId?: string): void {
  const now = Date.now();
  log.entries.push({
    n: log.nextN++,
    at: new Date(now).toISOString(),
    elapsedMs: now - log.startMs,
    kind,
    data: redactValue(data) as Record<string, unknown>,
    ...(sharedId ? { sharedId } : {}),
  });
  if (log.entries.length > LOG_CAP) {
    const over = log.entries.length - LOG_CAP;
    log.entries.splice(0, over);
    log.dropped += over;
  }
  log.version++;
  for (const fn of log.listeners) fn();
}

export function subscribeLog(log: MatchLog, fn: () => void): () => void {
  log.listeners.add(fn);
  return () => {
    log.listeners.delete(fn);
  };
}

// ---------------------------------------------------------------------------
// The tab's logs. Memory only; at most MAX_LOGS, oldest forgotten first.
// ---------------------------------------------------------------------------

const MAX_LOGS = 20;
const logs: MatchLog[] = [];

function keep(log: MatchLog): MatchLog {
  logs.push(log);
  if (logs.length > MAX_LOGS) logs.splice(0, logs.length - MAX_LOGS);
  return log;
}

/** A new log for a match not created yet (the create attempt). */
export function startLog(init: { gameId?: string } = {}): MatchLog {
  return keep(createLog(init));
}

/** Ties a create log to the match the server created. */
export function bindMatch(log: MatchLog, matchId: string): void {
  log.matchId = matchId;
}

/** The log for joining a match: the newest one for it with no seat yet, or a new one. */
export function logForMatch(matchId: string, gameId?: string): MatchLog {
  for (let i = logs.length - 1; i >= 0; i--) {
    if (logs[i].matchId === matchId && logs[i].seat === undefined) return logs[i];
  }
  return keep(createLog({ matchId, gameId }));
}

/** Gives a joining log its seat once the server accepted the join. */
export function bindSeat(log: MatchLog, seat: string): void {
  log.seat = seat;
}

/** The log for this match and seat; a new one when this tab has none. */
export function logForSeat(matchId: string, seat: string, gameId?: string): MatchLog {
  for (let i = logs.length - 1; i >= 0; i--) {
    if (logs[i].matchId === matchId && logs[i].seat === seat) return logs[i];
  }
  return keep(createLog({ matchId, seat, gameId }));
}

// ---------------------------------------------------------------------------
// Recording
// ---------------------------------------------------------------------------

export function promptRef(prompt: IssuedPrompt | undefined): PromptRef | null {
  if (!prompt || typeof prompt !== "object") return null;
  const label = prompt.input?.type ? promptLabel(prompt) : (prompt.label ?? "unknown prompt");
  return { id: prompt.input?.id, kind: prompt.input?.type?.kind, label, ...(prompt.promptId !== undefined ? { promptId: prompt.promptId } : {}) };
}

const currentPrompt = (log: MatchLog): PromptRef | null =>
  log.prompt
    ? { id: log.prompt.id, kind: log.prompt.kind, label: log.prompt.label, ...(log.prompt.promptId !== undefined ? { promptId: log.prompt.promptId } : {}) }
    : null;

/**
 * Remembers owners, and names where the config names a property for the piece's type, from this seat's own seat view. A piece the
 * seat cannot read in this view (omitted, or face-down with nothing readable) is forgotten by name: the report never
 * carries a name for a piece the seat is not allowed to read.
 */
function learnPieces(log: MatchLog, view: ProjectedState): void {
  const pieces = view?.gamepieces;
  if (!pieces || typeof pieces !== "object") return;
  for (const id of Object.keys(log.pieces)) if (!pieces[id] || isConcealed(pieces[id])) delete log.pieces[id].name;
  for (const [id, piece] of Object.entries(pieces)) {
    const name = !piece || isConcealed(piece) ? undefined : nameOf(piece, log.naming);
    log.pieces[id] = {
      ownerId: typeof piece?.ownerId === "string" ? piece.ownerId : log.pieces[id]?.ownerId,
      ...(name ? { name } : {}),
    };
  }
}

/** A prompt for this seat becomes a game line, once per prompt shown. */
function showPrompt(log: MatchLog, prompt: IssuedPrompt, via: "prompt" | "sync"): void {
  const key = JSON.stringify({ input: prompt.input, options: prompt.options, label: prompt.label });
  const ref = promptRef(prompt) ?? { label: "unknown prompt" };
  // A re-sync re-sends the prompt already shown; only a different one is new.
  const repeat = via === "sync" && log.prompt?.key === key;
  log.prompt = { ...ref, key };
  if (repeat) return;
  addEntry(log, "game", { prompt });
  // What followed each answer still waiting for one: this prompt.
  const answers = log.pending.filter((a) => !log.prompted.includes(a));
  if (answers.length) {
    log.prompted.push(...answers);
    addEntry(log, "received", { result: "prompt", answers, prompt: ref, choices: promptChoices(prompt) });
  }
}

/** How many choices a prompt carries: actions for action-select, otherwise its options list. */
function promptChoices(prompt: IssuedPrompt): Record<string, unknown> {
  const type = prompt.input?.type;
  if (type?.kind === "action-select") {
    return { actions: Array.isArray(type.actions) ? type.actions.length : "absent", canPass: type.canPass === true };
  }
  return { options: Array.isArray(prompt.options) ? prompt.options.length : "absent" };
}

/** The match's end, once: the complete frame and every later sync carry the same outcome. */
function recordOutcome(log: MatchLog, outcome: unknown): void {
  if (log.over) return;
  log.over = true;
  addEntry(log, "lifecycle", { event: "complete", outcome }, log.matchId ? `complete:${log.matchId}` : undefined);
}

function recordAbort(log: MatchLog, reason: unknown): void {
  if (log.over) return;
  log.over = true;
  addEntry(log, "lifecycle", { event: "aborted", reason }, log.matchId ? `aborted:${log.matchId}` : undefined);
}

export function recordFrame(log: MatchLog, frame: ServerMessage): void {
  const type = (frame as { type?: unknown })?.type;
  switch (frame.type) {
    case "sync": {
      const d = frame.data ?? ({} as Partial<typeof frame.data>);
      const hasState = !!d.gameState;
      const fresh = hasState && log.started;
      const prompt = d.prompt && d.prompt.awaiting === log.seat ? d.prompt : undefined;
      if (d.gameState) learnPieces(log, d.gameState);
      addEntry(log, "received", {
        frame: "sync",
        stateChangeSeq: d.stateChangeSeq,
        messageSeq: d.messageSeq,
        gameState: hasState,
        state: fresh ? "fresh" : hasState ? "initial" : "none yet",
        prompt: promptRef(prompt),
        messages: Array.isArray(d.messages) ? d.messages.length : 0,
      });
      if (hasState && !log.started) {
        log.started = true;
        addEntry(log, "lifecycle", { event: "initial-state" });
      }
      // Messages queued while this seat had no socket (session-manager.ts:172-180).
      if (Array.isArray(d.messages)) {
        for (const m of d.messages) addEntry(log, "game", { message: m?.content, broadcast: m?.broadcast, via: "sync" });
      }
      if (prompt) showPrompt(log, prompt, "sync");
      else log.prompt = undefined;
      if (d.outcome) recordOutcome(log, d.outcome);
      if (d.aborted) recordAbort(log, d.aborted.reason);
      return;
    }
    case "prompt": {
      const p = frame.data;
      addEntry(log, "received", {
        frame: "prompt",
        awaiting: p?.awaiting,
        prompt: promptRef(p),
        options: p && "options" in p ? (Array.isArray(p.options) ? p.options.length : "not a list") : "absent",
      });
      if (p?.awaiting === log.seat) showPrompt(log, p, "prompt");
      return;
    }
    case "state-change": {
      const events = Array.isArray(frame.data) ? frame.data : [];
      const seq = typeof frame.seq === "number" ? frame.seq : undefined;
      const repeat = seq !== undefined && log.stateSeq !== undefined && seq <= log.stateSeq;
      addEntry(log, "received", { frame: "state-change", seq: frame.seq, events: events.length, ...(repeat ? { repeat: true } : {}) });
      if (repeat) return;
      if (seq !== undefined) log.stateSeq = seq;
      addEntry(log, "game", { seq: frame.seq, events: frame.data });
      if (log.pending.length) {
        addEntry(log, "received", { result: "update", answers: [...log.pending], seq: frame.seq });
        log.pending = [];
        log.prompted = [];
      }
      return;
    }
    case "message":
      addEntry(log, "received", { frame: "message", seq: frame.seq });
      addEntry(log, "game", { message: frame.data?.content, broadcast: frame.data?.broadcast, seq: frame.seq });
      return;
    case "complete":
      addEntry(log, "received", { frame: "complete" });
      recordOutcome(log, frame.data);
      log.prompt = undefined;
      return;
    case "aborted":
      addEntry(log, "received", { frame: "aborted" });
      recordAbort(log, frame.data?.reason);
      log.prompt = undefined;
      return;
    case "player-status-update":
      addEntry(log, "received", { frame: "player-status-update", id: frame.data?.id, status: frame.data?.status });
      addEntry(log, "lifecycle", { event: "status", playerId: frame.data?.id, status: frame.data?.status });
      return;
    // game-server 1c864c83 api-types.ts:232-242, data TurnInfo. An
    // ordinary received entry; it changes nothing else in the log.
    case "turn-start":
    case "turn-end": {
      const t = frame.data;
      addEntry(log, "received", {
        frame: frame.type,
        nodeId: t?.nodeId,
        label: t?.label,
        actors: Array.isArray(t?.actors) ? t.actors : undefined,
      });
      return;
    }
    // game-server 3a8e865 ActionForfeitedServerMessage, to the actor only.
    case "action-forfeited":
      addEntry(log, "received", { frame: "action-forfeited", actionId: frame.data?.actionId, inputId: frame.data?.inputId });
      return;
    case "error": {
      const code = frame.data?.code;
      const message = frame.data?.message;
      addEntry(log, "received", { frame: "error", code, message });
      const last = log.lastSent;
      const sameSocket = last !== undefined && last.attempt === log.attempt;
      const answer = sameSocket && last.answer !== undefined && log.pending.includes(last.answer) ? last.answer : undefined;
      if (answer !== undefined) {
        // The error follows this answer on the socket that sent it: it was refused.
        log.pending = log.pending.filter((a) => a !== answer);
        log.prompted = log.prompted.filter((a) => a !== answer);
        addEntry(log, "error", {
          result: "rejected",
          answer,
          operation: `answer ${answer} (prompt-response)`,
          prompt: log.answerPrompts[answer] ?? null,
          code,
          message,
        });
      } else {
        addEntry(log, "error", {
          operation: sameSocket ? last.message : `connect (socket ${log.attempt})`,
          prompt: currentPrompt(log),
          code,
          message,
        });
      }
      return;
    }
    default:
      // a frame type this client does not know is an additive protocol change: noted, ignored, not an error.
      addEntry(log, "received", { frame: String(type), ignored: true });
  }
}

export function recordTransport(log: MatchLog, event: TransportEvent): void {
  switch (event.type) {
    case "connect":
      log.attempt = event.attempt;
      addEntry(log, "socket", { event: "connecting", attempt: event.attempt });
      return;
    case "open":
      addEntry(log, "socket", { event: "open", attempt: event.attempt });
      return;
    case "close":
      addEntry(log, "socket", {
        event: "closed",
        attempt: event.attempt,
        code: event.code,
        reason: event.reason,
        wasClean: event.wasClean,
        resync: event.resync,
      });
      return;
    case "socket-error":
      addEntry(log, "error", {
        operation: `connect (socket ${event.attempt})`,
        prompt: currentPrompt(log),
        code: "socket-error",
        message: "The connection to the game server failed.",
      });
      return;
    case "frame":
      recordFrame(log, event.frame);
      return;
    case "malformed-frame":
      addEntry(log, "received", { frame: event.frameType, malformed: true });
      addEntry(log, "error", {
        operation: "read frame",
        prompt: currentPrompt(log),
        code: "malformed-frame",
        message: `The server sent a "${event.frameType}" frame that is not shaped as expected (${event.reason}); it was ignored.`,
      });
      return;
    case "unknown-frame":
      recordFrame(log, { type: event.frameType } as unknown as ServerMessage);
      return;
    case "protocol-version":
      addEntry(log, "client", { event: "protocol-version", server: event.server === undefined ? "not sent" : event.server, client: event.client, matches: event.matches });
      if (!event.matches) {
        addEntry(log, "error", {
          operation: "read frame",
          prompt: currentPrompt(log),
          code: "protocol-version",
          message: `The server's protocol version (${String(event.server)}) is not the one this client was built for (${event.client}).`,
        });
      }
      return;
    case "bad-frame":
      addEntry(log, "error", {
        operation: "read frame",
        prompt: currentPrompt(log),
        code: "not-json",
        message: `The server sent a frame that is not JSON (${event.length} characters).`,
      });
      return;
    case "sent": {
      const p = event.payload;
      if (p.type === "prompt-response") {
        const answer = ++log.answers;
        const prompt = currentPrompt(log);
        log.answerPrompts[answer] = prompt;
        // Answers a prompt already followed are settled once the next answer goes.
        log.pending = log.pending.filter((a) => !log.prompted.includes(a));
        log.prompted = [];
        log.pending.push(answer);
        log.lastSent = { message: `answer ${answer} (prompt-response)`, answer, attempt: log.attempt };
        log.prompt = undefined;
        // the promptId sent; value is the pending prompt's own answer (responses[0]), and the
        // whole sequence is added only when it holds more than that one answer.
        const responses = p.data?.responses ?? [];
        addEntry(log, "sent", {
          message: "prompt-response",
          answer,
          prompt,
          promptId: p.data?.promptId ?? null,
          value: responses[0],
          ...(responses.length > 1 ? { responses } : {}),
        });
      } else if (p.type === "undo") {
        // an undo is not an answer; it is logged by the prompt it was for.
        log.lastSent = { message: `undo (prompt ${p.data.promptId})`, attempt: log.attempt };
        addEntry(log, "sent", { message: "undo", prompt: currentPrompt(log), promptId: p.data.promptId });
      } else {
        log.lastSent = { message: `${p.type} ${p.data?.status ?? ""}`.trim(), attempt: log.attempt };
        addEntry(log, "sent", { message: p.type, status: p.data?.status });
      }
      return;
    }
    case "not-sent": {
      const p = event.payload;
      addEntry(log, "error", {
        operation: p.type === "prompt-response" ? "answer (prompt-response)" : p.type === "undo" ? "undo" : `${p.type} ${p.data?.status ?? ""}`.trim(),
        prompt: currentPrompt(log),
        promptId: p.type === "player-status-update" ? undefined : (p.data?.promptId ?? null),
        value: p.type === "prompt-response" ? p.data?.responses?.[0] : undefined,
        code: "not-connected",
        message: "Not connected; nothing was sent.",
      });
      return;
    }
    // an answer this client refused to send (another prompt's id, or one already answered).
    case "refused-locally": {
      const p = event.payload;
      addEntry(log, "error", {
        operation: p.type === "undo" ? "undo" : "answer (prompt-response)",
        prompt: currentPrompt(log),
        promptId: p.type === "player-status-update" ? undefined : (p.data?.promptId ?? null),
        value: p.type === "prompt-response" ? p.data?.responses?.[0] : undefined,
        code: "refused-locally",
        message: event.reason,
      });
      return;
    }
    case "resync-close":
      addEntry(log, "socket", { event: "resync-close", quietMs: event.quietMs, after: event.after });
      return;
    case "reconnect-wait":
      addEntry(log, "socket", { event: "reconnect-wait", settleMs: event.settleMs, attempt: event.attempt });
      return;
    case "closed-by-page":
      addEntry(log, "socket", { event: "closed-by-page" });
      return;
    // a lost connection and its one reconnect. Lifecycle lines, so
    // they show without Details; a loss is never a player leaving.
    case "lost":
      addEntry(log, "lifecycle", {
        event: "connection-lost",
        attempt: event.attempt,
        code: event.code,
        reason: event.reason,
        wasClean: event.wasClean,
      });
      return;
    case "reconnect":
      addEntry(log, "lifecycle", { event: "reconnect", trigger: event.trigger, attempt: event.attempt });
      return;
    case "resumed":
      addEntry(log, "lifecycle", { event: "resumed", attempt: event.attempt });
      return;
  }
}

/** A lifecycle entry from the create and join code (REST). */
export function recordLifecycle(log: MatchLog, data: Record<string, unknown>): void {
  addEntry(log, "lifecycle", data);
}

/**
 * A successful Save state, recorded by this page, not the server.
 * `link` is the loader's credential-free path for the record; the note, when
 * there is one, is plain text. Call only after the save succeeded.
 */
export function recordStateSaved(log: MatchLog, saved: { step: number; file: string; link: string; note?: string }): void {
  const note = saved.note?.trim();
  addEntry(
    log,
    "client",
    {
      event: "state-saved",
      recordedBy: "client",
      step: saved.step,
      file: saved.file,
      link: saved.link,
      ...(note ? { note } : {}),
    },
    `state-saved:${saved.file}`
  );
}

/**
 * Page events for this log: visibility, online and offline, and the table
 * opening and closing. Returns the cleanup. Browser only.
 */
export function watchPage(log: MatchLog): () => void {
  const onVisibility = () => addEntry(log, "page", { event: document.visibilityState });
  const onOnline = () => addEntry(log, "page", { event: "online" });
  const onOffline = () => addEntry(log, "page", { event: "offline" });
  addEntry(log, "page", {
    event: "table-opened",
    visibility: document.visibilityState,
    online: navigator.onLine,
  });
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
    addEntry(log, "page", { event: "table-left" });
  };
}
