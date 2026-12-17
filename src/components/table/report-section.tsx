"use client";

// The report: what happened in this match, from this seat, for feedback. A switch for details, the readable lines, a note field, and the
// export (copy, download, show text). The log is in this window's memory only (src/lib/play/log.ts): it is lost when the window is
// reloaded, so download it before leaving.

import { useId, useState, useSyncExternalStore } from "react";

import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { subscribeLog, type LogKind, type MatchLog } from "@/lib/play/log";
import { copyLog, logLines, type CopyContext } from "@/lib/play/log-lines";
import { cleanReportNote, REPORT_NOTE_MAX, reportFileName } from "@/lib/play/report";
import { ReportExport } from "./report-export";

const LINE_CLASS: Partial<Record<LogKind, string>> = {
  error: "text-warn",
  sent: "text-muted",
  received: "text-muted",
  socket: "text-muted",
  page: "text-muted",
};

function useLogVersion(log: MatchLog) {
  const read = () => log.version;
  return useSyncExternalStore((fn) => subscribeLog(log, fn), read, read);
}

/** "12 entries" or "12 entries, 3 dropped". */
export function reportMeta(log: MatchLog): string {
  const head = `${log.entries.length} entries`;
  return log.dropped ? `${head}, ${log.dropped} dropped` : head;
}

export function ReportBody({ log, context }: { log: MatchLog; context: CopyContext }) {
  useLogVersion(log);
  const switchId = useId();
  const noteId = useId();
  const [details, setDetails] = useState(false);
  const [note, setNote] = useState("");
  const report = copyLog(log, { ...context, userAgent: navigator.userAgent, pageUrl: window.location.href, note: cleanReportNote(note) });
  const lines = logLines(log, details);
  return (
    <div className="flex flex-col gap-3" data-testid="report">
      <p className="text-xs text-muted">{reportMeta(log)}</p>
      <Label htmlFor={switchId} className="text-xs">
        <Switch id={switchId} checked={details} onCheckedChange={setDetails} />
        Show details
      </Label>
      <div className="flex flex-col gap-1">
        <Label htmlFor={noteId} className="text-xs">
          Add a note (what you expected, what you saw)
        </Label>
        <Textarea id={noteId} value={note} maxLength={REPORT_NOTE_MAX} onChange={(e) => setNote(e.target.value)} rows={2} className="text-xs" data-testid="report-note" />
      </div>
      <ReportExport report={report} fileName={() => reportFileName(log.matchId, log.seat, new Date())} />
      <ul className="flex max-h-96 flex-col gap-1 overflow-y-auto text-xs" data-testid="report-lines">
        {lines.map((line) => (
          <li key={line.key} className={LINE_CLASS[line.kind]}>
            <span className="text-muted">{line.elapsed}</span> {line.text}
          </li>
        ))}
      </ul>
    </div>
  );
}
