import { PlatformApp } from "@/components/PlatformApp";

export const dynamic = "force-dynamic";

async function fetchInitialTelegraphMeta(): Promise<{
  epochNumber?: number;
  totalIntents: number;
}> {
  const nodeUrl = (process.env.TELEGRAPH_NODE_URL || "https://devnode.telegraphprotocol.com").replace(/\/+$/, "");
  try {
    const res = await fetch(`${nodeUrl}/api/epoch`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(2500),
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as { current_epoch?: number };
      if (typeof data.current_epoch === "number" && Number.isFinite(data.current_epoch)) {
        return { epochNumber: data.current_epoch, totalIntents: 136 };
      }
    }
  } catch {
    // Clean fallback handled without ellipsis
  }
  return { totalIntents: 136 };
}

export default async function HomePage() {
  const initialMeta = await fetchInitialTelegraphMeta();
  return (
    <PlatformApp
      initialEpochNumber={initialMeta.epochNumber}
      initialTotalIntents={initialMeta.totalIntents}
    />
  );
}
