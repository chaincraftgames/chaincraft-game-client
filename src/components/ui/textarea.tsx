import * as React from "react";

import { cn } from "@/lib/utils";

const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentProps<"textarea">
>(({ className, ...props }, ref) => {
  return (
    <textarea
      ref={ref}
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full border-2 border-cc-ink bg-cc-bg px-3 py-2 text-[length:var(--cc-fs-body)] font-normal text-cc-ink placeholder:text-cc-muted outline-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-cc-orange",
        className
      )}
      {...props}
    />
  );
});

Textarea.displayName = "Textarea";

export { Textarea };
