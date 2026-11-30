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

  const [mode, setModeState] = useState<ThemeMode>("dark");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("ledgeriq-theme") as ThemeMode | null;
      if (saved === "light" || saved === "dark") {
        setModeState(saved);
        document.body.setAttribute("data-theme", saved);
      } else {
        document.body.setAttribute("data-theme", "dark");
      }
    } catch {
      document.body.setAttribute("data-theme", "dark");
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
        colorBgLayout: "transparent",
        colorBgContainer: isDark ? "rgba(14, 17, 25, 0.76)" : "rgba(255, 255, 255, 0.86)",
        colorBgElevated: isDark ? "#131722" : "#ffffff",
        colorBorder: isDark ? "rgba(255, 255, 255, 0.09)" : "#e4e4e7",
        colorBorderSecondary: isDark ? "rgba(255, 255, 255, 0.06)" : "#efefe9",
        colorText: isDark ? "#f8fafc" : "#111111",
        colorTextSecondary: isDark ? "#94a3b8" : "#52525b",
        controlHeight: 38,
      },
      components: {
        Layout: {
          siderBg: "transparent",
          headerBg: isDark ? "rgba(9, 11, 18, 0.62)" : "rgba(255, 255, 255, 0.78)",
          bodyBg: "transparent",
          footerBg: "transparent",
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
