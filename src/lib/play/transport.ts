// Play client transport: the game server's REST and WebSocket protocol, typed by @chaincraftgames/protocol (client-launch-contract.md section 6).
//
// The server's address is never decided here: every call takes the `server` value of the launch URL (src/lib/launch.ts).
//
// The client reads ONLY the server-authorized seat view: the `sync` frame's gameState, which the server builds for this seat with
// projectStateForPlayer. It never calls the routes that return unprojected state or every seat's prompts.
//
// State-change frames are projected per seat by the server, but they are deltas, and a piece that becomes visible arrives as an id with
// no data. Rather than rebuild the engine's projection rules here, this transport treats every state-change frame as "the view moved":
// it waits for the socket to go quiet, closes it, waits for the server's close handler, and reconnects. The server answers every connect
// with a fresh sync for this seat. The screen therefore only ever shows what the server projected for this seat.
//
// Connection loss: a socket that closes without this client closing it is retried automatically with a growing delay (RETRY_DELAYS_MS),
// and again at once when the page is shown or the browser comes back online. A close the server makes on purpose because the seat is not
// valid (code 1008, or an unauthorized / player-not-joined / session-not-found error) is final: the transport stops and says so.
//
// The wire types are @chaincraftgames/protocol's (game-server/packages/protocol): nothing here copies them. What stays in this file is the
// client's own: seat state, the transport events the play log reads, and the answer helper types.
// Only `import type` and the protocol's constants are used, so this file still loads under plain Node (type stripping) for tests.

import { MAX_PROMPT_RESPONSES, PROTOCOL_VERSION } from "@chaincraftgames/protocol";
import { checkFrame, checkProtocolVersion, mismatchText } from "@/lib/play/frames";
import type {
  AbortInfo,
  ClientMessage,
  ErrorPayload,
  GameMessage,
  GameOutcome,
  IssuedPrompt,
  PlayerStatusUpdateMessage,
  ProjectedState,
  ServerMessage,
  StateChangeEvent,
  TurnInfo,
} from "@chaincraftgames/protocol";
import type { CreateSessionResponse, JoinSessionResponse, ListGamesResponse } from "@chaincraftgames/protocol/host";

/**
 * The four player statuses.
 * TODO(protocol request 1): the protocol exports no `PlayerStatus` type; this is derived from PlayerStatusUpdateMessage until it does.
 */
export type PlayerStatus = PlayerStatusUpdateMessage["data"]["status"];

/** a TurnInfo as the server sends it, checked before it is kept. */
export function isTurn(v: unknown): v is TurnInfo {
  return !!v && typeof v === "object" && Array.isArray((v as TurnInfo).actors) && (v as TurnInfo).actors.every((a) => typeof a === "string");
}

export function isOutcome(v: unknown): v is GameOutcome {
  if (!v || typeof v !== "object") return false;
  const { reason, winnerIds } = v as GameOutcome;
  return typeof reason === "string" && (winnerIds === undefined || (Array.isArray(winnerIds) && winnerIds.every((id) => typeof id === "string")));
}

/**
 * What a seat answers, per runtime src/orchestration/game-step.ts:483-503:
 * action-select takes {kind:"act", actionId} with actionId in `actions`, or
 * {kind:"pass"} when canPass; any other kind takes one element of `options`,
 * compared with Array.includes, so only primitives survive the JSON trip.
 */
export type PromptAnswer = { kind: "act"; actionId: string } | { kind: "pass" } | string | number | boolean;

const isActionAnswer = (v: unknown): boolean =>
  !!v && typeof v === "object" && ((v as { kind?: unknown }).kind === "pass" || ((v as { kind?: unknown }).kind === "act" && typeof (v as { actionId?: unknown }).actionId === "string"));

/**
 * Why a response sequence cannot be sent for `prompt`, or
 * undefined when its shape is right. The first entry answers the prompt that
 * is actually pending: at an action-select an action answer ({kind:"act"} or
 * {kind:"pass"}); at any other prompt, including a mid-action input whose
 * action was chosen by the flow (no action-select was ever shown), that
 * input's own value. Later entries are the following inputs of the same
 * action, in order (a contiguous prefix), each a primitive. Only the shape is
 * checked here; legality is the server's (all-or-nothing).
 */
