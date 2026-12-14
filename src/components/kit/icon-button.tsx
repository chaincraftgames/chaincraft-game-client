"use client";

import * as React from "react";
import { MoreHorizontal, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

// 40px square, 2px brand-green border, house shadow. Started from the
// profile page "..." button (profile/[address]/page.tsx).
const iconButtonClass = cn(
  "h-10 w-10 transition-all duration-200 flex items-center justify-center cursor-pointer shrink-0",
  "outline-none focus-visible:ring-2 focus-visible:ring-cc-focus focus-visible:ring-offset-2",
  "bg-cc-hover text-cc-muted hover:bg-cc-line border-2 border-cc-ink shadow-cc-sm hover:shadow-cc-lift active:shadow-cc-xs",
  "disabled:pointer-events-none disabled:opacity-50"
);

function IconTooltip({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent className="rounded-none font-cc" sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

// Icon-only button with a 16px icon. `label` is both the tooltip and the
// accessible name.
function IconButton({
  icon: Icon,
  label,
  className,
  ...props
}: Omit<React.ComponentProps<"button">, "children"> & {
  icon: LucideIcon;
  label: string;
}) {
  return (
    <IconTooltip label={label}>
      <button
        type="button"
        aria-label={label}
        data-slot="icon-button"
        className={cn(iconButtonClass, className)}
        {...props}
      >
        <Icon size={16} aria-hidden="true" />
      </button>
    </IconTooltip>
  );
}

// The one "..." menu for a page's extras. Put DropdownMenuItem children
// inside it.
function OverflowMenu({
  label = "More actions",
  align = "end",
  children,
}: {
  label?: string;
  align?: "start" | "center" | "end";
  children: React.ReactNode;
}) {
  return (
    <DropdownMenu>
      <IconTooltip label={label}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={label}
            data-slot="overflow-menu-trigger"
            className={iconButtonClass}
          >
            <MoreHorizontal size={16} aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
      </IconTooltip>
      <DropdownMenuContent align={align} className="bg-cc-surface min-w-[160px]">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export { IconButton, OverflowMenu };
