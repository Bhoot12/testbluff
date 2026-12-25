import fs from "node:fs";
import path from "node:path";
import { createDemoWorkspace } from "../core/demo.js";
import { TESTBLUFF_VERSION, runAutopsy } from "../core/engine.js";
import { generateHtmlReport } from "../reporters/html.js";
import { generateMarkdownReport } from "../reporters/markdown.js";
import { generateSarif } from "../reporters/sarif.js";
import type { AutopsyReport } from "../types.js";

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export const MCP_TOOLS = [
  {
    name: "testbluff_audit_theater",
    description:
      "Fast (<100ms) static scan of test files and git diff for AI test theater (zero-assertion tests, tautologies, swallowed catches, mock-mirroring, skipped tests, deleted/weakened assertions, CI bypasses).",
    inputSchema: {
      type: "object",
      properties: {
        root_dir: { type: "string", description: "Repository root directory (defaults to cwd)." },
        diff_base: { type: "string", description: "Optional git ref (e.g. origin/main) to inspect diff sabotage." },
      },
    },
  },
  {
    name: "testbluff_run_autopsy",
    description:
      "Injects real semantic & security-guard mutations into an isolated shadow copy of the repo (never modifies working tree), runs the real test suite in parallel, and exposes surviving bugs + Honesty Score.",
    inputSchema: {
      type: "object",
      properties: {
        root_dir: { type: "string", description: "Repository root directory (defaults to cwd)." },
        targets: {
          type: "array",
          items: { type: "string" },
          description: "Optional list of source files or directories to mutate.",
        },
        diff_base: {
          type: "string",
          description: "Optional git base ref (e.g. HEAD~1 or main) to mutate ONLY changed lines.",
        },
        runner: { type: "string", description: "Optional custom test runner command." },
        max_mutants: { type: "number", description: "Maximum mutants to evaluate (default 40)." },
        concurrency: { type: "number", description: "Parallel sandbox workers (default 4)." },
      },
    },
  },
  {
    name: "testbluff_get_survivors",
    description:
      "Returns detailed surviving mutants from the most recent autopsy (with diffs, severity, and ready-to-write regression test skeletons) so a coding agent can kill them.",
    inputSchema: {
      type: "object",
      properties: {
        severity: {
          type: "string",
          enum: ["all", "critical", "high", "medium", "low"],
          description: "Filter survivors by severity (default all).",
        },
        limit: { type: "number", description: "Maximum survivors to return (default 15)." },
      },
    },
  },
  {
    name: "testbluff_verify_kill",
    description:
      "Re-runs ONLY a specific surviving mutant ID in an isolated sandbox after you add a regression test, proving in <1s whether the mutant is now KILLED.",
    inputSchema: {
      type: "object",
      required: ["mutant_id"],
      properties: {
        mutant_id: { type: "string", description: "Exact mutant ID (e.g. M-a1b2c3d4)." },
        root_dir: { type: "string", description: "Repository root directory (defaults to cwd)." },
        targets: {
          type: "array",
          items: { type: "string" },
          description: "Optional target source file(s) containing the mutant.",
        },
        runner: { type: "string", description: "Optional test runner command." },
      },
    },
  },
  {
    name: "testbluff_generate_report",
    description:
      "Exports the latest autopsy report to interactive single-file HTML, SARIF 2.1.0 (for GitHub Code Scanning), Markdown PR summary, or JSON.",
    inputSchema: {
      type: "object",
      required: ["format", "output_path"],
      properties: {
        format: { type: "string", enum: ["html", "sarif", "markdown", "json"] },
        output_path: { type: "string", description: "File path to write the generated report." },
      },
    },
  },
  {
    name: "testbluff_run_demo",
    description:
      "Runs a live mutation autopsy against TestBluff's built-in Payment & RBAC Auth demo project (100% passing tests hiding critical security & boundary bugs). Zero external dependencies.",
    inputSchema: {
      type: "object",
      properties: {
        max_mutants: { type: "number", description: "Maximum demo mutants to evaluate (default 24)." },
      },
    },
  },
];

export class TestBluffMcpServer {
  private lastReport: AutopsyReport | null = null;

  async handleRequest(req: JsonRpcRequest): Promise<JsonRpcResponse | null> {
    // Notifications have no id and expect no response
    if (req.id === undefined) {
      return null;
    }

    const id = req.id;

    try {
      if (req.method === "initialize") {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: "2024-11-05",
            capabilities: {
              tools: {},
            },
            serverInfo: {
              name: "testbluff",
              version: TESTBLUFF_VERSION,
            },
          },
        };
      }

