"use client";

import { useId, useState, type MouseEvent, type ReactNode } from "react";
import { ChevronDown, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";

export interface GlassNavItem {
  id: string;
  href: string;
  label: string;
  icon: ReactNode;
  badge?: string;
  children?: GlassNavItem[];
}

export interface GlassNavGroup {
  label: string;
  items: GlassNavItem[];
}

export interface GlassAccount {
  id: string;
  name: string;
  detail: string;
  initials: string;
  avatarUrl?: string;
  href: string;
}

export interface GlassOpticalConfig {
  /** Backdrop blur intensity multiplier (default 2 -> ~18px blur) */
  blur?: number;
  /** Specular edge highlight opacity 0..1 (default 0.85) */
  edge?: number;
  /** Subtle SVG refraction lens displacement scale (default 20) */
  distortion?: number;
}

export interface LiquidGlassExpandableSidebarProps {
  groups: GlassNavGroup[];
  brand: string;
  brandSubtitle?: string;
  brandIcon?: ReactNode;
  account?: GlassAccount;
  defaultExpanded?: boolean;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  selectionLight?: number;
  activeId: string;
  onNavigate: (item: GlassNavItem, event: MouseEvent<HTMLAnchorElement>) => void;
  glass?: GlassOpticalConfig;
  dark?: boolean;
  footerExtra?: ReactNode;
  hideCollapseToggle?: boolean;
}

export default function LiquidGlassExpandableSidebar({
  groups,
  brand,
  brandSubtitle = "CRYPTO FINANCIAL INTEL",
  brandIcon,
  account,
  defaultExpanded = true,
  expanded: controlledExpanded,
  onExpandedChange,
  selectionLight = 1,
  activeId,
  onNavigate,
  glass,
  dark = false,
  footerExtra,
  hideCollapseToggle = false,
}: LiquidGlassExpandableSidebarProps) {
  const filterId = useId().replace(/:/g, "");
  const [internalExpanded, setInternalExpanded] = useState(defaultExpanded);
  const expanded = controlledExpanded ?? internalExpanded;

  const setExpanded = (next: boolean) => {
    if (controlledExpanded === undefined) setInternalExpanded(next);
    onExpandedChange?.(next);
  };

  // Track which parent items with children are open
  const [openParents, setOpenParents] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const g of groups) {
      for (const item of g.items) {
        if (item.children && item.children.length > 0) {
          initial[item.id] = true;
        }
      }
    }
    return initial;
  });

  // Subtle pointer specular highlight coordinates
  const [pointer, setPointer] = useState<{ x: number; y: number; active: boolean }>({
    x: 50,
    y: 20,
    active: false,
  });

  const blurPx = Math.max(10, Math.round((glass?.blur ?? 2) * 10));
  const edgeOpacity = Math.min(1, Math.max(0.15, glass?.edge ?? 0.85));
  const distortionScale = Math.min(32, Math.max(0, glass?.distortion ?? 20));
  const selGlow = Math.min(1.4, Math.max(0.2, selectionLight));

  const toggleParent = (id: string) => {
    setOpenParents((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleMouseMove = (e: MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;
    setPointer({ x, y, active: true });
  };

  const surfaceBg = dark
    ? "linear-gradient(160deg, rgba(28, 28, 26, 0.86) 0%, rgba(20, 20, 19, 0.84) 55%, rgba(24, 24, 22, 0.88) 100%)"
    : "linear-gradient(160deg, rgba(255, 255, 255, 0.90) 0%, rgba(250, 250, 248, 0.84) 55%, rgba(255, 255, 255, 0.92) 100%)";

  const outerShadow = dark
    ? `0 18px 44px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, ${(0.14 * edgeOpacity).toFixed(2)}), inset 0 -1px 0 rgba(255, 255, 255, ${(0.06 * edgeOpacity).toFixed(2)})`
    : `0 1px 2px rgba(20, 20, 19, 0.04), 0 12px 32px -8px rgba(20, 20, 19, 0.08), inset 0 1px 0 rgba(255, 255, 255, ${(0.95 * edgeOpacity).toFixed(2)})`;

  const rimBorder = dark
    ? `1px solid rgba(255, 255, 255, ${(0.11 * edgeOpacity).toFixed(2)})`
    : `1px solid rgba(20, 20, 19, ${(0.09 * edgeOpacity).toFixed(2)})`;

  const inkPrimary = dark ? "#f5f5f3" : "#141413";
  const inkMuted = dark ? "rgba(245, 245, 243, 0.62)" : "rgba(20, 20, 19, 0.56)";
  const groupLabelColor = dark ? "rgba(245, 245, 243, 0.40)" : "rgba(20, 20, 19, 0.42)";

  return (
    <aside
      aria-label={`${brand} navigation`}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setPointer((p) => ({ ...p, active: false }))}
      style={{
        position: "relative",
        width: expanded ? 264 : 74,
        minHeight: "100%",
        borderRadius: 22,
        padding: expanded ? "14px 12px" : "14px 10px",
        display: "flex",
        flexDirection: "column",
        gap: 12,
        background: surfaceBg,
        backdropFilter: `blur(${blurPx}px) saturate(185%)`,
        WebkitBackdropFilter: `blur(${blurPx}px) saturate(185%)`,
        border: rimBorder,
        boxShadow: outerShadow,
        color: inkPrimary,
        fontFamily: 'var(--font-glass), var(--font-sans), "Manrope", system-ui, sans-serif',
        transition: "width 240ms cubic-bezier(0.22, 1, 0.36, 1), padding 240ms ease, box-shadow 200ms ease",
        overflow: "hidden",
        userSelect: "none",
      }}
    >
      {/* Hidden SVG Liquid Glass Refraction Filter Definition */}
      <svg aria-hidden="true" width="0" height="0" style={{ position: "absolute", pointerEvents: "none" }}>
        <defs>
          <filter id={`lg-lens-${filterId}`} x="-10%" y="-10%" width="120%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency="0.012 0.025" numOctaves="2" seed="7" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale={distortionScale * 0.25} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </defs>
      </svg>

      {/* Specular Edge Refraction Overlay */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          borderRadius: 22,
          pointerEvents: "none",
          background: pointer.active
            ? `radial-gradient(240px circle at ${pointer.x}% ${pointer.y}%, ${
                dark ? `rgba(147, 197, 253, ${(0.14 * edgeOpacity).toFixed(2)})` : `rgba(255, 255, 255, ${(0.65 * edgeOpacity).toFixed(2)})`
              }, transparent 68%)`
            : `linear-gradient(135deg, ${
                dark ? `rgba(255,255,255,${(0.08 * edgeOpacity).toFixed(2)})` : `rgba(255,255,255,${(0.55 * edgeOpacity).toFixed(2)})`
              } 0%, transparent 45%)`,
          filter: distortionScale > 0 ? `url(#lg-lens-${filterId})` : undefined,
          opacity: 0.9,
          transition: "opacity 200ms ease",
        }}
      />

      {/* Top Brand Header + Expand/Collapse Control */}
      <div
        style={{
          position: "relative",
          zIndex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: expanded ? "space-between" : "center",
          gap: 8,
          padding: expanded ? "4px 6px 8px" : "4px 0 8px",
          borderBottom: dark ? "1px solid rgba(255,255,255,0.08)" : "1px solid rgba(15,23,42,0.07)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            minWidth: 0,
          }}
        >
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              background: "#112540",
              color: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              overflow: "hidden",
              border: dark
                ? "1px solid rgba(29, 185, 118, 0.32)"
                : "1px solid rgba(17, 37, 64, 0.16)",
              boxShadow: dark
                ? "0 4px 14px rgba(0,0,0,0.38)"
                : "0 3px 10px rgba(17, 37, 64, 0.18)",
            }}
          >
            {brandIcon}
          </div>
          {expanded && (
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontWeight: 700,
                  fontSize: 16,
                  letterSpacing: "-0.025em",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {brand === "LedgerIQ" ? (
                  <>
                    Ledger<span style={{ color: dark ? "#22c58b" : "#15803d" }}>IQ</span>
                  </>
                ) : (
                  brand
                )}
              </div>
              <div
                className="liq-mono"
                style={{
                  fontSize: 9.5,
                  letterSpacing: "0.08em",
                  color: inkMuted,
                  whiteSpace: "nowrap",
                }}
              >
                {brandSubtitle}
              </div>
            </div>
          )}
        </div>

        {!hideCollapseToggle && expanded && (
          <IconButton
            variant="ghost"
            size="icon-sm"
            onClick={() => setExpanded(false)}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
          >
            <PanelLeftClose size={15} />
          </IconButton>
        )}
      </div>

      {/* Expand button when collapsed */}
      {!hideCollapseToggle && !expanded && (
        <IconButton
          variant="outline"
          size="icon-sm"
          onClick={() => setExpanded(true)}
          aria-label="Expand sidebar"
          title="Expand sidebar"
          style={{ position: "relative", zIndex: 1, margin: "0 auto" }}
        >
          <PanelLeftOpen size={15} />
        </IconButton>
      )}

      {/* Navigation Groups */}
      <nav
        style={{
          position: "relative",
          zIndex: 1,
          display: "flex",
          flexDirection: "column",
          gap: 14,
          flex: 1,
          overflowY: "auto",
          paddingRight: 2,
        }}
      >
        {groups.map((group) => (
          <div key={group.label} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {expanded && (
              <div
                style={{
                  fontSize: 10.5,
                  fontWeight: 600,
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  color: groupLabelColor,
                  padding: "2px 10px 4px",
                }}
              >
                {group.label}
              </div>
            )}

            {group.items.map((item) => {
              const hasChildren = Boolean(item.children && item.children.length > 0);
              const isParentOpen = Boolean(openParents[item.id]);
              const isActive = activeId === item.id;
              const hasActiveChild = Boolean(item.children?.some((c) => c.id === activeId));

              return (
                <div key={item.id} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                  <a
                    href={item.href}
                    title={!expanded ? item.label : undefined}
                    onClick={(e) => {
                      if (hasChildren && expanded) {
                        e.preventDefault();
                        toggleParent(item.id);
                      } else {
                        onNavigate(item, e);
                      }
                    }}
                    style={{
                      position: "relative",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: expanded ? "space-between" : "center",
                      gap: 10,
                      padding: expanded ? "9px 11px" : "10px",
                      borderRadius: 13,
                      textDecoration: "none",
                      fontSize: 13.5,
                      fontWeight: isActive || hasActiveChild ? 600 : 500,
                      color: isActive ? inkPrimary : hasActiveChild ? inkPrimary : inkMuted,
                      background: isActive
                        ? dark
                          ? `rgba(255, 255, 255, ${(0.095 * selGlow).toFixed(2)})`
                          : `rgba(255, 255, 255, ${(0.96 * selGlow).toFixed(2)})`
                        : "transparent",
                      border: isActive
                        ? dark
                          ? `1px solid rgba(255, 255, 255, ${(0.14 * selGlow).toFixed(2)})`
                          : `1px solid rgba(20, 20, 19, ${(0.10 * selGlow).toFixed(2)})`
                        : "1px solid transparent",
                      boxShadow: isActive
                        ? dark
                          ? `0 4px 14px rgba(0, 0, 0, 0.25), inset 0 1px 0 rgba(255,255,255,0.12)`
                          : `0 1px 2px rgba(20, 20, 19, 0.05), 0 4px 12px -4px rgba(20, 20, 19, 0.08)`
                        : "none",
                      transition: "background 160ms ease, color 160ms ease, border-color 160ms ease, box-shadow 160ms ease",
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                      <span
                        style={{
                          width: 18,
                          height: 18,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                          color: isActive ? inkPrimary : "inherit",
                        }}
                      >
                        {item.icon}
                      </span>
                      {expanded && (
                        <span
                          style={{
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {item.label}
                        </span>
                      )}
                    </span>

                    {expanded && (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                        {item.badge && (
                          <span
                            className="liq-mono"
                            style={{
                              fontSize: 10,
                              fontWeight: 600,
                              padding: "1px 7px",
                              borderRadius: 9999,
                              background: dark ? "rgba(16, 185, 129, 0.18)" : "rgba(5, 150, 105, 0.12)",
                              color: dark ? "#34d399" : "#047857",
                              border: dark ? "1px solid rgba(52,211,153,0.28)" : "1px solid rgba(5,150,105,0.2)",
                            }}
                          >
                            {item.badge}
                          </span>
                        )}
                        {hasChildren && (
                          <ChevronDown
                            size={14}
                            style={{
                              transform: isParentOpen ? "rotate(0deg)" : "rotate(-90deg)",
                              transition: "transform 180ms ease",
                              opacity: 0.7,
                            }}
                          />
                        )}
                      </span>
                    )}
                  </a>

                  {/* Nested Children (Expanded Mode Only) */}
                  {expanded && hasChildren && isParentOpen && (
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 2,
                        marginLeft: 18,
                        paddingLeft: 10,
                        borderLeft: dark ? "1px solid rgba(255,255,255,0.10)" : "1px solid rgba(15,23,42,0.09)",
                      }}
                    >
                      {item.children!.map((child) => {
                        const childActive = activeId === child.id;
                        return (
                          <a
                            key={child.id}
                            href={child.href}
                            onClick={(e) => onNavigate(child, e)}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                              padding: "7px 10px",
                              borderRadius: 10,
                              textDecoration: "none",
                              fontSize: 12.5,
                              fontWeight: childActive ? 600 : 500,
                              color: childActive ? inkPrimary : inkMuted,
                              background: childActive
                                ? dark
                                  ? "rgba(255, 255, 255, 0.08)"
                                  : "rgba(255, 255, 255, 0.92)"
                                : "transparent",
                              border: childActive
                                ? dark
                                  ? "1px solid rgba(255,255,255,0.14)"
                                  : "1px solid rgba(20,20,19,0.10)"
                                : "1px solid transparent",
                              transition: "background 150ms ease, color 150ms ease",
                            }}
                          >
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                              <span style={{ width: 15, height: 15, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                                {child.icon}
                              </span>
                              <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                {child.label}
                              </span>
                            </span>
                            {child.badge && (
                              <span
                                className="liq-mono"
                                style={{
                                  fontSize: 9.5,
                                  padding: "1px 6px",
                                  borderRadius: 9999,
                                  background: dark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.06)",
                                  color: inkMuted,
                                }}
                              >
                                {child.badge}
                              </span>
                            )}
                          </a>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Optional Footer Slot (Network Boundaries & Spend Meter) */}
      {expanded && footerExtra && (
        <div style={{ position: "relative", zIndex: 1 }}>{footerExtra}</div>
      )}

      {/* Bottom Account / Reviewer Glass Pill */}
      {account && (
        <a
          href={account.href}
          title={!expanded ? `${account.name} — ${account.detail}` : undefined}
          onClick={(e) =>
            onNavigate(
              { id: account.id, href: account.href, label: account.name, icon: null },
              e,
            )
          }
          style={{
            position: "relative",
            zIndex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: expanded ? "flex-start" : "center",
            gap: 10,
            padding: expanded ? "9px 10px" : "8px",
            borderRadius: 14,
            textDecoration: "none",
            color: inkPrimary,
            background: dark ? "rgba(255,255,255,0.05)" : "rgba(255,255,255,0.68)",
            border: dark ? "1px solid rgba(255,255,255,0.10)" : "1px solid rgba(15,23,42,0.08)",
            boxShadow: dark ? "inset 0 1px 0 rgba(255,255,255,0.12)" : "inset 0 1px 0 rgba(255,255,255,0.9)",
          }}
        >
          <span
            className="liq-mono"
            style={{
              width: 32,
              height: 32,
              borderRadius: 9999,
              background: dark ? "#f5f5f3" : "#141413",
              color: dark ? "#141413" : "#ffffff",
              fontSize: 11,
              fontWeight: 700,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              overflow: "hidden",
              border: dark ? "1px solid rgba(255,255,255,0.18)" : "1px solid rgba(20,20,19,0.12)",
              boxShadow: "0 1px 3px rgba(0,0,0,0.12)",
            }}
          >
            {account.avatarUrl ? (
              <img
                src={account.avatarUrl}
                alt={account.name}
                width={32}
                height={32}
                style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
              />
            ) : (
              account.initials
            )}
          </span>
          {expanded && (
            <div style={{ minWidth: 0, lineHeight: 1.25 }}>
              <div
                style={{
                  fontSize: 12.5,
                  fontWeight: 600,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {account.name}
              </div>
              <div
                style={{
                  fontSize: 11,
                  color: inkMuted,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {account.detail}
              </div>
            </div>
          )}
        </a>
      )}
    </aside>
  );
}
