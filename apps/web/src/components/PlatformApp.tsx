"use client";

import { useEffect, useState, type MouseEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Card,
  Col,
  Descriptions,
  Drawer,
  Empty,
  Form,
  Grid,
  Input,
  Layout,
  List,
  Modal,
  Row,
  Segmented,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  AppstoreOutlined,
  AuditOutlined,
  BulbOutlined,
  CompassOutlined,
  DashboardOutlined,
  FileTextOutlined,
  FundProjectionScreenOutlined,
  LockOutlined,
  SearchOutlined,
  SettingOutlined,
} from "@ant-design/icons";
import {
  Activity,
  ArrowUpRight,
  Compass,
  Download,
  FileText,
  House,
  Layers,
  Menu,
  Moon,
  Play,
  Plus,
  Receipt,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Sun,
} from "lucide-react";
import { Button } from "@/components/ui/icon-button-utils/button";
import { IconButton } from "@/components/ui/icon-button";
import { MagicCard } from "@/registry/magicui/magic-card";
import ApprovalCard, { RollingDigits, type ApprovalQuestion } from "@/components/ui/approval-card";
import LiquidGlassExpandableSidebar, {
  type GlassNavGroup,
  type GlassNavItem,
} from "@/components/ui/liquid-glass-expandable-sidebar";
import { DarkGradientBg } from "@/components/ui/elegant-dark-pattern";
import {
  apiClient,
  type ProtocolItem,
  type ResearchJobSummary,
  type TelegraphActivityRow,
} from "@/lib/api";
import { JobStatusBadge, VerificationBadge } from "./StatusBadge";
import { WorkspaceTabs } from "./WorkspaceTabs";
import { useLedgerTheme } from "./Providers";
import { HeroBanner } from "./HeroBanner";
import { SiteFooter } from "./SiteFooter";

const { Header, Content } = Layout;
const { Paragraph, Text, Title } = Typography;

type NavSection = "overview" | "workspace" | "discovery" | "telegraph" | "reports" | "settings";

const RESEARCH_PLANNER_QUESTIONS: ApprovalQuestion[] = [
  {
    q: "Which protocol should LedgerIQ audit?",
    type: "radio",
    options: ["Uniswap v3 (UNI)", "Aave v3 (AAVE)", "Custom EVM contract"],
  },
  {
    q: "Which evidence layers should we include?",
    type: "check",
    options: [
      "Deterministic Income Statement",
      "Telegraph Sepolia Escrow",
      "Wash Activity & Supply Audit",
    ],
  },
  {
    q: "Select the reporting window",
    type: "radio",
    options: ["7-Day Sprint", "30-Day Institutional", "90-Day Quarterly"],
  },
];

