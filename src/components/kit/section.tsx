"use client";

import * as React from "react";
import { ChevronDown, ChevronUp, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Panel } from "@/components/kit/panel";

// Collapsible panel with icon, title, meta line and chevron.
// Header follows the Game Specification header (design/GameSpec.tsx).
function Section({
  icon: Icon,
  title,
  meta,
  defaultOpen = true,
  open,
  onOpenChange,
  className,
  children,
}: {
  icon?: LucideIcon;
  title: React.ReactNode;
  meta?: React.ReactNode;
  defaultOpen?: boolean;
  /** Controlled: when given, the page decides whether it is open. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  children?: React.ReactNode;
}) {
  const [inner, setInner] = React.useState(defaultOpen);
  const isOpen = open ?? inner;
  const setIsOpen = (next: boolean) => {
    setInner(next);
    onOpenChange?.(next);
  };
  const Chevron = isOpen ? ChevronUp : ChevronDown;

  return (
    <Panel data-slot="section" className={cn("p-0 font-cc", className)}>
      <Collapsible open={isOpen} onOpenChange={setIsOpen}>
        <CollapsibleTrigger
          className={cn(
            "w-full p-4 flex items-center justify-between text-left hover:bg-cc-surface/50 transition-colors cursor-pointer",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cc-focus focus-visible:ring-offset-2"
          )}
        >
          <div className="flex items-center gap-3">
            {Icon && <Icon className="text-cc-ink shrink-0" size={20} />}
            <div>
              <h3 className="text-lg font-semibold text-cc-ink">
                {title}
              </h3>
              {meta && <div className="text-xs text-cc-muted mt-1">{meta}</div>}
            </div>
          </div>
          <Chevron className="text-cc-ink shrink-0" size={20} />
        </CollapsibleTrigger>
        <CollapsibleContent className="px-4 pb-4">
          <div className="pt-4 border-t-2 border-cc-ink">{children}</div>
        </CollapsibleContent>
      </Collapsible>
    </Panel>
  );
}

export { Section };
