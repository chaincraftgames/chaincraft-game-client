import * as React from "react";

import { cn } from "@/lib/utils";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "flex min-h-11 w-full min-w-0 border-2 border-cc-ink bg-cc-bg px-3 py-1 text-[length:var(--cc-fs-body)] font-normal text-cc-ink placeholder:text-cc-muted outline-none disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-cc-orange",
        className
      )}
      {...props}
    />
  );
}

export { Input };
