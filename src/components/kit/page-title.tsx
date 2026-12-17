import * as React from "react";

import { cn } from "@/lib/utils";

// Page heading. Size and weight match the admin page titles
// (admin/dashboard/page.tsx, admin/featured/page.tsx).
function PageTitle({ className, ...props }: React.ComponentProps<"h1">) {
  return (
    <h1
      data-slot="page-title"
      className={cn(
        "text-2xl lg:text-3xl font-bold text-cc-ink font-cc",
        className
      )}
      {...props}
    />
  );
}

export { PageTitle };
