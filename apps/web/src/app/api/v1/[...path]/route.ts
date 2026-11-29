import { NextRequest, NextResponse } from "next/server";
import { buildApiServer } from "@crypto-intel/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type ApiBundle = Awaited<ReturnType<typeof buildApiServer>>;

const globalForApi = globalThis as unknown as {
  __veriledgerApiPromise?: Promise<ApiBundle>;
};

async function getApi(): Promise<ApiBundle> {
  if (!globalForApi.__veriledgerApiPromise) {
    globalForApi.__veriledgerApiPromise = buildApiServer({
      envOverride: {
        NODE_ENV: process.env.NODE_ENV || "production",
        DEMO_BYPASS_AUTH: process.env.DEMO_BYPASS_AUTH ?? "true",
      },
    }).then(async (bundle) => {
      await bundle.app.ready();
      return bundle;
    });
  }
  return globalForApi.__veriledgerApiPromise;
}

async function handleProxy(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const search = req.nextUrl.search || "";
  const targetUrl = `/api/v1/${path.join("/")}${search}`;

  const { app, orchestrator } = await getApi();

  // Special handling for SSE endpoint in Next.js Route Handler
  if (req.method === "GET" && path.length === 3 && path[0] === "research-jobs" && path[2] === "events") {
    const jobId = path[1]!;
    const job = orchestrator.getJob(jobId);
    if (!job) {
      return NextResponse.json({ error: "Research job not found" }, { status: 404 });
    }
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        const push = (ev: { type: string; eventId: string }) => {
          controller.enqueue(encoder.encode(`event: ${ev.type}\nid: ${ev.eventId}\ndata: ${JSON.stringify(ev)}\n\n`));
        };
        for (const ev of job.events) push(ev);
        if (["COMPLETED", "COMPLETED_WITH_GAPS", "FAILED"].includes(job.status)) {
          controller.close();
          return;
        }
        const unsub = orchestrator.subscribe(job.id, (ev) => {
          push(ev);
          if (ev.type === "job.state_changed" && ["COMPLETED", "COMPLETED_WITH_GAPS", "FAILED"].includes(ev.toStatus)) {
            unsub();
            controller.close();
          }
        });
      },
    });
    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  }

  let bodyText: string | undefined;
  if (req.method !== "GET" && req.method !== "HEAD") {
    bodyText = await req.text();
  }

  const headers: Record<string, string> = {};
  const contentType = req.headers.get("content-type");
  if (contentType) headers["content-type"] = contentType;
  const accept = req.headers.get("accept");
  if (accept) headers["accept"] = accept;

  const res = await app.inject({
    method: req.method as "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS",
    url: targetUrl,
    headers,
    payload: bodyText,
  });

  const outHeaders = new Headers();
  for (const [k, v] of Object.entries(res.headers)) {
    if (v === undefined) continue;
    const lower = k.toLowerCase();
    if (lower === "content-length" || lower === "transfer-encoding") continue;
    if (Array.isArray(v)) {
      for (const item of v) outHeaders.append(k, item);
    } else {
      outHeaders.set(k, String(v));
    }
  }

  return new NextResponse(new Uint8Array(res.rawPayload), {
    status: res.statusCode,
    headers: outHeaders,
  });
}

export const GET = handleProxy;
export const POST = handleProxy;
export const PUT = handleProxy;
export const PATCH = handleProxy;
export const DELETE = handleProxy;
export const OPTIONS = handleProxy;