export function responsesProblem(prompt: IssuedPrompt, responses: readonly PromptAnswer[]): string | undefined {
  if (responses.length < 1 || responses.length > MAX_PROMPT_RESPONSES)
    return `A submission carries 1 to ${MAX_PROMPT_RESPONSES} answers, not ${responses.length}.`;
  const atActionSelect = prompt.input.type.kind === "action-select";
  if (atActionSelect !== isActionAnswer(responses[0]))
    return atActionSelect
      ? "The pending prompt is an action choice, so the first answer must be an action or pass."
      : `The pending prompt asks for ${prompt.input.id}, so the first answer must be its value, not an action.`;
  if (responses.slice(1).some(isActionAnswer)) return "Only the first answer of a submission may be an action choice.";
  return undefined;
}

// ---------------------------------------------------------------------------
// REST: game-server src/routes/sessions.ts, mounted at /sessions (server.ts:50)
// ---------------------------------------------------------------------------

export class PlayServerError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "PlayServerError";
    this.status = status;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new PlayServerError("Could not reach the game server.", 0);
  }
  let body: unknown = undefined;
  try {
    body = await res.json();
  } catch {
    // Non-JSON body; handled below.
  }
  if (!res.ok) throw new PlayServerError(errorText(body, res.status), res.status);
  return body as T;
}

/**
 * The text of a failed request's body. ServerErrorResponse is
 * { error: string } at bfdd790d (api-types.ts:167-169) and
 * { error: { code, message, details? } } at 1c864c83 (api-types.ts:152-154,
 * 264-268). Any other body reads "HTTP <status>".
 */
export function errorText(body: unknown, status: number): string {
  const error = body && typeof body === "object" ? (body as { error?: unknown }).error : undefined;
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    const { code, message } = error as { code?: unknown; message?: unknown };
    if (typeof message === "string" && message) {
      return typeof code === "string" && code ? `${code}: ${message}` : message;
    }
  }
  return `HTTP ${status}`;
}

/** GET /sessions/games -> { games: string[] } (sessions.ts:26-29). */
export async function listGames(base: string): Promise<string[]> {
  const body = await request<ListGamesResponse>(`${base}/sessions/games`);
  return Array.isArray(body.games) ? body.games : [];
}

/**
 * POST /sessions/:gameId/session with body {} -> { sessionId, joinCode }
 * (sessions.ts:34-50; CreateSessionRequestSchema api-types.ts:128). The match
 * has no players yet and is not started (session-manager.ts:89-122).
 */