      if (req.method === "ping") {
        return { jsonrpc: "2.0", id, result: {} };
      }

      if (req.method === "tools/list") {
        return {
          jsonrpc: "2.0",
          id,
          result: { tools: MCP_TOOLS },
        };
      }

      if (req.method === "tools/call") {
        const params = req.params ?? {};
        const name = String(params["name"] ?? "");
        const args = (params["arguments"] as Record<string, unknown> | undefined) ?? {};
        const toolResult = await this.executeTool(name, args);
        return {
          jsonrpc: "2.0",
          id,
          result: toolResult,
        };
      }

      return {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32601,
          message: `Method not found: ${req.method}`,
        },
      };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [
            {
              type: "text",
              text: `TestBluff error: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        },
      };
    }
  }

  private async executeTool(
    name: string,
    args: Record<string, unknown>
  ): Promise<{ content: Array<{ type: "text"; text: string }>; isError?: boolean }> {
    const cwd = typeof args["root_dir"] === "string" ? args["root_dir"] : process.cwd();

    if (name === "testbluff_audit_theater") {
      const report = await runAutopsy({
        rootDir: cwd,
        mode: "audit",
        diffBase: typeof args["diff_base"] === "string" ? args["diff_base"] : undefined,
      });
      this.lastReport = report;
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                verdict: report.summary.verdict,
                honestyScore: report.summary.honestyScore,
                testFilesAudited: report.summary.testFilesAudited,
                theaterCount: report.summary.theaterCount,
                findings: report.theaterFindings,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    if (name === "testbluff_run_autopsy") {
      const targets = Array.isArray(args["targets"])
        ? args["targets"].map(String)
        : undefined;
      const diffBase = typeof args["diff_base"] === "string" ? args["diff_base"] : undefined;
      const report = await runAutopsy({
        rootDir: cwd,
        targets,
        diffBase,
        mode: diffBase ? "diff" : "run",
        runnerCommand: typeof args["runner"] === "string" ? args["runner"] : undefined,
        maxMutants: typeof args["max_mutants"] === "number" ? args["max_mutants"] : 40,
        concurrency: typeof args["concurrency"] === "number" ? args["concurrency"] : undefined,
      });
      this.lastReport = report;

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                summary: report.summary,
                runner: report.runner,
                survivors: report.survivors.slice(0, 15).map((s) => ({
                  id: s.mutant.id,
                  severity: s.mutant.severity,
                  category: s.mutant.category,
                  operator: s.mutant.operator,
                  location: `${s.mutant.file}:${s.mutant.line}`,
                  symbol: s.mutant.enclosingSymbol,
                  originalLine: s.mutant.originalLine.trim(),
                  mutatedLine: s.mutant.mutatedLine.trim(),
                  whyItSurvived: s.suggestion?.explanation ?? s.mutant.description,
                  targetTestFile: s.suggestion?.targetTestFile,
                })),
                theaterFindings: report.theaterFindings.slice(0, 10),
              },
              null,
              2
            ),
          },
        ],
      };
    }

    if (name === "testbluff_get_survivors") {
      if (!this.lastReport) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: "No autopsy has been run yet in this session. Call `testbluff_run_autopsy` or `testbluff_run_demo` first.",
            },
          ],
        };
      }
      const sev = typeof args["severity"] === "string" ? args["severity"] : "all";
      const limit = typeof args["limit"] === "number" ? args["limit"] : 15;
      const filtered = this.lastReport.survivors
        .filter((s) => sev === "all" || s.mutant.severity === sev)
        .slice(0, limit);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                totalSurvivors: this.lastReport.survivors.length,
                returned: filtered.length,
                survivors: filtered.map((s) => ({
                  id: s.mutant.id,
                  severity: s.mutant.severity,
                  file: s.mutant.file,
                  line: s.mutant.line,
                  symbol: s.mutant.enclosingSymbol,
                  operator: s.mutant.operator,
                  diff: `- ${s.mutant.originalLine.trim()}\n+ ${s.mutant.mutatedLine.trim()}`,
                  suggestion: s.suggestion,
                })),
              },
              null,
              2
            ),
          },
        ],
      };
    }

    if (name === "testbluff_verify_kill") {
      const mutantId = typeof args["mutant_id"] === "string" ? args["mutant_id"].trim() : "";
      if (!mutantId) {
        return {
          isError: true,
          content: [{ type: "text", text: "Missing required argument: mutant_id" }],
        };
      }
      const targets = Array.isArray(args["targets"])
        ? args["targets"].map(String)
        : undefined;
      const report = await runAutopsy({
        rootDir: cwd,
        targets,
        runnerCommand: typeof args["runner"] === "string" ? args["runner"] : undefined,
        mutantIds: new Set([mutantId]),
        includeTheater: false,
      });

      const found = report.files.flatMap((f) => f.results).find((r) => r.mutant.id === mutantId);
      if (!found) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Mutant ID "${mutantId}" was not found in the specified files. The source line may have changed; run testbluff_run_autopsy again.`,
            },
          ],
        };
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                mutantId,
                killed: found.status === "killed" || found.status === "timeout",
                status: found.status,
                durationMs: found.durationMs,
                location: `${found.mutant.file}:${found.mutant.line}`,
                suggestion: found.status === "survived" ? found.suggestion : undefined,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    if (name === "testbluff_generate_report") {
      if (!this.lastReport) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: "No autopsy report is cached yet. Run `testbluff_run_autopsy` or `testbluff_run_demo` first.",
            },
          ],
        };
      }
      const format = String(args["format"] ?? "html");
      const outPath = path.resolve(String(args["output_path"] ?? "testbluff-report.html"));
      fs.mkdirSync(path.dirname(outPath), { recursive: true });

      let content: string;
      if (format === "html") content = generateHtmlReport(this.lastReport);
      else if (format === "sarif") content = JSON.stringify(generateSarif(this.lastReport), null, 2);
      else if (format === "markdown") content = generateMarkdownReport(this.lastReport);
      else content = JSON.stringify(this.lastReport, null, 2);

      fs.writeFileSync(outPath, content, "utf8");
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ written: outPath, format, bytes: Buffer.byteLength(content, "utf8") }),
          },
        ],
      };
    }

    if (name === "testbluff_run_demo") {
      const demo = createDemoWorkspace();
      try {
        const report = await runAutopsy({
          rootDir: demo.dir,
          mode: "demo",
          maxMutants: typeof args["max_mutants"] === "number" ? args["max_mutants"] : 24,
        });
        this.lastReport = report;
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  summary: report.summary,
                  topSurvivors: report.survivors.slice(0, 8).map((s) => ({
                    id: s.mutant.id,
                    severity: s.mutant.severity,
                    location: `${s.mutant.file}:${s.mutant.line}`,
                    diff: `- ${s.mutant.originalLine.trim()}\n+ ${s.mutant.mutatedLine.trim()}`,
                    explanation: s.suggestion?.explanation,
                  })),
                  theaterFindings: report.theaterFindings,
                },
                null,
                2
              ),
            },
          ],
        };
      } finally {
        demo.cleanup();
      }
    }

    return {
      isError: true,
      content: [{ type: "text", text: `Unknown tool: ${name}` }],
    };
  }
}

