// Creates a session and seats the players on the game server, the way the platform does.

import type { CreateSessionResponse, JoinSessionRequest, JoinSessionResponse } from "@chaincraftgames/protocol/host";

export interface Seat {
  player: string;
  /** Secret. Shown only in the launch URL. */
  token: string;
}

export interface SessionInfo {
  sessionId: string;
  seats: Seat[];
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

function errorText(body: unknown, status: number): string {
  const error = body && typeof body === "object" ? (body as { error?: unknown }).error : undefined;
  if (typeof error === "string") return error;
  const message = error && typeof error === "object" ? (error as { message?: unknown }).message : undefined;
  return typeof message === "string" ? message : `HTTP ${status}`;
}

async function post<T>(fetchImpl: FetchLike, server: string, path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(`${server}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error(`Could not reach the game server at ${server}.`);
  }
  let parsed: unknown;
  try {
    parsed = await res.json();
  } catch {
    // A non-JSON body is reported by status below.
  }
  if (!res.ok) throw new Error(`The game server refused POST ${path}: ${errorText(parsed, res.status)}`);
  return parsed as T;
}

/** Seats are joined in order, as `p1` to `pN`: the server seats players in join order. */
export async function createAndJoin(server: string, gameId: string, seats: number, fetchImpl: FetchLike = (u, i) => fetch(u, i)): Promise<SessionInfo> {
  const created = await post<CreateSessionResponse>(fetchImpl, server, `/sessions/${encodeURIComponent(gameId)}/session`, {});
  const joined: Seat[] = [];
  for (let i = 1; i <= seats; i++) {
    const player = `p${i}`;
    const request: JoinSessionRequest = { playerId: player, joinCode: created.joinCode };
    const { token } = await post<JoinSessionResponse>(fetchImpl, server, `/sessions/${encodeURIComponent(created.sessionId)}/join`, request);
    joined.push({ player, token });
  }
  return { sessionId: created.sessionId, seats: joined };
}
