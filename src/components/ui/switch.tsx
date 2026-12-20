"use client";

import * as React from "react";
import * as SwitchPrimitive from "@radix-ui/react-switch";

import { cn } from "@/lib/utils";

function Switch({
  className,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer cursor-pointer data-[state=checked]:bg-cc-primary data-[state=unchecked]:bg-cc-line inline-flex h-6 w-11 shrink-0 items-center rounded-none border-2 border-cc-ink transition-all outline-none disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "bg-cc-surface border-2 border-cc-ink cursor-pointer pointer-events-none block size-5 rounded-none ring-0 transition-transform data-[state=checked]:translate-x-[calc(100%-2px)] data-[state=unchecked]:translate-x-[-2px]"
        )}
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