export function PlatformApp() {
  const queryClient = useQueryClient();
  const { mode, toggleMode } = useLedgerTheme();
  const screens = Grid.useBreakpoint();
  const isDesktop = Boolean(screens.lg);

  const [section, setSection] = useState<NavSection>("overview");
  const [siderCollapsed, setSiderCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdSearch, setCmdSearch] = useState("");
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [discoveryQuery, setDiscoveryQuery] = useState("");
  const [windowDays, setWindowDays] = useState<7 | 30 | 90>(30);
  const [launcherMode, setLauncherMode] = useState<"golden" | "custom">("golden");
  const [customError, setCustomError] = useState<string | null>(null);
  const [sessionJobs, setSessionJobs] = useState<ResearchJobSummary[]>([]);
  const [sessionTelegraph, setSessionTelegraph] = useState<TelegraphActivityRow[]>([]);
  const [customForm] = Form.useForm();

  // Global ⌘K / Ctrl+K Command Palette shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const healthQuery = useQuery({ queryKey: ["health"], queryFn: apiClient.getHealth });
  const authQuery = useQuery({ queryKey: ["auth-me"], queryFn: apiClient.getAuthMe });
  const protocolsQuery = useQuery({
    queryKey: ["protocols", discoveryQuery],
    queryFn: () => apiClient.getProtocols(discoveryQuery || undefined),
  });
  const jobsQuery = useQuery({
    queryKey: ["jobs"],
    queryFn: apiClient.listJobs,
    refetchInterval: 5000,
  });
  const catalogQuery = useQuery({
    queryKey: ["telegraph-catalog"],
    queryFn: apiClient.getTelegraphCatalog,
  });
  const telegraphActQuery = useQuery({
    queryKey: ["telegraph-activity"],
    queryFn: apiClient.getTelegraphActivity,
    refetchInterval: 8000,
  });

  const startJobMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) => apiClient.createJob(payload),
    onSuccess: (res) => {
      setCustomError(null);
      const jobId = res.job.id;
      queryClient.setQueryData(["job", jobId], { job: res.job });
      setSessionJobs((prev) => [res.job, ...prev.filter((j) => j.id !== jobId)]);

      if (res.bundle) {
        queryClient.setQueryData(["income", jobId], res.bundle.incomeStatement);
        queryClient.setQueryData(["evidence", jobId], res.bundle.evidence);
        queryClient.setQueryData(["wash", jobId], res.bundle.washActivity);
        queryClient.setQueryData(["supply", jobId], res.bundle.tokenSupply);
        queryClient.setQueryData(["report", jobId], res.bundle.report);
        queryClient.setQueryData(["job-telegraph", jobId], res.bundle.telegraphActivity);
        queryClient.setQueryData(["job-events", jobId], res.bundle.events);
        setSessionTelegraph((prev) => {
          const ids = new Set(res.bundle!.telegraphActivity.map((r) => r.id));
          return [...res.bundle!.telegraphActivity, ...prev.filter((r) => !ids.has(r.id))];
        });
      }

      setActiveJobId(jobId);
      setSection("workspace");
      setCmdOpen(false);
    },
    onError: (err: unknown) => {
      setCustomError(err instanceof Error ? err.message : String(err));
    },
  });

  const launchGoldenProtocol = (slug: string, overrideWindowDays?: 7 | 30 | 90) => {
    setCustomError(null);
    startJobMutation.mutate({ protocolSlug: slug, windowDays: overrideWindowDays ?? windowDays });
  };

  const handleApprovalSubmitted = (
    answers: Record<number, number[]>,
    customAnswers: Record<number, string>,
  ) => {
    const windowChoice = answers[2]?.[0];
    const chosenWindow: 7 | 30 | 90 =
      windowChoice === 0 ? 7 : windowChoice === 2 ? 90 : 30;
    setWindowDays(chosenWindow);

    const protocolChoice = answers[0]?.[0];
    const customProtocolText = (customAnswers[0] ?? "").trim().toLowerCase();

    if (protocolChoice === 2) {
      setLauncherMode("custom");
      document.getElementById("liq-launcher")?.scrollIntoView({ behavior: "smooth" });
      return;
    }

    if (protocolChoice === 1 || customProtocolText.includes("aave")) {
      launchGoldenProtocol("aave-v3", chosenWindow);
      return;
    }

    launchGoldenProtocol("uniswap-v3", chosenWindow);
  };

  const handleCustomSubmit = (values: {
    name: string;
    tokenSymbol: string;
    networkSlug: "ethereum-mainnet" | "arbitrum-one" | "polygon-pos";
    tokenContractAddress: string;
    defillamaSlug?: string;
  }) => {
    setCustomError(null);
    startJobMutation.mutate({
      windowDays,
      customProtocol: {
        name: values.name.trim(),
        tokenSymbol: values.tokenSymbol.trim().toUpperCase(),
        networkSlug: values.networkSlug,
        tokenContractAddress: values.tokenContractAddress.trim(),
        ...(values.defillamaSlug?.trim() ? { defillamaSlug: values.defillamaSlug.trim().toLowerCase() } : {}),
      },
    });
  };

  const health = healthQuery.data;
  const serverJobs = jobsQuery.data?.jobs ?? [];
  const mergedJobsMap = new Map<string, ResearchJobSummary>();
  for (const j of [...sessionJobs, ...serverJobs]) {
    if (!mergedJobsMap.has(j.id)) mergedJobsMap.set(j.id, j);
  }
  const jobs = [...mergedJobsMap.values()];

  const serverTelegraph = telegraphActQuery.data?.activity ?? [];
  const mergedTelegraphMap = new Map<string, TelegraphActivityRow>();
  for (const t of [...sessionTelegraph, ...serverTelegraph]) {
    if (!mergedTelegraphMap.has(t.id)) mergedTelegraphMap.set(t.id, t);
  }
  const allTelegraphActivity = [...mergedTelegraphMap.values()];

  const protocols = protocolsQuery.data?.protocols ?? [];
  const goldenProtocols = protocols.filter((p) => p.isGoldenPath);

  const navItems = [
    { key: "overview", icon: <DashboardOutlined />, label: "Overview" },
    { key: "workspace", icon: <FundProjectionScreenOutlined />, label: "Research Workspace" },
    { key: "discovery", icon: <CompassOutlined />, label: "Protocol Discovery" },
    { key: "telegraph", icon: <AuditOutlined />, label: "Telegraph Receipts" },
    { key: "reports", icon: <FileTextOutlined />, label: "Reports & PDF" },
    { key: "settings", icon: <SettingOutlined />, label: "Settings & Guardrails" },
  ];

  const handleNavClick = (key: NavSection) => {
    setSection(key);
    setMobileNavOpen(false);
  };

  const glassGroups: GlassNavGroup[] = [
    {
      label: "Intelligence",
      items: [
        { id: "overview", href: "#overview", label: "Overview", icon: <House size={17} /> },
        {
          id: "workspace",
          href: "#workspace",
          label: "Workspace",
          icon: <Activity size={17} />,
          badge: jobs.length > 0 ? String(jobs.length) : undefined,
        },
        {
          id: "protocols-group",
          href: "#discovery",
          label: "Protocols",
          icon: <Compass size={17} />,
          children: [
            { id: "run:uniswap-v3", href: "#uniswap-v3", label: "Uniswap v3", icon: <Sparkles size={14} />, badge: "UNI" },
            { id: "run:aave-v3", href: "#aave-v3", label: "Aave v3", icon: <Sparkles size={14} />, badge: "AAVE" },
            { id: "discovery", href: "#discovery", label: "Discovery", icon: <Layers size={14} /> },
          ],
        },
      ],
    },
    {
      label: "Infrastructure",
      items: [
        {
          id: "telegraph",
          href: "#telegraph",
          label: "Telegraph Log",
          icon: <Receipt size={17} />,
          badge: allTelegraphActivity.length > 0 ? String(allTelegraphActivity.length) : undefined,
        },
        { id: "reports", href: "#reports", label: "Reports & PDF", icon: <FileText size={17} /> },
        { id: "settings", href: "#settings", label: "Settings", icon: <Settings2 size={17} /> },
      ],
    },
  ];

  const handleGlassNavigate = (item: GlassNavItem, event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    if (item.id === "run:uniswap-v3") {
      setMobileNavOpen(false);
      launchGoldenProtocol("uniswap-v3");
      return;
    }
    if (item.id === "run:aave-v3") {
      setMobileNavOpen(false);
      launchGoldenProtocol("aave-v3");
      return;
    }
    if (item.id === "reviewer-profile") {
      handleNavClick("settings");
      return;
    }
    if (["overview", "workspace", "discovery", "telegraph", "reports", "settings"].includes(item.id)) {
      handleNavClick(item.id as NavSection);
    }
  };

  const networkGlassFooter = (
    <div
      style={{
        padding: "10px 11px",
        borderRadius: 14,
        background: mode === "dark" ? "rgba(255,255,255,0.04)" : "rgba(255,255,255,0.62)",
        border: mode === "dark" ? "1px solid rgba(255,255,255,0.09)" : "1px solid rgba(15,23,42,0.07)",
        display: "flex",
        flexDirection: "column",
        gap: 5,
      }}
    >
      <span className="liq-eyebrow" style={{ fontSize: 9.5 }}>
        NETWORK BOUNDARIES
      </span>
      <div className="liq-mono" style={{ fontSize: 10.5, display: "flex", justifyContent: "space-between", gap: 6, whiteSpace: "nowrap" }}>
        <span style={{ opacity: 0.65 }}>Settlement</span>
        <strong style={{ color: "var(--green)" }}>Sepolia (11155111)</strong>
      </div>
      <div className="liq-mono" style={{ fontSize: 10.5, display: "flex", justifyContent: "space-between", gap: 6, whiteSpace: "nowrap" }}>
        <span style={{ opacity: 0.65 }}>Research</span>
        <strong style={{ color: "var(--ink)" }}>Mainnet RO (1)</strong>
      </div>
      <div
        style={{
          height: 1,
          background: mode === "dark" ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.07)",
          marginBlock: 2,
        }}
      />
      <div className="liq-mono" style={{ fontSize: 10.5, display: "flex", justifyContent: "space-between", gap: 6, whiteSpace: "nowrap" }}>
        <span style={{ opacity: 0.65 }}>24H Spend</span>
        <strong>
          ${health?.spendGuardrails.rolling24hSpentUsd ? Number(health.spendGuardrails.rolling24hSpentUsd).toFixed(4) : "0.0000"} / $
          {health?.spendGuardrails.maxDailyBudgetUsd ?? "5.00"}
        </strong>
      </div>
    </div>
  );

  const recentJobColumns: ColumnsType<ResearchJobSummary> = [
    {
      title: "Protocol",
      key: "protocol",
      render: (_v, j) => (
        <Space>
          <Text strong>{j.protocol.name}</Text>
          <Tag className="liq-mono">{j.protocol.tokenSymbol}</Tag>
        </Space>
      ),
    },
    {
      title: "Status",
      dataIndex: "status",
      key: "status",
      render: (s: string) => <JobStatusBadge status={s} />,
    },
    {
      title: "Pinned Block",
      dataIndex: "pinnedMainnetBlock",
      key: "pinnedMainnetBlock",
      render: (b: string | null) => <Text className="liq-mono">{b ? `#${b}` : "—"}</Text>,
    },
    {
      title: "Sepolia Spend",
      dataIndex: "totalSpentUsd",
      key: "totalSpentUsd",
      align: "right",
      render: (v: string) => <Text className="liq-mono">${Number(v).toFixed(4)}</Text>,
    },
    {
      title: "Gaps",
      key: "gaps",
      align: "center",
      render: (_v, j) => <Tag color={j.gaps.length > 0 ? "warning" : "success"}>{j.gaps.length}</Tag>,
    },
    {
      title: "Action",
      key: "open",
      align: "right",
      render: (_v, j) => (
        <Button
          size="sm"
          variant="soft"
          onClick={() => {
            setActiveJobId(j.id);
            setSection("workspace");
          }}
        >
          <span>Open Workspace</span>
          <ArrowUpRight />
        </Button>
      ),
    },
  ];

  const globalTelegraphColumns: ColumnsType<TelegraphActivityRow> = [
    {
      title: "UTC Timestamp",
      dataIndex: "timestamp",
      key: "timestamp",
      render: (t: string) => <Text className="liq-mono" style={{ fontSize: 11.5 }}>{t.slice(0, 19).replace("T", " ")}</Text>,
    },
    { title: "Protocol", dataIndex: "protocolName", key: "protocolName", render: (p: string) => <Text strong>{p}</Text> },
    { title: "Canonical Intent", dataIndex: "intentId", key: "intentId", render: (i: string) => <Text className="liq-mono" style={{ fontSize: 11.5 }}>{i}</Text> },
    {
      title: "Status",
      dataIndex: "status",
      key: "status",
      render: (s: string) => (
        <VerificationBadge status={s === "SUCCEEDED" ? "VERIFIED" : s === "DRY_RUN" ? "REPORTED" : "UNAVAILABLE"} />
      ),
    },
    {
      title: "Billed USD",
      dataIndex: "billedUsd",
      key: "billedUsd",
      align: "right",
      render: (v: string) => <Text className="liq-mono">${Number(v).toFixed(4)}</Text>,
    },
    {
      title: "Receipt / Reason",
      key: "receipt",
      render: (_v, row) => <Text className="liq-mono" style={{ fontSize: 11.5 }}>{row.receiptHash ?? row.errorMessage ?? "Unbilled"}</Text>,
    },
  ];

  // Filtered commands for ⌘K Command Palette
  const commandItems = [
    ...goldenProtocols.map((p) => ({
      id: `run:${p.slug}`,
      title: `Run ${p.name} (${p.primaryToken.symbol}) Financial Research`,
      subtitle: `Ethereum Mainnet • ${p.primaryToken.contractAddress}`,
      tag: "GOLDEN PATH",
      action: () => launchGoldenProtocol(p.slug),
    })),
    ...navItems.map((n) => ({
      id: `nav:${n.key}`,
      title: `Go to ${n.label}`,
      subtitle: "Navigate workspace view",
      tag: "VIEW",
      action: () => {
        setSection(n.key as NavSection);
        setCmdOpen(false);
      },
    })),
    {
      id: "theme:toggle",
      title: `Switch to ${mode === "light" ? "Dark Institutional Terminal" : "Precision Light"} Theme`,
      subtitle: "Toggle adaptive Light / Dark UI mode",
      tag: "THEME",
      action: () => {
        toggleMode();
        setCmdOpen(false);
      },
    },
  ].filter(
    (c) =>
      !cmdSearch.trim() ||
      `${c.title} ${c.subtitle} ${c.tag}`.toLowerCase().includes(cmdSearch.trim().toLowerCase()),
  );

  return (
    <DarkGradientBg variant={mode}>
      <Layout
        hasSider={isDesktop}
        style={{ minHeight: "100vh", flexDirection: isDesktop ? "row" : "column", background: "transparent" }}
      >
      {/* Desktop Floating Liquid Glass Expandable Sidebar (21st.dev Optical Glass Rail) */}
      {isDesktop && (
        <div
          style={{
            position: "sticky",
            top: 0,
            height: "100vh",
            padding: "14px 4px 14px 14px",
            flexShrink: 0,
            zIndex: 35,
          }}
        >
          <LiquidGlassExpandableSidebar
            groups={glassGroups}
            brand="LedgerIQ"
            brandSubtitle="CRYPTO FINANCIAL INTEL"
            brandIcon={<ShieldCheck size={18} />}
            account={{
              id: "reviewer-profile",
              name: authQuery.data?.user?.displayName ?? "Institutional Reviewer",
              detail: authQuery.data?.reviewerBypass ? "Reviewer Mode • Active" : "LedgerIQ Workspace",
              initials: "LQ",
              avatarUrl: "/avatars/reviewer-default.jpg",
              href: "#settings",
            }}
            expanded={!siderCollapsed}
            onExpandedChange={(exp) => setSiderCollapsed(!exp)}
            selectionLight={1}
            activeId={section}
            onNavigate={handleGlassNavigate}
            glass={{ blur: 2, edge: 0.85, distortion: 20 }}
            dark={mode === "dark"}
            footerExtra={networkGlassFooter}
          />
        </div>
      )}

      {/* Mobile Slide-Out Liquid Glass Navigation Drawer */}
      <Drawer
        placement="left"
        width={292}
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        styles={{
          body: { padding: 12, background: "transparent" },
          wrapper: { boxShadow: "none" },
          content: { background: "transparent", boxShadow: "none" },
        }}
        closable={false}
      >
        <LiquidGlassExpandableSidebar
          groups={glassGroups}
          brand="LedgerIQ"
          brandSubtitle="CRYPTO FINANCIAL INTEL"
          brandIcon={<ShieldCheck size={18} />}
          account={{
            id: "reviewer-profile",
            name: authQuery.data?.user?.displayName ?? "Institutional Reviewer",
            detail: authQuery.data?.reviewerBypass ? "Reviewer Mode • Active" : "LedgerIQ Workspace",
            initials: "LQ",
            avatarUrl: "/avatars/reviewer-default.jpg",
            href: "#settings",
          }}
          expanded={true}
          hideCollapseToggle={true}
          selectionLight={1}
          activeId={section}
          onNavigate={handleGlassNavigate}
          glass={{ blur: 2.2, edge: 0.9, distortion: 20 }}
          dark={mode === "dark"}
          footerExtra={networkGlassFooter}
        />
      </Drawer>

      <Layout style={{ background: "transparent", minWidth: 0 }}>
        {/* Sticky Top Institutional Header */}
        <Header
          className="liq-sticky-header"
          style={{
            height: 62,
            lineHeight: "normal",
            paddingInline: isDesktop ? 24 : 12,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, flex: "1 1 auto", minWidth: 0 }}>
            {!isDesktop && (
              <IconButton
                variant="ghost"
                size="icon"
                aria-label="Open navigation menu"
                onClick={() => setMobileNavOpen(true)}
              >
                <Menu />
              </IconButton>
            )}
            {screens.sm ? (
              <Button
                variant="outline"
                size="default"
                onClick={() => setCmdOpen(true)}
                style={{
                  flex: "0 1 240px",
                  width: "100%",
                  maxWidth: 240,
                  minWidth: 130,
                  justifyContent: "space-between",
                  color: "var(--liq-ink-muted)",
                  overflow: "hidden",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0, overflow: "hidden" }}>
                  <Search />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    Search protocols…
                  </span>
                </span>
                {screens.xl && (
                  <Tag className="liq-mono" style={{ marginInlineEnd: 0, fontSize: 10.5 }}>
                    ⌘K
                  </Tag>
                )}
              </Button>
            ) : (
              <IconButton
                variant="outline"
                size="icon"
                aria-label="Open command palette"
                onClick={() => setCmdOpen(true)}
              >
                <Search />
              </IconButton>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
            {isDesktop && (
              <Tooltip title="Settlement Layer: Ethereum Sepolia (eip155:11155111) | Research Layer: Ethereum Mainnet Read-Only (eip155:1)">
                <div className="liq-network-bar" data-slot="network-status-bar">
                  <span className="liq-network-seg is-emerald">
                    <span className="liq-emerald-dot" />
                    <span>{screens.xl ? "Sepolia Escrow" : "Sepolia"}</span>
                  </span>
                  <span className="liq-network-sep" aria-hidden="true" />
                  <span className="liq-network-seg is-muted">
                    <span className="liq-ink-dot" />
                    <span>Mainnet RO</span>
                  </span>
                </div>
              </Tooltip>
            )}

            <Tooltip title={`Switch to ${mode === "light" ? "Dark Terminal" : "Light Editorial"} mode`}>
              <IconButton
                variant="outline"
                size="icon"
                aria-label="Toggle Light/Dark theme"
                onClick={toggleMode}
              >
                {mode === "light" ? <Moon /> : <Sun />}
              </IconButton>
            </Tooltip>

            <Button
              variant="default"
              size={screens.sm ? "default" : "sm"}
              onClick={() => {
                setSection("overview");
                document.getElementById("liq-launcher")?.scrollIntoView({ behavior: "smooth" });
              }}
            >
              <Plus />
              <span>{screens.xl ? "New Analysis" : "Analyze"}</span>
            </Button>
          </div>
        </Header>

        {/* Main Workspace Canvas */}
        <Content className="liq-main-pad" style={{ maxWidth: 1380, width: "100%", margin: "0 auto" }}>
          {/* --------------------------------------------------------------- */}
          {/* VIEW 1: OVERVIEW DASHBOARD                                      */}
          {/* --------------------------------------------------------------- */}
          {section === "overview" && (
            <Space direction="vertical" size={20} style={{ width: "100%" }}>
              {/* Mobile & Tablet Dual-Segment Network Status Bar */}
              {!isDesktop && (
                <div className="liq-network-bar liq-network-bar--mobile" data-slot="network-status-bar">
                  <span className="liq-network-seg is-emerald">
                    <span className="liq-emerald-dot" />
                    <span>Sepolia Escrow (11155111)</span>
                  </span>
                  <span className="liq-network-seg is-muted">
                    <span className="liq-ink-dot" />
                    <span>Mainnet RO (1)</span>
                  </span>
                </div>
              )}

              {/* Professional Institutional Hero (Before Overview) */}
              <HeroBanner
                isDesktop={isDesktop}
                epochNumber={catalogQuery.data?.epoch?.current_epoch}
                totalIntents={catalogQuery.data?.totalCanonicalIntents ?? 136}
                goldenCount={goldenProtocols.length}
                sessionJobsCount={jobs.length}
                spent24hUsd={
                  health?.spendGuardrails.rolling24hSpentUsd
                    ? Number(health.spendGuardrails.rolling24hSpentUsd).toFixed(4)
                    : "0.0000"
                }
                maxDailyUsd={health?.spendGuardrails.maxDailyBudgetUsd ?? "5.00"}
                credentialsConfigured={Boolean(health?.settlementLayer.credentialsConfigured)}
                isLaunching={startJobMutation.isPending}
                onLaunchUniswap={() => launchGoldenProtocol("uniswap-v3")}
                onExploreOverview={() =>
                  document.getElementById("liq-overview")?.scrollIntoView({ behavior: "smooth" })
                }
                onOpenDiscovery={() => setSection("discovery")}
                onOpenTelegraph={() => setSection("telegraph")}
              />

              {/* Section Transition into Overview */}
              <div id="liq-overview" className="liq-section-divider">
                <span className="liq-eyebrow">OVERVIEW &amp; INTERACTIVE RESEARCH PLANNER</span>
                <span className="liq-section-divider-line" aria-hidden="true" />
              </div>

              {/* Overview Split + Human-in-the-Loop Research Planner */}
              <div style={{ paddingBlock: isDesktop ? 6 : 2 }}>
                <Row gutter={[28, 22]} align="middle">
                  <Col xs={24} lg={14}>
                    <Title
                      level={2}
                      style={{
                        margin: "0 0 10px",
                        fontSize: isDesktop ? 28 : 23,
                        fontWeight: 600,
                        lineHeight: 1.2,
                        letterSpacing: "-0.028em",
                        color: "var(--ink)",
                      }}
                    >
                      Configure &amp; launch an evidence-backed audit.
                    </Title>

                    <Paragraph
                      style={{
                        fontSize: isDesktop ? 14.5 : 14,
                        lineHeight: 1.6,
                        color: "var(--ink-2)",
                        maxWidth: 560,
                        marginBottom: 18,
                      }}
                    >
                      Step through the interactive planner on the right or launch a golden-path
                      target immediately. Every metric preserves its upstream snapshot, operator
                      host, and deterministic accounting formula.
                    </Paragraph>

                    <div className="liq-hero-actions">
                      <Button
                        variant="accent"
                        size="default"
                        loading={startJobMutation.isPending}
                        onClick={() => launchGoldenProtocol("uniswap-v3")}
                      >
                        <Play />
                        <span>Run Uniswap v3 Research</span>
                      </Button>
                      <Button
                        variant="outline"
                        size="default"
                        loading={startJobMutation.isPending}
                        onClick={() => launchGoldenProtocol("aave-v3")}
                      >
                        <Play />
                        <span>Run Aave v3 Research</span>
                      </Button>
                    </div>

                    <div className="liq-stat-strip">
                      <div className="liq-stat-item">
                        <span className="liq-stat-value">
                          <RollingDigits value={`${goldenProtocols.length}`} /> live
                        </span>
                        <span className="liq-stat-label">Golden-Path Targets</span>
                      </div>
                      <div className="liq-stat-item">
                        <span className="liq-stat-value">
                          <RollingDigits value={`${jobs.length}`} />
                        </span>
                        <span className="liq-stat-label">Jobs This Session</span>
                      </div>
                      <div className="liq-stat-item">
                        <span className="liq-stat-value" style={{ fontSize: 13.5 }}>
                          {health?.settlementLayer.credentialsConfigured
                            ? "Live Sepolia Paid"
                            : "Dry-Run Probe"}
                        </span>
                        <span className="liq-stat-label">Telegraph Credentials</span>
                      </div>
                    </div>
                  </Col>

                  <Col
                    xs={24}
                    lg={10}
                    style={{
                      display: "flex",
                      justifyContent: isDesktop ? "flex-end" : "stretch",
                    }}
                  >
                    <ApprovalCard
                      eyebrow="INTERACTIVE RESEARCH PLANNER"
                      questions={RESEARCH_PLANNER_QUESTIONS}
                      defaultAnswers={{ 1: [0, 1, 2] }}
                      labels={{
                        skip: "Skip",
                        continue: "Continue",
                        send: "Launch",
                        customPlaceholder: "Or enter protocol name…",
                        sentMessage: "Research plan launched",
                        reopenLabel: "Open research planner",
                      }}
                      onSubmitted={handleApprovalSubmitted}
                    />
                  </Col>
                </Row>
              </div>

              {/* Autonomous Protocol Research Launcher */}
              <MagicCard gradientSize={300} radius={16}>
              <Card
                id="liq-launcher"
                className="liq-magic-inner-card"
                title={
                  <div>
                    <div className="liq-eyebrow">AUTONOMOUS RESEARCH LAUNCHER</div>
                    <Title level={5} style={{ margin: "2px 0 0" }}>
                      Select a Golden-Path Protocol or Audit Any EVM Contract
                    </Title>
                  </div>
                }
                extra={
                  <Space wrap size={8}>
                    <Segmented
                      value={launcherMode}
                      onChange={(v) => setLauncherMode(v as "golden" | "custom")}
                      options={[
                        { label: "Golden-Path", value: "golden" },
                        { label: "Custom EVM", value: "custom" },
                      ]}
                    />
                    <Segmented
                      value={windowDays}
                      onChange={(v) => setWindowDays(v as 7 | 30 | 90)}
                      options={[
                        { label: "7D", value: 7 },
                        { label: "30D", value: 30 },
                        { label: "90D", value: 90 },
                      ]}
                    />
                  </Space>
                }
              >
                {launcherMode === "golden" ? (
                  <Row gutter={[16, 16]}>
                    {goldenProtocols.map((proto: ProtocolItem) => (
                      <Col xs={24} md={12} key={proto.slug}>
                        <MagicCard gradientColor={mode === "dark" ? "#262626" : "#D9D9D955"} style={{ height: "100%" }}>
                          <Card size="small" className="liq-magic-inner-card" style={{ height: "100%" }}>
                            <Space direction="vertical" size={10} style={{ width: "100%" }}>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                                <span className="liq-eyebrow">{proto.category}</span>
                                <VerificationBadge status="VERIFIED" />
                              </div>
                              <Title level={4} style={{ margin: 0 }}>
                                {proto.name}{" "}
                                <Text type="secondary" style={{ fontWeight: 500, fontSize: 16 }}>
                                  ({proto.primaryToken.symbol})
                                </Text>
                              </Title>
                              <Paragraph type="secondary" style={{ margin: 0, fontSize: 13.5 }}>
                                {proto.description}
                              </Paragraph>
                              <Text copyable className="liq-mono liq-contract-chip" type="secondary">
                                {proto.primaryToken.contractAddress}
                              </Text>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, paddingTop: 4 }}>
                                <Text type="secondary" className="liq-mono" style={{ fontSize: 11.5 }}>
                                  Job Cap: ${health?.spendGuardrails.maxJobBudgetUsd ?? "0.50"} Sepolia
                                </Text>
                                <Button
                                  variant="default"
                                  size="default"
                                  loading={startJobMutation.isPending}
                                  onClick={() => launchGoldenProtocol(proto.slug)}
                                >
                                  <Play />
                                  <span>Launch {windowDays}D Analysis</span>
                                </Button>
                              </div>
                            </Space>
                          </Card>
                        </MagicCard>
                      </Col>
                    ))}
                  </Row>
                ) : (
                  <Form
                    form={customForm}
                    layout="vertical"
                    initialValues={{ networkSlug: "ethereum-mainnet" }}
                    onFinish={handleCustomSubmit}
                  >
                    <Row gutter={[14, 0]}>
                      <Col xs={24} sm={12} md={8}>
                        <Form.Item name="name" label="Protocol Name" rules={[{ required: true, min: 2 }]}>
                          <Input placeholder="e.g. Lido DAO" />
                        </Form.Item>
                      </Col>
                      <Col xs={24} sm={12} md={8}>
                        <Form.Item name="tokenSymbol" label="Token Symbol" rules={[{ required: true }]}>
                          <Input placeholder="e.g. LDO" />
                        </Form.Item>
                      </Col>
                      <Col xs={24} md={8}>
                        <Form.Item name="networkSlug" label="Research Network (Read-Only)">
                          <Select
                            options={[
                              { value: "ethereum-mainnet", label: "Ethereum Mainnet (eip155:1)" },
                              { value: "arbitrum-one", label: "Arbitrum One (eip155:42161)" },
                              { value: "polygon-pos", label: "Polygon PoS (eip155:137)" },
                            ]}
                          />
                        </Form.Item>
                      </Col>
                      <Col xs={24} md={16}>
                        <Form.Item
                          name="tokenContractAddress"
                          label="ERC-20 Token Contract Address (EIP-55 Validated)"
                          rules={[
                            { required: true },
                            {
                              pattern: /^0x[a-fA-F0-9]{40}$/,
                              message: "Must be a valid 0x-prefixed 40-hex-char EVM address",
                            },
                          ]}
                        >
                          <Input className="liq-mono" placeholder="0x5A98FcBEA516Cf06857215779Fd812CA3beF1B32" />
                        </Form.Item>
                      </Col>
                      <Col xs={24} md={8}>
                        <Form.Item name="defillamaSlug" label="DefiLlama Slug (Optional)">
                          <Input placeholder="e.g. lido" />
                        </Form.Item>
                      </Col>
                    </Row>
                    <Button variant="default" size="default" type="submit" loading={startJobMutation.isPending}>
                      <Play />
                      <span>Start Verified Research Job</span>
                    </Button>
                  </Form>
                )}

                {customError && (
                  <Alert style={{ marginTop: 14 }} type="error" showIcon message={customError} />
                )}
              </Card>
              </MagicCard>

              {/* Recent Research Jobs Table */}
              {jobs.length > 0 && (
                <MagicCard gradientSize={280} radius={16}>
                  <Card className="liq-magic-inner-card" title="Recent Research Investigations" styles={{ body: { padding: 0 } }}>
                    <Table<ResearchJobSummary>
                      rowKey="id"
                      columns={recentJobColumns}
                      dataSource={jobs.slice(0, 10)}
                      pagination={false}
                      scroll={{ x: "max-content" }}
                      size="middle"
                    />
                  </Card>
                </MagicCard>
              )}

              {/* Architecture Guarantees Grid */}
              <Row gutter={[14, 14]}>
                {[
                  {
                    eyebrow: "STRICT NETWORK SEPARATION",
                    title: "Sepolia Escrow × Mainnet RO",
                    desc: "Telegraph payments settle strictly on Ethereum Sepolia (11155111). Base Sepolia fallback is rejected in code. Supply & proxy audits read Ethereum Mainnet (1).",
                  },
                  {
                    eyebrow: "BOUNDED AUTONOMY",
                    title: "SHA-256 Idempotent Spend Caps",
                    desc: "Transactional Payment Controller enforces MAX_JOB_BUDGET_USD, rolling 24H limits, and releases reservations on failures with zero double-spend.",
                  },
                  {
                    eyebrow: "ZERO FLOAT DRIFT",
                    title: "Deterministic decimal.js Math",
                    desc: "All fees, take rates, growth deltas, and 6/8/18-decimal token supplies are calculated deterministically; missing figures stay UNAVAILABLE.",
                  },
                  {
                    eyebrow: "TRUE CORROBORATION",
                    title: "Operator-Host Independence",
                    desc: "Every EvidenceRecord tracks normalized operatorHost so two miners sharing infrastructure never inflate corroboration counts.",
                  },
                ].map((b) => (
                  <Col xs={24} sm={12} xl={6} key={b.title}>
                    <MagicCard gradientColor={mode === "dark" ? "#262626" : "#D9D9D955"} style={{ height: "100%" }}>
                      <Card size="small" className="liq-magic-inner-card" style={{ height: "100%" }}>
                        <span className="liq-eyebrow">{b.eyebrow}</span>
                        <Title level={5} style={{ margin: "6px 0 6px" }}>
                          {b.title}
                        </Title>
                        <Paragraph type="secondary" style={{ margin: 0, fontSize: 13 }}>
                          {b.desc}
                        </Paragraph>
                      </Card>
                    </MagicCard>
                  </Col>
                ))}
              </Row>
            </Space>
          )}

          {/* --------------------------------------------------------------- */}
          {/* VIEW 2: PROTOCOL RESEARCH WORKSPACE                             */}
          {/* --------------------------------------------------------------- */}
          {section === "workspace" &&
            (activeJobId ? (
              <WorkspaceTabs jobId={activeJobId} />
            ) : jobs[0] ? (
              <WorkspaceTabs jobId={jobs[0].id} />
            ) : (
              <Card>
                <Empty
                  description="No active research job yet. Launch Uniswap v3 or Aave v3 to open the live workspace."
                  style={{ paddingBlock: 32 }}
                >
                  <Space wrap>
                    <Button variant="default" onClick={() => launchGoldenProtocol("uniswap-v3")}>
                      <Play />
                      <span>Analyze Uniswap v3</span>
                    </Button>
                    <Button variant="soft" onClick={() => launchGoldenProtocol("aave-v3")}>
                      <Play />
                      <span>Analyze Aave v3</span>
                    </Button>
                  </Space>
                </Empty>
              </Card>
            ))}

          {/* --------------------------------------------------------------- */}
          {/* VIEW 3: PROTOCOL DISCOVERY DIRECTORY                            */}
          {/* --------------------------------------------------------------- */}
          {section === "discovery" && (
            <Card
              title={
                <div>
                  <div className="liq-eyebrow">PROTOCOL DISCOVERY DIRECTORY</div>
                  <Title level={4} style={{ margin: "2px 0 0" }}>
                    Golden-Path &amp; Onboarded Protocols
                  </Title>
                </div>
              }
              extra={
                <Input
                  prefix={<SearchOutlined />}
                  placeholder="Filter protocol, symbol, 0x..."
                  value={discoveryQuery}
                  onChange={(e) => setDiscoveryQuery(e.target.value)}
                  style={{ width: isDesktop ? 280 : "100%" }}
                  allowClear
                />
              }
            >
              <Row gutter={[16, 16]}>
                {protocols.map((p) => (
                  <Col xs={24} md={12} lg={8} key={p.slug}>
                    <MagicCard gradientColor={mode === "dark" ? "#262626" : "#D9D9D955"} style={{ height: "100%" }}>
                      <Card size="small" className="liq-magic-inner-card" style={{ height: "100%" }}>
                        <Space direction="vertical" size={8} style={{ width: "100%" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <span className="liq-eyebrow">{p.category}</span>
                            {p.isGoldenPath && <VerificationBadge status="VERIFIED" />}
                          </div>
                          <Title level={5} style={{ margin: 0 }}>
                            {p.name} <Text type="secondary">({p.primaryToken.symbol})</Text>
                          </Title>
                          <Paragraph type="secondary" style={{ margin: 0, fontSize: 13 }}>
                            {p.description}
                          </Paragraph>
                          <Text className="liq-mono" type="secondary" style={{ fontSize: 11, wordBreak: "break-all" }}>
                            {p.networkSlug} • {p.primaryToken.contractAddress}
                          </Text>
                          <Button
                            variant="soft"
                            size="sm"
                            onClick={() => launchGoldenProtocol(p.slug)}
                          >
                            <Play />
                            <span>Run Research Job</span>
                          </Button>
                        </Space>
                      </Card>
                    </MagicCard>
                  </Col>
                ))}
              </Row>
            </Card>
          )}

          {/* --------------------------------------------------------------- */}
          {/* VIEW 4: TELEGRAPH LIVE CATALOG & GLOBAL RECEIPTS                */}
          {/* --------------------------------------------------------------- */}
          {section === "telegraph" && (
            <Space direction="vertical" size={18} style={{ width: "100%" }}>
              <Card
                title={
                  <div>
                    <div className="liq-eyebrow">LIVE TELEGRAPH NETWORK (devnode.telegraphprotocol.com)</div>
                    <Title level={4} style={{ margin: "2px 0 0" }}>
                      Active Canonical Crypto Intelligence Intents
                    </Title>
                  </div>
                }
                extra={
                  <Tag color="success" className="liq-mono">
                    Epoch #{catalogQuery.data?.epoch?.current_epoch ?? "…"} • Next in{" "}
                    {catalogQuery.data?.epoch?.time_until_next_epoch ?? "…"}
                  </Tag>
                }
              >
                <Row gutter={[14, 14]}>
                  {(catalogQuery.data?.coreIntents ?? []).map((intent) => (
                    <Col xs={24} md={12} lg={8} key={intent.intent_id}>
                      <MagicCard gradientColor={mode === "dark" ? "#262626" : "#D9D9D955"} style={{ height: "100%" }}>
                        <Card size="small" className="liq-magic-inner-card" style={{ height: "100%" }}>
                          <Space direction="vertical" size={6} style={{ width: "100%" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              <Text strong className="liq-mono" style={{ fontSize: 12 }}>
                                {intent.intent_id}
                              </Text>
                              <VerificationBadge status={intent.lifecycle_state === "active" ? "VERIFIED" : "UNAVAILABLE"} />
                            </div>
                            <Text type="secondary" className="liq-mono" style={{ fontSize: 11 }}>
                              Miners: {intent.miner_count} • Class: {intent.class}
                            </Text>
                            <Paragraph type="secondary" ellipsis={{ rows: 3 }} style={{ margin: 0, fontSize: 12.5 }}>
                              {intent.description}
                            </Paragraph>
                          </Space>
                        </Card>
                      </MagicCard>
                    </Col>
                  ))}
                </Row>
              </Card>

              <Card
                title={`Platform Telegraph Requests & Sepolia Receipts (${allTelegraphActivity.length})`}
                styles={{ body: { padding: 0 } }}
              >
                {allTelegraphActivity.length === 0 ? (
                  <div style={{ padding: 36 }}>
                    <Empty description="No Telegraph requests executed in this session yet (zero fabricated records)." />
                  </div>
                ) : (
                  <Table<TelegraphActivityRow>
                    rowKey="id"
                    columns={globalTelegraphColumns}
                    dataSource={allTelegraphActivity}
                    pagination={{ pageSize: 12 }}
                    scroll={{ x: "max-content" }}
                    size="middle"
                  />
                )}
              </Card>
            </Space>
          )}

          {/* --------------------------------------------------------------- */}
          {/* VIEW 5: RESEARCH REPORTS & PDF ARCHIVE                          */}
          {/* --------------------------------------------------------------- */}
          {section === "reports" && (
            <Card title="Institutional Research Reports & PDF Archive">
              {jobs.filter((j) => j.status === "COMPLETED" || j.status === "COMPLETED_WITH_GAPS").length === 0 ? (
                <Empty description="Run a research job first to generate a downloadable institutional PDF report." />
              ) : (
                <List
                  itemLayout="horizontal"
                  dataSource={jobs.filter((j) => j.status === "COMPLETED" || j.status === "COMPLETED_WITH_GAPS")}
                  renderItem={(j) => (
                    <List.Item
                      actions={[
                        <Button
                          key="open"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setActiveJobId(j.id);
                            setSection("workspace");
                          }}
                        >
                          <span>Open</span>
                        </Button>,
                        <Tooltip key="pdf" title="Download PDF Report">
                          <IconButton
                            variant="default"
                            size="icon-sm"
                            aria-label={`Download ${j.protocol.name} PDF report`}
                            onClick={() => {
                              const cached = queryClient.getQueryData<{ ready: boolean; report?: Parameters<typeof apiClient.downloadReportPdf>[0] }>(["report", j.id]);
                              if (cached?.report) {
                                void apiClient.downloadReportPdf(cached.report);
                              } else {
                                window.open(apiClient.getReportPdfUrl(j.id), "_blank", "noopener,noreferrer");
                              }
                            }}
                          >
                            <Download />
                          </IconButton>
                        </Tooltip>,
                      ]}
                    >
                      <List.Item.Meta
                        avatar={<FileTextOutlined style={{ fontSize: 22 }} />}
                        title={
                          <Space wrap>
                            <Text strong>
                              {j.protocol.name} ({j.protocol.tokenSymbol}) — {j.windowDays}D Report
                            </Text>
                            <JobStatusBadge status={j.status} />
                          </Space>
                        }
                        description={
                          <Text type="secondary" className="liq-mono" style={{ fontSize: 11.5 }}>
                            Job #{j.id.slice(0, 8)} • Completed {j.completedAt?.slice(0, 19).replace("T", " ")} UTC • Block #
                            {j.pinnedMainnetBlock ?? "n/a"}
                          </Text>
                        }
                      />
                    </List.Item>
                  )}
                />
              )}
            </Card>
          )}

          {/* --------------------------------------------------------------- */}
          {/* VIEW 6: APPLICATION SETTINGS, GUARDRAILS & REVIEWER AUTH        */}
          {/* --------------------------------------------------------------- */}
          {section === "settings" && (
            <Row gutter={[16, 16]}>
              <Col xs={24} lg={12}>
                <MagicCard radius={16} style={{ height: "100%" }}>
                  <Card className="liq-magic-inner-card" title="Backend Spend Controller Guardrails">
                    <Descriptions bordered size="small" column={1}>
                      <Descriptions.Item label="MAX_JOB_BUDGET_USD">
                        <Text strong className="liq-mono">
                          ${health?.spendGuardrails.maxJobBudgetUsd ?? "0.50"}
                        </Text>
                      </Descriptions.Item>
                      <Descriptions.Item label="MAX_DAILY_BUDGET_USD">
                        <Text strong className="liq-mono">
                          ${health?.spendGuardrails.maxDailyBudgetUsd ?? "5.00"}
                        </Text>
                      </Descriptions.Item>
                      <Descriptions.Item label="MAX_TELEGRAPH_CALLS_PER_JOB">
                        <Text strong className="liq-mono">
                          {health?.spendGuardrails.maxTelegraphCallsPerJob ?? 6}
                        </Text>
                      </Descriptions.Item>
                      <Descriptions.Item label="Rolling 24H Spent">
                        <Text strong className="liq-mono">
                          ${health?.spendGuardrails.rolling24hSpentUsd ?? "0.000000"}
                        </Text>
                      </Descriptions.Item>
                      <Descriptions.Item label="TELEGRAPH_DRY_RUN">
                        <Tag className="liq-mono">{String(health?.settlementLayer.dryRunDefault ?? false)}</Tag>
                      </Descriptions.Item>
                    </Descriptions>
                  </Card>
                </MagicCard>
              </Col>

              <Col xs={24} lg={12}>
                <MagicCard radius={16} style={{ height: "100%" }}>
                  <Card className="liq-magic-inner-card" title="Network Separation & Reviewer Authentication">
                    <Space direction="vertical" size={14} style={{ width: "100%" }}>
                      <Descriptions bordered size="small" column={1}>
                        <Descriptions.Item label="Settlement Layer">
                          <Text strong className="liq-mono">
                            {health?.settlementLayer.network ?? "Ethereum Sepolia"} ({health?.settlementLayer.caip2Id ?? "eip155:11155111"})
                          </Text>
                        </Descriptions.Item>
                        <Descriptions.Item label="Ledger Diamond">
                          <Text copyable className="liq-mono" style={{ fontSize: 12 }}>
                            {health?.settlementLayer.escrowContract ?? "0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b"}
                          </Text>
                        </Descriptions.Item>
                        <Descriptions.Item label="Research Read Layer">
                          <Text strong className="liq-mono">
                            {health?.researchLayer.network ?? "Ethereum Mainnet"} ({health?.researchLayer.mode ?? "READ_ONLY"})
                          </Text>
                        </Descriptions.Item>
                        <Descriptions.Item label="Telegraph Credentials">
                          <VerificationBadge
                            status={health?.settlementLayer.credentialsConfigured ? "VERIFIED" : "UNAVAILABLE"}
                          />
                        </Descriptions.Item>
                        <Descriptions.Item label="DEMO_BYPASS_AUTH">
                          <Tag color="success" className="liq-mono">
                            {authQuery.data?.reviewerBypass
                              ? `ENABLED (${authQuery.data.user?.displayName ?? "Reviewer"})`
                              : "DISABLED"}
                          </Tag>
                        </Descriptions.Item>
                      </Descriptions>
                      <Alert
                        type="info"
                        showIcon
                        icon={<LockOutlined />}
                        message="Server-Side Key Isolation"
                        description="Private keys and Telegraph API keys remain strictly server-side in environment variables. End-users are never asked for private wallet keys."
                      />
                    </Space>
                  </Card>
                </MagicCard>
              </Col>
            </Row>
          )}
        </Content>

        <SiteFooter
          mode={mode}
          onToggleMode={toggleMode}
          onNavigate={(next) => {
            setSection(next);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          onLaunchProtocol={(slug) => launchGoldenProtocol(slug)}
          onOpenCustomLauncher={() => {
            setSection("overview");
            setLauncherMode("custom");
            setTimeout(() => {
              document.getElementById("liq-launcher")?.scrollIntoView({ behavior: "smooth" });
            }, 80);
          }}
          onOpenCommandPalette={() => setCmdOpen(true)}
          escrowContract={health?.settlementLayer.escrowContract}
        />
      </Layout>

      {/* Global ⌘K Command Palette Modal */}
      <Modal
        open={cmdOpen}
        onCancel={() => setCmdOpen(false)}
        footer={null}
        title={
          <Space>
            <AppstoreOutlined />
            <span>LedgerIQ Command Palette</span>
          </Space>
        }
        width={560}
      >
        <Input
          autoFocus
          size="large"
          prefix={<SearchOutlined />}
          placeholder="Type a protocol (Uniswap, Aave), view, or 'theme'..."
          value={cmdSearch}
          onChange={(e) => setCmdSearch(e.target.value)}
          style={{ marginBottom: 14 }}
        />
        <List
          size="small"
          bordered
          dataSource={commandItems}
          renderItem={(item) => (
            <List.Item
              onClick={item.action}
              style={{ cursor: "pointer" }}
              extra={<Tag className="liq-mono">{item.tag}</Tag>}
            >
              <List.Item.Meta
                avatar={<BulbOutlined />}
                title={<Text strong>{item.title}</Text>}
                description={<Text type="secondary" style={{ fontSize: 12 }}>{item.subtitle}</Text>}
              />
            </List.Item>
          )}
        />
      </Modal>
    </Layout>
    </DarkGradientBg>
  );
}
