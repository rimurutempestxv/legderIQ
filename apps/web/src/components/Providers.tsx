"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import { App as AntdApp, ConfigProvider, theme as antdTheme } from "antd";

export type ThemeMode = "light" | "dark";

interface ThemeContextValue {
  mode: ThemeMode;
  toggleMode: () => void;
  setMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: "light",
  toggleMode: () => {},
  setMode: () => {},
});

export function useLedgerTheme() {
  return useContext(ThemeContext);
}

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  const [mode, setModeState] = useState<ThemeMode>("light");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("ledgeriq-theme") as ThemeMode | null;
      if (saved === "light" || saved === "dark") {
        setModeState(saved);
        document.body.setAttribute("data-theme", saved);
      }
    } catch {
      // ignore storage restrictions
    }
  }, []);

  const setMode = (next: ThemeMode) => {
    setModeState(next);
    document.body.setAttribute("data-theme", next);
    try {
      window.localStorage.setItem("ledgeriq-theme", next);
    } catch {
      // ignore
    }
  };

  const toggleMode = () => setMode(mode === "light" ? "dark" : "light");

  const themeConfig = useMemo(() => {
    const isDark = mode === "dark";
    return {
      algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
      token: {
        // Non-generic institutional palette (crisp obsidian / cobalt instead of default AntD blue)
        colorPrimary: isDark ? "#3b82f6" : "#111111",
        colorInfo: "#2563eb",
        colorSuccess: "#059669",
        colorWarning: "#d97706",
        colorError: "#e11d48",
        borderRadius: 10,
        borderRadiusLG: 14,
        fontFamily: 'var(--font-sans), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        fontFamilyCode: "var(--font-mono), ui-monospace, SFMono-Regular, monospace",
        colorBgLayout: isDark ? "#09090b" : "#f6f6f4",
        colorBgContainer: isDark ? "#111114" : "#ffffff",
        colorBgElevated: isDark ? "#18181d" : "#ffffff",
        colorBorder: isDark ? "#24242b" : "#e6e6e3",
        colorBorderSecondary: isDark ? "#1f1f26" : "#efefe9",
        colorText: isDark ? "#fafafa" : "#111111",
        colorTextSecondary: isDark ? "#a1a1aa" : "#52525b",
        controlHeight: 38,
      },
      components: {
        Layout: {
          siderBg: isDark ? "#0e0e11" : "#ffffff",
          headerBg: isDark ? "rgba(17,17,20,0.84)" : "rgba(255,255,255,0.84)",
          bodyBg: isDark ? "#09090b" : "#f6f6f4",
        },
        Menu: {
          itemBg: "transparent",
          subMenuItemBg: "transparent",
          itemSelectedBg: isDark ? "#1d2433" : "#f1f1ee",
          itemSelectedColor: isDark ? "#fafafa" : "#111111",
          itemHoverBg: isDark ? "#18181f" : "#f6f6f4",
          itemBorderRadius: 10,
        },
        Card: {
          headerBg: "transparent",
        },
        Table: {
          headerBg: isDark ? "#16161b" : "#fafaf9",
          rowHoverBg: isDark ? "#18181f" : "#fafaf8",
        },
        Button: {
          primaryShadow: "none",
          fontWeight: 600,
        },
      },
    };
  }, [mode]);

  return (
    <ThemeContext.Provider value={{ mode, toggleMode, setMode }}>
      <QueryClientProvider client={queryClient}>
        <AntdRegistry>
          <ConfigProvider theme={themeConfig}>
            <AntdApp>{children}</AntdApp>
          </ConfigProvider>
        </AntdRegistry>
      </QueryClientProvider>
    </ThemeContext.Provider>
  );
}
