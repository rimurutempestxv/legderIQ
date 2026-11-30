"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva("liq-btn", {
  variants: {
    variant: {
      default: "liq-btn--default",
      accent: "liq-btn--accent",
      outline: "liq-btn--outline",
      ghost: "liq-btn--ghost",
      soft: "liq-btn--soft",
      secondary: "liq-btn--secondary",
      destructive: "liq-btn--destructive",
    },
    size: {
      sm: "liq-btn--sm",
      default: "liq-btn--md",
      lg: "liq-btn--lg",
      "icon-sm": "liq-btn--icon-sm",
      icon: "liq-btn--icon",
      "icon-lg": "liq-btn--icon-lg",
    },
  },
  defaultVariants: {
    variant: "default",
    size: "default",
  },
});

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  loading?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = "button", loading = false, disabled, children, ...props }, ref) => {
    return (
      <button
        ref={ref}
        type={type}
        data-slot="button"
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        className={cn(buttonVariants({ variant, size }), loading && "liq-btn--loading", className)}
        {...props}
      >
        {loading && <span className="liq-btn-spinner" aria-hidden="true" />}
        {children}
      </button>
    );
  },
);

Button.displayName = "Button";

export { Button, buttonVariants };
export default Button;
