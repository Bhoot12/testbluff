import http from "node:http";
import type { AddressInfo } from "node:net";
import { createDemoWorkspace, type DemoWorkspace } from "../core/demo.js";
import { runAutopsy } from "../core/engine.js";
import { generateHtmlReport } from "../reporters/html.js";
import { generateSarif } from "../reporters/sarif.js";
import type { AutopsyProgressEvent, AutopsyReport, RunOptions } from "../types.js";

export interface StudioOptions {
  port?: number;
  host?: string;
  runOptions: RunOptions;
  initialReport?: AutopsyReport | null;
  demoMode?: boolean;
}

export interface StudioHandle {
  url: string;
  port: number;
  close: () => Promise<void>;
  triggerRun: () => Promise<AutopsyReport | null>;
}

export async function startStudioServer(options: StudioOptions): Promise<StudioHandle> {
  const host = options.host ?? "127.0.0.1";
  const requestedPort = options.port ?? 4177;

  let latestReport: AutopsyReport | null = options.initialReport ?? null;
  let running = false;
  const clients = new Set<http.ServerResponse>();
  let activeDemo: DemoWorkspace | null = null;

  const broadcast = (payload: unknown): void => {
    const data = `data: ${JSON.stringify(payload)}\n\n`;
    for (const res of clients) {
      try {
        res.write(data);
      } catch {
        clients.delete(res);
      }
    }
  };

  const triggerRun = async (): Promise<AutopsyReport | null> => {
    if (running) return latestReport;
    running = true;
    try {
      let runOpts: RunOptions = {
        ...options.runOptions,
        onProgress: (ev: AutopsyProgressEvent) => {
          broadcast(ev);
          options.runOptions.onProgress?.(ev);
        },
      };

      if (options.demoMode) {
        if (!activeDemo) activeDemo = createDemoWorkspace();
        runOpts = {
          ...runOpts,
          rootDir: activeDemo.dir,
          mode: "demo",
        };
      }

      const report = await runAutopsy(runOpts);
      latestReport = report;
      return report;
    } catch (err) {
      broadcast({
        type: "error",
        message: err instanceof Error ? err.message : String(err),
      });
      return null;
    } finally {
      running = false;
    }
  };

  const server = http.createServer((req, res) => {
    const urlPath = (req.url ?? "/").split("?")[0];

    if (req.method === "GET" && urlPath === "/") {
      const html = generateHtmlReport(latestReport, { liveStudio: true });
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(html);
      return;
    }

    if (req.method === "GET" && urlPath === "/api/report") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(latestReport));
      return;
    }

    if (req.method === "GET" && urlPath === "/api/sarif") {
      if (!latestReport) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "No autopsy report generated yet" }));
        return;
      }
      const sarif = generateSarif(latestReport);
      res.writeHead(200, {
        "Content-Type": "application/sarif+json; charset=utf-8",
        "Content-Disposition": 'attachment; filename="testbluff.sarif"',
      });
      res.end(JSON.stringify(sarif, null, 2));
      return;
    }

    if (req.method === "GET" && urlPath === "/api/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      res.write(": connected\n\n");
      clients.add(res);
      if (latestReport) {
        res.write(`data: ${JSON.stringify({ type: "complete", report: latestReport })}\n\n`);
      }
      req.on("close", () => {
        clients.delete(res);
      });
      return;
    }

    if (req.method === "POST" && urlPath === "/api/run") {
      void triggerRun();
      res.writeHead(202, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ accepted: true, running: true }));
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(requestedPort, host, () => resolve());
  });

  const addr = server.address() as AddressInfo;
  const url = `http://${host}:${addr.port}`;

  return {
    url,
    port: addr.port,
    triggerRun,
    close: async () => {
      for (const c of clients) {
        try {
          c.end();
        } catch {
          // ignore
        }
      }
      clients.clear();
      activeDemo?.cleanup();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