export async function createSession(gameId: string, base: string): Promise<CreateSessionResponse> {
  return request<CreateSessionResponse>(`${base}/sessions/${encodeURIComponent(gameId)}/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
}

/**
 * POST /sessions/:sessionId/join with { playerId, joinCode } -> { token }
 * (sessions.ts:55-77; JoinSessionRequestSchema api-types.ts:139-142). The
 * client chooses its own playerId; the server issues the token that proves it
 * (session-manager.ts:198-225). Seat order is join order
 * (session-manager.ts:274, init with players.keys()).
 * The token is a bearer credential: keep it in memory, never show or log it.
 */
export async function joinSession(
  sessionId: string,
  joinCode: string,
  playerId: string,
  base: string,
): Promise<JoinSessionResponse> {
  return request<JoinSessionResponse>(`${base}/sessions/${encodeURIComponent(sessionId)}/join`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ playerId, joinCode }),
  });
}

// ---------------------------------------------------------------------------
// WebSocket: game-server src/routes/ws.ts
// ---------------------------------------------------------------------------

export interface SeatState {
  /**
   * lost: the socket closed without this client closing it (or a connect failed). A retry is scheduled (`retry`); moves stay off until a
   * reconnect's sync brings fresh state. gone: the server will not take this seat any more (see `gone`); nothing retries.
   */
  connection: "connecting" | "open" | "updating" | "lost" | "closed" | "gone";
  /** Set with connection "gone": why this seat can no longer play. "seat" = the token or seat is not valid; "match" = the server has no such match. */
  gone?: "seat" | "match";
  /** While lost: the next automatic retry (1-based count of retries since the loss, and when it fires, epoch ms). Cleared on open. */
  retry?: { attempt: number; at: number };
  /** True once a sync has carried a gameState (the match has started). */
  started: boolean;
  /** The latest seat view from a sync frame. */
  view?: ProjectedState;
  /**
   * the stateChangeSeq of the sync that carried `view`. Every
   * state-change frame this seat received with a seq at or below it is
   * already in `view` (the server's sync is a consistent cut,
   * session-manager.ts connect). Absent until a sync carries a gameState.
   */
  viewSeq?: number;
  /** The prompt this seat owes, if any. Cleared the moment an answer is sent. */
  prompt?: IssuedPrompt;
  /** Statuses broadcast while this tab was connected (no roster exists to fetch). */
  statuses: Record<string, PlayerStatus>;
  messages: GameMessage[];
  /** Projected state-change frames received, oldest first. Never applied to `view`; a newer inventory:top-changed redraws a pile's top (top-card.ts, ). */
  frames: { seq: number; events: StateChangeEvent[] }[];
  outcome?: GameOutcome;
  /**
   * the turn in progress, as the server last said: the sync's
   * `turn`, then each broadcast turn-start. Who is acting, nothing more; it
   * changes no view, prompt or re-sync timing.
   */
  turn?: TurnInfo;
  errors: string[];
  /** Frame types this client does not handle. */
  unsupported: string[];
  /**
   * The view has settled: the connection is open, the latest
   * sync is newer than every state-change, complete or error frame, no
   * re-sync is pending, and the socket has been quiet for SETTLE_QUIET_MS
   * since the last frame or answer. Only then do `view` and `prompt` belong
   * together; an answer is recorded or replayed only on a settled view.
   */
  settled: boolean;
  /**
   * the server answered internal-error. Effects have no
   * rollback, so the match state may be partly applied and
   * a reconnect would only sync that state. Nothing more is sent, no reconnect
   * is offered, and this text says the match cannot continue.
   */
  stopped?: string;
  /** The server stopped the game with no result; `stopped` is set with it. */
  aborted?: AbortInfo;
  /** one-line notice for this seat, e.g. its action was forfeited. Cleared by its next answer. */
  notice?: string;
  /**
   * whether this tab may offer Undo now. True only while this
   * seat holds a prompt whose canUndo is true, no undo is waiting for the
   * server, and the server has not refused undo for this same prompt.
   */
  canUndo: boolean;
}

/**
 * What the transport reports to the play log (src/lib/play/log.ts, ).
 * Observation only: reporting never changes connecting, re-syncing, timing or
 * sending, and a failing listener is ignored. No event carries the socket URL,
 * whose query holds the seat token.
 */
export type TransportEvent =
  /** A socket is being opened; attempt counts sockets for this seat, from 1. */
  | { type: "connect"; attempt: number }
  | { type: "open"; attempt: number }
  /**
   * resync: the transport closed it on purpose to re-sync and will reconnect.
   * cause: "resync", DELIBERATE, the transport's own re-sync close;
   * "page", the page closed the seat; "unexpected", any other close.
   */
  | {
      type: "close";
      attempt: number;
      code: number;
      reason: string;
      wasClean: boolean;
      resync: boolean;
      cause: CloseCause;
    }
  | { type: "socket-error"; attempt: number }
  /** A parsed frame the transport is about to handle. */
  | { type: "frame"; frame: ServerMessage }
  | { type: "bad-frame"; length: number }
  /** A frame of a type this client reads, not shaped as the protocol says: not used. */
  | { type: "malformed-frame"; frameType: string; reason: string }
  /** A frame of a type this client does not know (an additive protocol change): ignored. */
  | { type: "unknown-frame"; frameType: string }
  /** A sync whose protocolVersion is not the one this client was built for (or is absent: `server` undefined). */
  | { type: "protocol-version"; server: unknown; client: number; matches: boolean }
  | { type: "sent"; payload: ClientMessage }
  | { type: "not-sent"; payload: ClientMessage }
  /** An answer this client refused to send: never on the wire. */
  | { type: "refused-locally"; payload: ClientMessage; reason: string }
  /** The socket was quiet for quietMs after `after` (a frame type); it is closed to re-sync. */
  | { type: "resync-close"; quietMs: number; after: string }
  /** Reconnecting in settleMs, as socket `attempt`. */
  | { type: "reconnect-wait"; settleMs: number; attempt: number }
  /** The connection was lost: socket `attempt` closed without this client closing it. */
  | { type: "lost"; attempt: number; code: number; reason: string; wasClean: boolean }
  /** One reconnect after a loss, as socket `attempt`. */
  | { type: "reconnect"; trigger: ReconnectTrigger; attempt: number }
  /** The reconnect's sync arrived with fresh state; moves are enabled again. */
  | { type: "resumed"; attempt: number }
  /** The page closed the seat (the table was left). */
  | { type: "closed-by-page" };

/** How a socket close is classified. */
export type CloseCause = "resync" | "page" | "unexpected";

/** What starts a reconnect after a loss (src/lib/play/reconnect.ts, the table's Reconnect button). */
export type ReconnectTrigger = "page visible" | "browser online" | "Reconnect button" | "automatic retry";

export interface Seat {
  snapshot(): SeatState;
  /**
   * After a loss, connects once more as the same seat (same match, player id
   * and token). Does nothing, and returns false, unless the connection is lost.
   * Never resends anything: an answer sent before the loss is not repeated.
   */
  reconnect(trigger: ReconnectTrigger): boolean;
  /** player-status-update "ready" (api-types.ts:179-185; ws.ts:73-75). */
  ready(): boolean;
  /**
   * prompt-response { promptId, responses: [value] }: one answer to
   * the pending prompt, with this seat's own current promptId. `decided` is
   * the prompt the caller chose against; when its promptId is not this seat's
   * current one, or it is not this seat's prompt, nothing is sent and a note
   * says why. One send per promptId, until a sync shows that prompt
   * unanswered again.
   */
  respond(value: PromptAnswer, decided?: IssuedPrompt): boolean;
  /** The same, for a sequence: the pending prompt's answer, then a contiguous prefix of the action's later inputs (responsesProblem). */
  respondAll(responses: PromptAnswer[], decided?: IssuedPrompt): boolean;
  /**
   * undo { promptId }, only while snapshot().canUndo. After a
   * cannot-undo, Undo stays off until a prompt with a new id arrives.
   */
  undo(): boolean;
  close(): void;
}

/** Delays between automatic reconnect attempts after a loss, in order; the last one repeats. Jitter of up to 20% is added. */
export const RETRY_DELAYS_MS: readonly number[] = [1000, 2000, 4000, 8000, 15000, 30000];

/** The delay before retry number `attempt` (1-based); `random` is a 0..1 source, for tests. */
export function retryDelay(attempt: number, random: () => number = Math.random): number {
  const base = RETRY_DELAYS_MS[Math.min(Math.max(attempt, 1), RETRY_DELAYS_MS.length) - 1];
  return Math.round(base * (1 + 0.2 * random()));
}

/** Error codes the server uses when it will not take this seat; each is final (no retry). */
export const SEAT_GONE_CODES: Record<string, "seat" | "match"> = { unauthorized: "seat", "player-not-joined": "seat", "session-not-found": "match" };

/** The WebSocket close code a server uses for a policy refusal (the seat was not accepted). */
export const POLICY_CLOSE_CODE = 1008;

/** How long the socket must be quiet after a state-change before re-syncing. */
const QUIET_MS = 150;
/**
 * Wait after a close before reconnecting. The server's disconnect deletes the
 * seat's socket by playerId alone (session-manager.ts:190-192), so a close
 * handled after a new connect would orphan the new socket.
 */
const SETTLE_MS = 250;
/** Quiet time after the last frame (or answer) before a view counts as settled. */
export const SETTLE_QUIET_MS = QUIET_MS;
/** The close reason this transport gives its own deliberate re-sync closes. */
export const RESYNC_CLOSE_REASON = "chaincraft-play re-sync";
const ABORTED_TEXT = "The game was stopped by a server error. There is no result.";

export function openSeat(opts: {
  sessionId: string;
  playerId: string;
  token: string;
  /** The game server's base URL: the launch URL's `server`. */
  base: string;
  onChange?: (state: SeatState) => void;
  /** Observation for the play log; never changes what the transport does. */
  onEvent?: (event: TransportEvent) => void;
}): Seat {
  const base = opts.base;
  const { sessionId, playerId } = opts;
  // ws.ts:28-30: the server takes the seat's identity as query parameters.
  // The URL holds the token, so it lives only here and is never logged.
  const url =
    `${base.replace(/^http/, "ws")}/sessions/${encodeURIComponent(sessionId)}/ws?` +
    new URLSearchParams({ playerId, playerToken: opts.token }).toString();

  const state: SeatState = {
    connection: "connecting",
    started: false,
    // Holding a token means the server recorded this seat as "joined"
    // (session-manager.ts:208-210); that broadcast went out before this socket existed.
    statuses: { [playerId]: "joined" },
    messages: [],
    frames: [],
    errors: [],
    unsupported: [],
    settled: false,
    canUndo: false,
  };
  let ws: WebSocket | undefined;
  let closedByUser = false;
  let updating = false;
  let quietTimer: ReturnType<typeof setTimeout> | undefined;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  // The automatic retry after a loss, and how many retries this loss has had.
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retries = 0;
  // The socket this transport is closing on purpose to re-sync.
  let resyncSocket: WebSocket | undefined;
  // View settling: a state-change, complete or error frame since
  // the last sync means the view is behind; the timer waits for quiet.
  let behindSync = false;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  // For the log only: sockets opened so far, and the frame type that last
  // started the quiet window.
  let attempts = 0;
  let quietAfter = "";
  // True from a reconnect until its sync arrives.
  let resuming = false;
  // the promptId of this seat's last answer. A second answer with the
  // same id is refused until a sync shows that prompt unanswered for this seat
  // (the server's word that the first was not taken). Never set without an id.
  let answeredId: number | undefined;
  // the prompt an undo was sent for (waiting for the server), and
  // the prompt the server refused undo for (no Undo until a new id arrives).
  let undoSentFor: number | undefined;
  let undoRefusedFor: number | undefined;
  // the prompt a stale-prompt error has already re-synced once for.
  // A second stale-prompt on the same prompt stops automatic re-syncs.
  let staleFor: number | undefined;
  // The prompt id the latest submission or undo was for (the error frame names none).
  let lastSentFor: number | undefined;

  const emit = () => opts.onChange?.(snapshot());
  const note = (event: TransportEvent) => {
    try {
      opts.onEvent?.(event);
    } catch {
      // A log must never change the connection.
    }
  };

  function snapshot(): SeatState {
    const p = state.prompt;
    state.canUndo =
      !state.stopped &&
      !!p &&
      p.canUndo === true &&
      p.promptId !== undefined &&
      undoSentFor === undefined &&
      undoRefusedFor !== p.promptId;
    return {
      ...state,
      statuses: { ...state.statuses },
      messages: [...state.messages],
      frames: [...state.frames],
      errors: [...state.errors],
      unsupported: [...state.unsupported],
    };
  }

  /** Not settled until the socket has been quiet again. */
  function unsettle() {
    state.settled = false;
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = undefined;
      const settled =
        !closedByUser && state.connection === "open" && !behindSync && !quietTimer && !updating && !reconnectTimer;
      if (settled !== state.settled) {
        state.settled = settled;
        emit();
      }
    }, SETTLE_QUIET_MS);
  }

  function scheduleUpdate(after: string) {
    if (closedByUser) return;
    quietAfter = after;
    behindSync = true;
    if (quietTimer) clearTimeout(quietTimer);
    quietTimer = setTimeout(() => {
      quietTimer = undefined;
      if (closedByUser || !ws || ws.readyState !== WebSocket.OPEN) return;
      updating = true;
      state.connection = "updating";
      state.settled = false;
      emit();
      note({ type: "resync-close", quietMs: QUIET_MS, after: quietAfter });
      // DELIBERATE close: this transport closes the socket on
      // purpose to re-sync, and reconnects in onclose below. Every other close
      // is the page's or unexpected.
      resyncSocket = ws;
      ws.close(1000, RESYNC_CLOSE_REASON);
    }, QUIET_MS);
  }

  /** The server will not take this seat: stop everything, keep what is on screen, and say why. Final. */
  function seatGone(why: "seat" | "match") {
    if (state.gone) return;
    state.gone = why;
    state.connection = "gone";
    state.prompt = undefined;
    state.settled = false;
    state.retry = undefined;
    closedByUser = true;
    if (quietTimer) clearTimeout(quietTimer);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (retryTimer) clearTimeout(retryTimer);
    if (settleTimer) clearTimeout(settleTimer);
    const socket = ws;
    ws = undefined;
    if (socket && socket.readyState !== WebSocket.CLOSED) socket.close(1000);
    emit();
  }

  /** Stops for good: no more sends, no reconnect, the socket closed, and `text` says why the match cannot continue. */
  function stopMatch(text: string) {
    state.stopped = text;
    state.prompt = undefined;
    closedByUser = true;
    if (quietTimer) clearTimeout(quietTimer);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (retryTimer) clearTimeout(retryTimer);
    if (settleTimer) clearTimeout(settleTimer);
    const socket = ws;
    ws = undefined;
    state.connection = "closed";
    state.settled = false;
    if (socket && socket.readyState !== WebSocket.CLOSED) socket.close(1000);
  }

  function abortMatch(info: AbortInfo) {
    state.aborted = info;
    state.turn = undefined;
    stopMatch(ABORTED_TEXT);
  }

  /**
   * ws.ts error frames (game-server 3a8e865). The re-sync
   * here is the only one the server supports: close this socket and
   * reconnect to the same session, which the server answers with a sync
   * (session-manager.ts connect). There is no sync request frame. Nothing is
   * ever re-sent automatically; an answered prompt stays locked until a sync
   * shows it unanswered.
   */
  function handleError(data: ErrorPayload) {
    const d = (data.details && typeof data.details === "object" ? data.details : {}) as {
      index?: unknown;
      inputId?: unknown;
    };
    const goneWhy = SEAT_GONE_CODES[data.code];
    if (goneWhy) return seatGone(goneWhy);
    switch (data.code) {
      case "internal-error": {
        // Effects have no rollback: the session may hold a partly applied
        // state, and a reconnect would only sync it. Stop here for good.
        stopMatch("The game server hit an internal error, so this match cannot continue. Nothing more will be sent and it will not reconnect.");
        state.errors.push(`${data.code}: ${data.message}`);
        return;
      }
      case "session-aborted":
        abortMatch({ reason: "internal-error" });
        return;
      case "stale-prompt": {
        // No details: the prompt meant is the one this seat last answered.
        if (staleFor !== undefined && staleFor === lastSentFor) {
          state.errors.push(`${data.code}: ${data.message} (again for prompt ${staleFor}; not re-syncing automatically)`);
          return;
        }
        staleFor = lastSentFor;
        scheduleUpdate("error");
        return;
      }
      case "illegal-action": {
        const where = [
          typeof d.index === "number" ? `index ${d.index}` : undefined,
          typeof d.inputId === "string" ? `input ${d.inputId}` : undefined,
        ].filter(Boolean);
        state.errors.push(`${data.code}: ${data.message}${where.length ? ` (${where.join(", ")})` : ""}`);
        scheduleUpdate("error");
        return;
      }
      case "cannot-undo": {
        undoRefusedFor = undoSentFor ?? state.prompt?.promptId ?? lastSentFor;
        undoSentFor = undefined;
        state.errors.push(`${data.code}: ${data.message}`);
        scheduleUpdate("error");
        return;
      }
      default:
        // invalid-request and every other code: shown as sent, then re-sync, as before.
        state.errors.push(`${data.code}: ${data.message}`);
        scheduleUpdate("error");
    }
  }

  function handle(msg: ServerMessage) {
    switch (msg.type) {
      case "sync": {
        // session-manager.ts:170-181 and 287-298. Before init the keys are
        // absent (JSON.stringify drops undefined), so test with `in`.
        const d = msg.data;
        const version = checkProtocolVersion(d as unknown as Record<string, unknown>);
        note({ type: "protocol-version", server: (d as { protocolVersion?: unknown }).protocolVersion, client: PROTOCOL_VERSION, matches: version.kind !== "mismatch" });
        if (version.kind === "mismatch") {
          // a different protocol version may mean frames are misread: stop here, as for an internal error.
          stopMatch(mismatchText(version.server));
          state.errors.push(mismatchText(version.server));
          break;
        }
        if (d.aborted) {
          if (Array.isArray(d.messages)) state.messages.push(...d.messages);
          abortMatch(d.aborted);
          break;
        }
        if ("gameState" in d && d.gameState) {
          state.view = d.gameState;
          state.viewSeq = typeof d.stateChangeSeq === "number" ? d.stateChangeSeq : undefined;
          state.started = true;
        }
        behindSync = false;
        state.prompt = "prompt" in d && d.prompt && d.prompt.awaiting === playerId ? d.prompt : undefined;
        // only a sync re-opens a prompt this seat already
        // answered, with the id that sync carries. An error frame never does.
        if (state.prompt?.promptId !== undefined && state.prompt.promptId === answeredId) answeredId = undefined;
        // a sync is the server's current word, so no undo is still waiting.
        undoSentFor = undefined;
        if (Array.isArray(d.messages)) state.messages.push(...d.messages);
        if ("turn" in d && isTurn(d.turn)) state.turn = d.turn;
        // the match already ended: after a reload or a lost connection this is where the result arrives.
        if (isOutcome(d.outcome)) state.outcome = d.outcome;
        state.connection = "open";
        retries = 0;
        state.retry = undefined;
        if (resuming) {
          resuming = false;
          note({ type: "resumed", attempt: attempts });
        }
        break;
      }
      case "prompt":
        // session-manager.ts:303-317: pushed only to the awaited seat's socket.
        // a new prompt also answers an undo (the re-asked prompt has a new id).
        if (msg.data.awaiting === playerId) {
          state.prompt = msg.data;
          undoSentFor = undefined;
        }
        break;
      case "action-forfeited":
        // game-server 3a8e865: sent to the actor only, when an
        // input had no valid answer after earlier effects ran. One line; the
        // state-change frames that follow re-sync the view as usual.
        state.notice = `Your action${msg.data.actionId ? ` ${msg.data.actionId}` : ""} was forfeited: ${msg.data.inputId} had no valid answer.`;
        break;
      case "state-change":
        // session-manager.ts:348-366: this seat's projection of one step.
        state.frames.push({ seq: msg.seq, events: msg.data });
        scheduleUpdate("state-change");
        break;
      case "message":
        // session-manager.ts:324-345.
        state.messages.push(msg.data);
        break;
      case "complete":
        // session-manager.ts:99-103, broadcast once. A seat that was not connected then gets the outcome in its sync.
        state.outcome = msg.data;
        state.prompt = undefined;
        scheduleUpdate("complete");
        break;
      case "aborted":
        abortMatch(msg.data);
        break;
      case "player-status-update":
        // session-manager.ts:217-223 and 249-255, broadcast.
        state.statuses[msg.data.id] = msg.data.status;
        break;
      case "turn-start":
        // remembered as the turn in progress (who acts); still no view, prompt or re-sync change.
        if (isTurn(msg.data)) state.turn = msg.data;
        break;
      case "turn-end":
        // game-server 1c864c83 session-manager.ts:148-157, broadcast. Logged
        // only: they change no view, prompt or re-sync timing.
        break;
      case "error":
        handleError(msg.data);
        break;
      default: {
        const type = (msg as { type?: unknown }).type;
        state.unsupported.push(`Unsupported message: ${String(type)}`);
      }
    }
    emit();
  }

  /** After a loss: reconnect by itself after a growing delay (RETRY_DELAYS_MS). One timer at a time; a manual or page-return reconnect replaces it. */
  function scheduleRetry() {
    if (closedByUser || state.gone || retryTimer) return;
    retries += 1;
    const delay = retryDelay(retries);
    state.retry = { attempt: retries, at: Date.now() + delay };
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      reconnectNow("automatic retry");
    }, delay);
  }

  /** One reconnect after a loss, as the same seat; false when the connection is not lost. */
  function reconnectNow(trigger: ReconnectTrigger): boolean {
    if (state.stopped || closedByUser || ws || state.connection !== "lost") return false;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = undefined;
    }
    state.retry = undefined;
    resuming = true;
    state.connection = "connecting";
    note({ type: "reconnect", trigger, attempt: attempts + 1 });
    emit();
    connect();
    return true;
  }

  function connect() {
    reconnectTimer = undefined;
    if (closedByUser) return;
    const attempt = ++attempts;
    note({ type: "connect", attempt });
    const socket = new WebSocket(url);
    ws = socket;
    socket.onopen = () => note({ type: "open", attempt });
    socket.onmessage = (evt) => {
      if (ws !== socket) return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(typeof evt.data === "string" ? evt.data : String(evt.data));
      } catch {
        note({ type: "bad-frame", length: String(evt.data).length });
        state.errors.push("The server sent a frame that is not JSON.");
        emit();
        return;
      }
      const checked = checkFrame(msg);
      if (checked.kind === "malformed") {
        // a known frame that is not shaped as the protocol says is reported and not used.
        note({ type: "malformed-frame", frameType: checked.type, reason: checked.reason });
        state.errors.push(`The server sent a "${checked.type}" frame that is not shaped as expected (${checked.reason}); it was ignored.`);
        emit();
        return;
      }
      if (checked.kind === "unknown") {
        // the protocol grows by adding frame types; one this client does not know is not an error.
        note({ type: "unknown-frame", frameType: checked.type });
        state.unsupported.push(`Unsupported message: ${checked.type}`);
        emit();
        return;
      }
      note({ type: "frame", frame: msg });
      unsettle();
      handle(msg);
    };
    socket.onerror = () => {
      note({ type: "socket-error", attempt });
      if (ws !== socket || updating || closedByUser) return;
      state.errors.push("The connection to the game server failed.");
      emit();
    };
    socket.onclose = (evt) => {
      const deliberate = socket === resyncSocket && updating && !closedByUser;
      note({
        type: "close",
        attempt,
        code: evt.code,
        reason: evt.reason,
        wasClean: evt.wasClean,
        resync: ws === socket && deliberate,
        cause: deliberate ? "resync" : closedByUser ? "page" : "unexpected",
      });
      if (socket === resyncSocket) resyncSocket = undefined;
      if (ws !== socket) return;
      ws = undefined;
      state.settled = false;
      if (updating && !closedByUser) {
        updating = false;
        reconnectTimer = setTimeout(connect, SETTLE_MS);
        note({ type: "reconnect-wait", settleMs: SETTLE_MS, attempt: attempts + 1 });
        return;
      }
      if (!closedByUser) {
        // The server refusing the seat on purpose (policy close) is final; any other close this client did not make is a loss.
        if (evt.code === POLICY_CLOSE_CODE) {
          note({ type: "lost", attempt, code: evt.code, reason: evt.reason, wasClean: evt.wasClean });
          seatGone("seat");
          return;
        }
        resuming = false;
        state.connection = "lost";
        note({ type: "lost", attempt, code: evt.code, reason: evt.reason, wasClean: evt.wasClean });
        scheduleRetry();
        emit();
        return;
      }
      state.connection = "closed";
      emit();
    };
  }

  function send(payload: ClientMessage): boolean {
    if (!ws || ws.readyState !== WebSocket.OPEN || updating) {
      note({ type: "not-sent", payload });
      state.errors.push("Not connected; nothing was sent.");
      emit();
      return false;
    }
    ws.send(JSON.stringify(payload));
    note({ type: "sent", payload });
    if (payload.type === "prompt-response" || payload.type === "undo") unsettle();
    return true;
  }

  function respondAll(responses: PromptAnswer[], decided?: IssuedPrompt): boolean {
    // the id is this seat's own current prompt's, never the
    // caller's and never another seat's.
    const current = state.prompt;
    const promptId = current?.promptId;
    const payload: ClientMessage = { type: "prompt-response", data: { promptId: promptId ?? 0, responses: [...responses] } };
    const refusal = state.stopped
      ? "Not sent: this match has stopped."
      : decided && decided.awaiting !== playerId
        ? `Not sent: that move was chosen for ${decided.awaiting}'s prompt, not ${playerId}'s.`
        : decided && decided.promptId !== promptId
          ? `Not sent: that move was chosen for prompt ${decided.promptId ?? "(no id)"}, but ${playerId}'s current prompt is ${promptId ?? "(no id)"}${current ? "" : " (none open)"}.`
          : current && promptId === undefined
            ? `Not sent: ${playerId}'s prompt carries no promptId, which this server requires.`
            : current
              ? responsesProblem(current, responses)
              : undefined;
    // One send per id: refused while this seat's current prompt is the one
    // it answered, or it holds none yet after answering one with an id.
    const reason =
      refusal ??
      (answeredId !== undefined && (promptId === undefined || promptId === answeredId)
        ? `Not sent: prompt ${answeredId} was already answered by ${playerId}; waiting for the server.`
        : !current
          ? `Not sent: ${playerId} holds no prompt.`
          : undefined);
    if (reason) {
      note({ type: "refused-locally", payload, reason });
      state.errors.push(reason);
      emit();
      return false;
    }
    const sent = send(payload);
    if (sent) {
      answeredId = promptId;
      lastSentFor = promptId;
      state.prompt = undefined;
      state.notice = undefined;
      emit();
    }
    return sent;
  }

  connect();

  return {
    snapshot,
    reconnect: reconnectNow,
    ready() {
      return send({ type: "player-status-update", data: { id: playerId, status: "ready" } });
    },
    respond(value, decided) {
      return respondAll([value], decided);
    },
    respondAll,
    undo() {
      const promptId = state.prompt?.promptId;
      const payload: ClientMessage = { type: "undo", data: { promptId: promptId ?? 0 } };
      if (!snapshot().canUndo || promptId === undefined) {
        const reason = state.stopped ? "Not sent: this match has stopped." : "Not sent: Undo is not available for this prompt.";
        note({ type: "refused-locally", payload, reason });
        state.errors.push(reason);
        emit();
        return false;
      }
      const sent = send(payload);
      if (sent) {
        undoSentFor = promptId;
        lastSentFor = promptId;
        emit();
      }
      return sent;
    },
    close() {
      note({ type: "closed-by-page" });
      closedByUser = true;
      if (quietTimer) clearTimeout(quietTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (retryTimer) clearTimeout(retryTimer);
      if (settleTimer) clearTimeout(settleTimer);
      state.settled = false;
      state.retry = undefined;
      const socket = ws;
      ws = undefined;
      if (!state.gone) state.connection = "closed";
      if (socket && socket.readyState !== WebSocket.CLOSED) socket.close(1000);
    },
  };
}
