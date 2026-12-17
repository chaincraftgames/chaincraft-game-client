"use client";

// The engine's latest messages (status.latest) as ONE line: the newest message, clipped to the width, with a chevron that opens all of them
// in full and closes them again. Nothing is dropped; the same text shows either way. The table's own turn line is a separate element.

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

export function LatestMessages({ lines }: { lines: readonly string[] }) {
  const [open, setOpen] = useState(false);
  if (lines.length === 0) return null;
  const newest = lines[lines.length - 1];
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <div data-latest-messages data-open={open ? "true" : "false"} className="flex flex-col border-l-2 border-cc-line pl-2 text-[length:var(--cc-fs-small)]">
      <button
        type="button"
        aria-expanded={open}
        aria-label={open ? "Collapse latest messages" : "Expand latest messages"}
        onClick={() => setOpen((o) => !o)}
        data-latest-toggle
        className="flex min-h-10 w-full cursor-pointer items-center gap-2 text-left"
      >
        {open ? (
          <span className="font-bold">Latest messages</span>
        ) : (
          <>
            <span className="min-w-0 flex-1 truncate font-bold" data-latest-line>
              {newest}
            </span>
            {lines.length > 1 && <span className="shrink-0 text-cc-muted">+{lines.length - 1} earlier</span>}
          </>
        )}
        <Chevron size={16} aria-hidden className="ml-auto shrink-0" />
      </button>
      {open && (
        <ul aria-label="Latest messages" className="flex flex-col gap-0.5 pb-1">
          {lines.map((text, i) => (
            <li key={i} className={i === lines.length - 1 ? "font-bold" : undefined}>
              {text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
