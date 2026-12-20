// The log report: one export per seat. It is the log JSON (src/lib/play/log-lines.ts copyLog: every entry, Details included, and the
// dropped count in its header).
//
// No imports: pure helpers for the export controls and their tests.

/** "<match id>-<seat>-<time>.json", each part reduced to file-safe characters. */
export function reportFileName(matchId: string | undefined, seat: string | undefined, at: Date): string {
  const safe = (s: string) => s.replace(/[^A-Za-z0-9._+-]+/g, "-").replace(/^-+|-+$/g, "") || "unknown";
  const time = at.toISOString().replace(/\.\d{3}Z$/, "Z").replace(/:/g, "-");
  return `${safe(matchId ?? "no-match")}-${safe(seat ?? "no-seat")}-${time}.json`;
}

/**
 * Whether the report's text is shown: when asked for, and always when Copy is
 * not available (no clipboard API, as on plain http from a LAN address) or the
 * last Copy failed.
 */
export function showReportText(opts: { asked: boolean; canCopy: boolean; copy: "idle" | "copied" | "failed" }): boolean {
  return opts.asked || !opts.canCopy || opts.copy === "failed";
}

/** The longest note a report keeps ("I expected X, but saw Y"). */
export const REPORT_NOTE_MAX = 600;
export const cleanReportNote = (raw: string): string => raw.replace(/\r\n/g, "\n").trim().slice(0, REPORT_NOTE_MAX).trim();
