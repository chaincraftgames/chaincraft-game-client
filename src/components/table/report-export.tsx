"use client";

// One report export: Copy report (only where the clipboard API
// exists; "Copied" only after the write resolved), Download report (one JSON
// file), and the report's text behind "Show report text", shown by itself when
// Copy is unavailable or failed (src/lib/play/report.ts).

import { useEffect, useId, useState, type SyntheticEvent } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { copyCaps, copyText, type CopyStatus } from "@/lib/play/copy";
import { showReportText } from "@/lib/play/report";

function download(fileName: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const selectAll = (e: SyntheticEvent<HTMLTextAreaElement>) => {
  const field = e.currentTarget;
  field.setSelectionRange(0, field.value.length);
};

export function ReportExport({ report, fileName }: { report: string; fileName: () => string }) {
  const id = useId();
  const [canCopy, setCanCopy] = useState<boolean>();
  const [copy, setCopy] = useState<CopyStatus>("idle");
  const [asked, setAsked] = useState(false);
  useEffect(() => setCanCopy(copyCaps(navigator).canCopy), []);

  // Until the browser is known, nothing is offered or revealed.
  if (canCopy === undefined) return null;
  const shown = showReportText({ asked, canCopy, copy });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {canCopy && (
          <Button variant="outline" size="sm" onClick={async () => setCopy(await copyText(report, navigator))}>
            {copy === "copied" ? "Copied" : copy === "failed" ? "Copy failed, select the text below" : "Copy report"}
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={() => download(fileName(), report)}>
          Download report
        </Button>
        {canCopy && copy !== "failed" && (
          <Button variant="ghost" size="sm" onClick={() => setAsked((a) => !a)}>
            {asked ? "Hide report text" : "Show report text"}
          </Button>
        )}
      </div>
      {shown && (
        <div className="flex flex-col gap-1">
          <Label htmlFor={id} className="text-xs">
            Report text
          </Label>
          <Textarea
            id={id}
            readOnly
            value={report}
            onFocus={selectAll}
            onClick={selectAll}
            rows={4}
            className="text-xs font-cc rounded-none [field-sizing:fixed] h-24 resize-y"
          />
        </div>
      )}
    </div>
  );
}
