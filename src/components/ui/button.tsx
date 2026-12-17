import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-none border-2 text-[length:var(--cc-fs-body)] font-bold disabled:pointer-events-none disabled:opacity-60 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none cursor-pointer",
  {
    variants: {
      variant: {
        // The community pages: primary has the hard shadow, outline is the plain surface button, ghost is a text button.
        default: "bg-cc-primary border-cc-primary text-cc-on-primary shadow-cc-sm hover:bg-cc-primary-hover",
        destructive: "bg-cc-orange border-cc-ink text-cc-on-bright shadow-cc-sm hover:brightness-95",
        outline: "bg-cc-surface border-cc-ink text-cc-ink hover:bg-cc-hover",
        secondary: "bg-cc-bg border-cc-ink text-cc-ink hover:bg-cc-hover",
        ghost: "border-transparent bg-transparent text-cc-ink hover:bg-cc-hover",
        link: "border-transparent bg-transparent text-cc-ink underline underline-offset-2 hover:bg-cc-hover",
      },
      size: {
        default: "min-h-11 px-4 py-2 has-[>svg]:px-3",
        sm: "min-h-10 gap-1.5 px-3 has-[>svg]:px-2.5",
        lg: "min-h-11 px-6 has-[>svg]:px-4",
        icon: "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : "button";

  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
