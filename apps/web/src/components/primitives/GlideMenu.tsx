"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface GlideMenuProps {
  children: ReactNode;
  className?: string;
  highlightClassName?: string;
}

/**
 * Smoothly glides a floating background highlight pill behind whichever
 * `[data-menu-row]` child is currently hovered or focused.
 */
export default function GlideMenu({
  children,
  className,
  highlightClassName,
}: GlideMenuProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<{ top: number; height: number; visible: boolean }>({
    top: 0,
    height: 0,
    visible: false,
  });

  const trackTarget = useCallback((target: EventTarget | null) => {
    const container = containerRef.current;
    if (!container || !(target instanceof HTMLElement)) return;
    const row = target.closest<HTMLElement>("[data-menu-row]");
    if (!row || !container.contains(row)) return;
    setRect({
      top: row.offsetTop,
      height: row.offsetHeight,
      visible: true,
    });
  }, []);

  return (
    <div
      ref={containerRef}
      className={cn("liq-glide-menu", className)}
      onPointerMove={(e) => trackTarget(e.target)}
      onFocusCapture={(e) => trackTarget(e.target)}
      onPointerLeave={() => setRect((r) => ({ ...r, visible: false }))}
      onBlurCapture={(e) => {
        if (!containerRef.current?.contains(e.relatedTarget as Node | null)) {
          setRect((r) => ({ ...r, visible: false }));
        }
      }}
    >
      <div
        aria-hidden="true"
        className={cn("liq-glide-highlight", highlightClassName)}
        style={{
          transform: `translate3d(0, ${rect.top}px, 0)`,
          height: rect.height,
          opacity: rect.visible ? 1 : 0,
        }}
      />
      {children}
    </div>
  );
}
