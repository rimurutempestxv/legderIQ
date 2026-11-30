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
      const saved = window.localStorage.getItem("ledgeriq-theme-v2") as ThemeMode | null;
      if (saved === "light" || saved === "dark") {
        setModeState(saved);
        document.body.setAttribute("data-theme", saved);
      } else {
        document.body.setAttribute("data-theme", "light");
      }
    } catch {
      document.body.setAttribute("data-theme", "light");
    }
  }, []);

  const setMode = (next: ThemeMode) => {
    setModeState(next);
    document.body.setAttribute("data-theme", next);
    try {
      window.localStorage.setItem("ledgeriq-theme-v2", next);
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
        // Warm paper-editorial monochrome palette + crisp emerald accent
        colorPrimary: isDark ? "#f5f5f3" : "#141413",
        colorInfo: isDark ? "#a6a6a0" : "#575753",
        colorSuccess: isDark ? "#34d399" : "#15803d",
        colorWarning: isDark ? "#fbbf24" : "#b45309",
        colorError: isDark ? "#fb7185" : "#dc2626",
        borderRadius: 10,
        borderRadiusLG: 16,
        fontFamily: 'var(--font-sans), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        fontFamilyCode: "var(--font-mono), ui-monospace, SFMono-Regular, monospace",
        colorBgLayout: "transparent",
        colorBgContainer: isDark ? "#191918" : "#ffffff",
        colorBgElevated: isDark ? "#20201e" : "#ffffff",
        colorBorder: isDark ? "rgba(255, 255, 255, 0.09)" : "rgba(20, 20, 19, 0.09)",
        colorBorderSecondary: isDark ? "rgba(255, 255, 255, 0.06)" : "rgba(20, 20, 19, 0.06)",
        colorText: isDark ? "#f5f5f3" : "#141413",
        colorTextSecondary: isDark ? "#a6a6a0" : "#575753",
        colorTextTertiary: isDark ? "#71716b" : "#8e8e88",
        controlHeight: 36,
      },
      components: {
        Layout: {
          siderBg: "transparent",
          headerBg: isDark ? "rgba(17, 17, 16, 0.78)" : "rgba(245, 245, 243, 0.82)",
          bodyBg: "transparent",
          footerBg: "transparent",
        },
        Menu: {
          itemBg: "transparent",
          subMenuItemBg: "transparent",
          itemSelectedBg: isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(20, 20, 19, 0.06)",
          itemSelectedColor: isDark ? "#f5f5f3" : "#141413",
          itemHoverBg: isDark ? "rgba(255, 255, 255, 0.05)" : "rgba(20, 20, 19, 0.04)",
          itemBorderRadius: 10,
        },
        Card: {
          headerBg: "transparent",
        },
        Segmented: {
          trackBg: isDark ? "rgba(255, 255, 255, 0.06)" : "rgba(20, 20, 19, 0.05)",
          itemSelectedBg: isDark ? "#262624" : "#ffffff",
          itemSelectedColor: isDark ? "#f5f5f3" : "#141413",
        },
        Table: {
          headerBg: isDark ? "#1d1d1b" : "#fafaf8",
          rowHoverBg: isDark ? "rgba(255, 255, 255, 0.035)" : "rgba(20, 20, 19, 0.025)",
        },
        Tabs: {
          inkBarColor: isDark ? "#f5f5f3" : "#141413",
          itemSelectedColor: isDark ? "#f5f5f3" : "#141413",
          itemHoverColor: isDark ? "#ffffff" : "#141413",
        },
        Button: {
          primaryShadow: "none",
          fontWeight: 500,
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
