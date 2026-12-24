import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { cn } from "./classNames";

const buttonVariants = cva(
  `
    inline-flex shrink-0 cursor-pointer items-center justify-center gap-2
    rounded-md text-sm font-medium whitespace-nowrap transition-all outline-none
    focus-visible:border-ring focus-visible:ring-[3px]
    focus-visible:ring-ring/50
    disabled:pointer-events-none disabled:opacity-50
    aria-invalid:border-destructive aria-invalid:ring-destructive/20
    [&_svg]:pointer-events-none [&_svg]:shrink-0
    [&_svg:not([class*='size-'])]:size-4
  `,
  {
    variants: {
      variant: {
        default:
          `
            border-2 border-secondary bg-primary font-bold
            text-primary-foreground
            hover:bg-primary/90
          `,
        highlight: `
          bg-highlight font-bold text-highlight-foreground
          hover:bg-highlight-hover
          focus-visible:outline-2 focus-visible:outline-offset-2
          focus-visible:outline-highlight-ink
        `,
        destructive:
          `
            bg-destructive text-white
            hover:bg-destructive/90
            focus-visible:ring-destructive/20
          `,
        outline:
          `
            border bg-background shadow-xs
            hover:bg-accent hover:text-accent-foreground
          `,
        secondary:
          `
            bg-secondary text-secondary-foreground
            hover:bg-secondary/80
          `,
        ghost:
          `hover:bg-accent hover:text-accent-foreground`,
        link: `
          text-primary underline-offset-4
          hover:underline
        `,
      },
      size: {
        default: `
          h-9 px-4 py-2
          has-[>svg]:px-3
        `,
        sm: `
          h-8 gap-1.5 rounded-md px-3
          has-[>svg]:px-2.5
        `,
        lg: `
          h-10 rounded-md px-6
          has-[>svg]:px-4
        `,
        icon: "size-9",
      },
      /** Breaks a label wider than the screen, so enlarged text causes no sideways scroll. The side padding stops growing with the text, which leaves the label more room. */
      wrap: {
        true: "h-auto shrink text-center wrap-anywhere whitespace-normal",
      },
    },
    compoundVariants: [
      { wrap: true, size: "default", className: `
        min-h-9 px-[min(1rem,16px)] py-1.5
        has-[>svg]:px-[min(0.75rem,12px)]
      ` },
      { wrap: true, size: "sm", className: `
        min-h-8 px-[min(0.75rem,12px)] py-1
        has-[>svg]:px-[min(0.625rem,10px)]
      ` },
    ],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant,
  size,
  wrap,
  asChild = false,
  ...props
}: React.ComponentProps<"button">
  & VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : "button";

  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, wrap, className }))}
      {...props}
    />
  );
}

export { Button };
