import * as React from "react";

import { cn } from "@/lib/utils";

// The house panel: glass white, 2px brand-green border, 3px hard shadow,
// square corners. Same recipe as the Footer panel (Footer.tsx).
function Panel({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="panel"
      className={cn(
        "bg-cc-surface/80 backdrop-blur-sm border-2 border-cc-ink shadow-cc-sm p-4 transition-all duration-200",
        className
      )}
      {...props}
    />
  );
}

export { Panel };