export function startStdioMcpServer(): void {
  const server = new TestBluffMcpServer();
  let buffer = "";

  const send = (msg: JsonRpcResponse, useContentLength: boolean): void => {
    const json = JSON.stringify(msg);
    if (useContentLength) {
      const len = Buffer.byteLength(json, "utf8");
      process.stdout.write(`Content-Length: ${len}\r\n\r\n${json}`);
    } else {
      process.stdout.write(`${json}\n`);
    }
  };

  const processLine = async (raw: string, framed: boolean): Promise<void> => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    let parsed: JsonRpcRequest;
    try {
      parsed = JSON.parse(trimmed) as JsonRpcRequest;
    } catch {
      send(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error: invalid JSON" },
        },
        framed
      );
      return;
    }
    const resp = await server.handleRequest(parsed);
    if (resp) send(resp, framed);
  };

  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk: string) => {
    buffer += chunk;

    while (true) {
      // Check for Content-Length LSP-style header framing
      if (buffer.startsWith("Content-Length:")) {
        const headerEnd = buffer.indexOf("\r\n\r\n");
        if (headerEnd === -1) break;
        const header = buffer.slice(0, headerEnd);
        const m = header.match(/Content-Length:\s*(\d+)/i);
        const bodyLen = m?.[1] ? Number.parseInt(m[1], 10) : 0;
        const totalNeeded = headerEnd + 4 + bodyLen;
        if (Buffer.byteLength(buffer, "utf8") < totalNeeded) break;
        const body = buffer.slice(headerEnd + 4, totalNeeded);
        buffer = buffer.slice(totalNeeded);
        void processLine(body, true);
        continue;
      }

      // Standard newline-delimited JSON-RPC
      const nl = buffer.indexOf("\n");
      if (nl === -1) break;
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      void processLine(line, false);
    }
  });
}
