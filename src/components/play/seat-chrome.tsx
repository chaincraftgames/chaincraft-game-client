"use client";

// The small menu and its panels, shared by the one-seat page (/play) and the test page (/dev): Details, Rules, Game report, and Leave
// where the page has a seat to leave. One menu, one place; nothing here knows a game.

import { useEffect, useRef } from "react";
import { MoreHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Panel } from "@/components/kit/panel";
import { ReportBody } from "@/components/table/report-section";
import type { MatchLog } from "@/lib/play/log";
import type { CopyContext } from "@/lib/play/log-lines";
import { scrollTableToTop } from "@/lib/play/open-view";

export type SeatPanel = "report" | "rules" | "leave";

export function SeatMenu({
  details,
  onDetails,
  hasRules,
  panel,
  onPanel,
  onLeave,
}: {
  details: boolean;
  onDetails: (on: boolean) => void;
  hasRules: boolean;
  panel?: SeatPanel;
  onPanel: (panel: SeatPanel | undefined) => void;
  /** Absent on a page that has no seat to leave. */
  onLeave?: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" aria-label="Menu" data-menu>
          <MoreHorizontal aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuCheckboxItem checked={details} onCheckedChange={onDetails} data-details-switch>
          Details
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        {hasRules && <DropdownMenuItem onSelect={() => onPanel(panel === "rules" ? undefined : "rules")}>Rules</DropdownMenuItem>}
        <DropdownMenuItem onSelect={() => onPanel(panel === "report" ? undefined : "report")}>Game report</DropdownMenuItem>
        {onLeave && <DropdownMenuItem onSelect={() => onPanel("leave")}>Leave game</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The Rules and Game report panels. (Leave is the one-seat page's own panel.) */
export function SeatPanels({
  panel,
  onPanel,
  rules,
  log,
  logContext,
  reportOf,
}: {
  panel?: SeatPanel;
  onPanel: (panel: SeatPanel | undefined) => void;
  rules?: string;
  log: MatchLog;
  logContext: CopyContext;
  /** Names whose report this is, when the page shows more than one seat's. */
  reportOf?: string;
}) {
  return (
    <>
      {panel === "rules" && rules && (
        <Panel className="flex flex-col gap-3" data-rules-panel>
          <div className="flex items-center justify-between gap-2">
            <p className="font-bold">Rules</p>
            <Button size="sm" variant="outline" onClick={() => onPanel(undefined)}>
              Close
            </Button>
          </div>
          <p className="whitespace-pre-line">{rules}</p>
        </Panel>
      )}
      {panel === "report" && (
        <Panel className="flex flex-col gap-3" data-report-panel={reportOf}>
          <div className="flex items-center justify-between gap-2">
            <p className="font-bold">{reportOf ? `Game report · ${reportOf}` : "Game report"}</p>
            <Button size="sm" variant="outline" onClick={() => onPanel(undefined)}>
              Close
            </Button>
          </div>
          <p className="text-[length:var(--cc-fs-small)] text-cc-muted">A record of this match that you can copy or download. Nothing is sent anywhere, and it never contains your sign-in.</p>
          <ReportBody key={log.seat} log={log} context={logContext} />
        </Panel>
      )}
    </>
  );
}

/** On a phone the first time the table is on screen, bring it to the top (once per page, whichever seat is shown). */
export function useScrollToTableOnce(hasTable: boolean) {
  const done = useRef(false);
  useEffect(() => {
    if (!hasTable || done.current) return;
    done.current = true;
    scrollTableToTop(document, window);
  }, [hasTable]);
}
