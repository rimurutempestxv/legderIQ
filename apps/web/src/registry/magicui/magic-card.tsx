"use client";

import React, { useCallback, useRef } from "react";
import { cn } from "@/lib/utils";
import { useLedgerTheme } from "@/components/Providers";

export interface MagicCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children?: React.ReactNode;
  className?: string;
  gradientSize?: number;
  gradientColor?: string;
  gradientOpacity?: number;
  gradientFrom?: string;
  gradientTo?: string;
  radius?: number;
}

export function MagicCard({
  children,
  className,
  gradientSize = 220,
  gradientColor,
  gradientOpacity = 0.85,
  gradientFrom,
  gradientTo,
  radius = 14,
  style,
  onPointerMove,
  onPointerLeave,
  ...props
}: MagicCardProps) {
  const { mode } = useLedgerTheme();
  const cardRef = useRef<HTMLDivElement>(null);

  const resolvedColor =
    gradientColor ?? (mode === "dark" ? "#262626" : "#D9D9D955");
  const resolvedFrom =
    gradientFrom ?? (mode === "dark" ? "#d4d4ce" : "#141413");
  const resolvedTo =
    gradientTo ?? (mode === "dark" ? "#34d399" : "#15803d");

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const el = cardRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        el.style.setProperty("--mc-x", `${e.clientX - rect.left}px`);
        el.style.setProperty("--mc-y", `${e.clientY - rect.top}px`);
      }
      onPointerMove?.(e);
    },
    [onPointerMove],
  );

  const handlePointerLeave = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const el = cardRef.current;
      if (el) {
        el.style.setProperty("--mc-x", `-${gradientSize}px`);
        el.style.setProperty("--mc-y", `-${gradientSize}px`);
      }
      onPointerLeave?.(e);
    },
    [gradientSize, onPointerLeave],
  );

  const cssVars = {
    "--mc-size": `${gradientSize}px`,
    "--mc-color": resolvedColor,
    "--mc-opacity": String(gradientOpacity),
    "--mc-from": resolvedFrom,
    "--mc-to": resolvedTo,
    "--mc-radius": `${radius}px`,
    "--mc-x": `-${gradientSize}px`,
    "--mc-y": `-${gradientSize}px`,
  } as React.CSSProperties;

  return (
    <div
      ref={cardRef}
      data-slot="magic-card"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={cn("liq-magic-card", className)}
      style={{ ...cssVars, ...style }}
      {...props}
    >
      <div className="liq-magic-border" aria-hidden="true" />
      <div className="liq-magic-surface">
        <div className="liq-magic-glow" aria-hidden="true" />
        <div className="liq-magic-content">{children}</div>
      </div>
    </div>
  );
}

export default MagicCard;
