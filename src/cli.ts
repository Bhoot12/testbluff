#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDemoWorkspace } from "./core/demo.js";
import { TESTBLUFF_VERSION, runAutopsy } from "./core/engine.js";
import { runAutoSetup, type AgentTarget } from "./core/setup.js";
import { startWatchMode } from "./core/watch.js";
import { startStdioMcpServer } from "./mcp/server.js";
import { generateHtmlReport } from "./reporters/html.js";
import { generateMarkdownReport } from "./reporters/markdown.js";
import { generateSarif } from "./reporters/sarif.js";
import { formatTerminalReport } from "./reporters/terminal.js";
import { startStudioServer } from "./studio/server.js";
import type { AutopsyProgressEvent, AutopsyReport } from "./types.js";

interface ParsedCli {
  command: string;
  positionals: string[];
  runner?: string;
  concurrency?: number;
  maxMutants?: number;
  failUnder?: number;
  htmlPath?: string;
  sarifPath?: string;
  markdownPath?: string;
  jsonPath?: string;
  jsonStdout: boolean;
  noTheater: boolean;
  port: number;
  demo: boolean;
  studio: boolean;
  base?: string;
  quiet: boolean;
  help: boolean;
  version: boolean;
  setupTargets: AgentTarget[];
  setupAll: boolean;
  useNpx: boolean;
  dryRun: boolean;
  uninstall: boolean;
  auditOnly: boolean;
}

function parseArgs(argv: string[]): ParsedCli {
  const out: ParsedCli = {
    command: "run",
    positionals: [],
    jsonStdout: false,
    noTheater: false,
    port: 4177,
    demo: false,
    studio: false,
    quiet: false,
    help: false,
    version: false,
    setupTargets: [],
    setupAll: false,
    useNpx: false,
    dryRun: false,
    uninstall: false,
    auditOnly: false,
  };

  const knownCommands = new Set([
    "run",
    "diff",
    "audit",
    "verify",
    "demo",
    "studio",
    "mcp",
    "setup",
    "watch",
    "init",
    "help",
  ]);

  let i = 0;
  if (argv[0] && !argv[0].startsWith("-") && knownCommands.has(argv[0])) {
    out.command = argv[0];
    i = 1;
  }

  for (; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "-h" || arg === "--help") {
      out.help = true;
    } else if (arg === "-v" || arg === "--version") {
      out.version = true;
    } else if (arg === "--runner" && argv[i + 1]) {
      out.runner = argv[++i];
    } else if ((arg === "-c" || arg === "--concurrency") && argv[i + 1]) {
      out.concurrency = Number.parseInt(argv[++i]!, 10);
    } else if ((arg === "-m" || arg === "--max-mutants") && argv[i + 1]) {
      out.maxMutants = Number.parseInt(argv[++i]!, 10);
    } else if (arg === "--fail-under" && argv[i + 1]) {
      out.failUnder = Number.parseFloat(argv[++i]!);
    } else if (arg === "--html" && argv[i + 1]) {
      out.htmlPath = argv[++i];
    } else if (arg === "--sarif" && argv[i + 1]) {
      out.sarifPath = argv[++i];
    } else if (arg === "--markdown" && argv[i + 1]) {
      out.markdownPath = argv[++i];
    } else if (arg === "--json") {
      const next = argv[i + 1];
      if (next && !next.startsWith("-")) {
        out.jsonPath = argv[++i];
      } else {
        out.jsonStdout = true;
      }
    } else if (arg === "--base" && argv[i + 1]) {
      out.base = argv[++i];
    } else if (arg === "--port" && argv[i + 1]) {
      out.port = Number.parseInt(argv[++i]!, 10);
    } else if (arg === "--no-theater") {
      out.noTheater = true;
    } else if (arg === "--demo") {
      out.demo = true;
    } else if (arg === "--studio") {
      out.studio = true;
    } else if (arg === "-q" || arg === "--quiet") {
      out.quiet = true;
    } else if (arg === "--all") {
      out.setupAll = true;
    } else if (arg === "--codex") {
      out.setupTargets.push("codex");
    } else if (arg === "--claude") {
      out.setupTargets.push("claude");
    } else if (arg === "--cursor") {
      out.setupTargets.push("cursor");
    } else if (arg === "--antigravity") {
      out.setupTargets.push("antigravity");
    } else if (arg === "--hook") {
      out.setupTargets.push("hook");
    } else if (arg === "--npx") {
      out.useNpx = true;
    } else if (arg === "--dry-run") {
      out.dryRun = true;
    } else if (arg === "--uninstall") {
      out.uninstall = true;
    } else if (arg === "--audit-only") {
      out.auditOnly = true;
    } else if (!arg.startsWith("-")) {
      out.positionals.push(arg);
    }
  }

  return out;
}

function printHelp(): void {
  console.log(`
TESTBLUFF v${TESTBLUFF_VERSION} — Your tests are green. Call their bluff.

USAGE
  testbluff <command> [targets...] [options]

COMMANDS
  run [targets...]       Run sandboxed mutation autopsy + static test-theater audit
  diff [baseRef]         Mutate ONLY changed lines in git diff + detect diff sabotage
  audit [targets...]     Fast (<100ms) static AI test-theater & diff-sabotage scan
  verify <mutantId>      Re-run a single surviving mutant ID to prove your fix killed it
  demo                   Run live autopsy on built-in Payment & RBAC Auth demo project
  studio [targets...]    Launch live interactive Local Web Studio (SSE real-time UI)
  setup [flags]          One-command auto-link into Codex, Claude Code, Cursor, Antigravity & Git hooks
  watch [targets...]     Auto-audit & diff-mutate automatically whenever files are saved
  mcp                    Start native STDIO MCP server (Codex CLI / Claude Code / Cursor)
  init                   Print manual Codex CLI, Claude Code, Cursor, and CI snippets

OPTIONS
  --runner <cmd>         Override auto-detected test runner command
  -c, --concurrency <n>  Number of parallel isolated shadow sandboxes (default: 4)
  -m, --max-mutants <n>  Maximum prioritized mutants to inject (default: 60)
  --fail-under <score>   Exit code 1 if Honesty Score falls below <score> (0-100)
  --base <ref>           Git base ref for diff mode (e.g. origin/main)
  --html <path>          Write self-contained interactive HTML Autopsy Report
  --sarif <path>         Write SARIF 2.1.0 report (GitHub Code Scanning / Codex Security)
  --markdown <path>      Write GitHub PR Markdown summary
  --json [path]          Print JSON to stdout or write JSON report to <path>
  --no-theater           Skip static test-theater audit
  --port <n>             Port for live Web Studio (default: 4177)
  --demo                 Run studio against the built-in Payment & Auth demo
  --all                  (setup) Wire Codex, Claude Code, Cursor, Antigravity, and Git pre-commit hook
  --codex / --claude / --cursor / --antigravity / --hook   (setup) Target specific integrations
  --npx                  (setup) Reference \`npx -y testbluff mcp\` instead of local CLI path
  --dry-run              (setup) Preview config edits without modifying any files
  --uninstall            (setup) Cleanly remove TestBluff configs & git hook
  --audit-only           (watch) Run fast <200ms static test-theater checks only on file save
  -q, --quiet            Suppress live progress stderr output
  -v, --version          Show version
  -h, --help             Show this help

EXAMPLES
  testbluff setup --all --dry-run
  testbluff setup --codex --claude --antigravity --hook
  testbluff watch src/
  testbluff demo --html autopsy.html
  testbluff studio --demo
  testbluff diff origin/main --fail-under 80 --sarif testbluff.sarif
`);
}

function printInitSnippets(): void {
  console.log(`
=== 1. OpenAI Codex CLI (~/.codex/config.toml) ===
Run:
  codex mcp add testbluff -- npx -y testbluff mcp

Or add to ~/.codex/config.toml:
[mcp_servers.testbluff]
command = "npx"
args = ["-y", "testbluff", "mcp"]

=== 2. Claude Code / Cursor (.mcp.json) ===
{
  "mcpServers": {
    "testbluff": {
      "command": "npx",
      "args": ["-y", "testbluff", "mcp"]
    }
  }
}

=== 3. GitHub Actions (.github/workflows/testbluff.yml) ===
name: TestBluff Honesty Gate
on: [pull_request]
jobs:
  honesty:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: Bhoot12/testbluff@main
        with:
          fail-under: "75"
          sarif-file: "testbluff.sarif"
`);
}

function writeOutputs(report: AutopsyReport, parsed: ParsedCli): void {
  if (parsed.htmlPath) {
    const abs = path.resolve(parsed.htmlPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, generateHtmlReport(report), "utf8");
    if (!parsed.quiet && !parsed.jsonStdout) {
      console.error(`  HTML Autopsy Report written -> ${abs}`);
    }
  }
  if (parsed.sarifPath) {
    const abs = path.resolve(parsed.sarifPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, JSON.stringify(generateSarif(report), null, 2), "utf8");
    if (!parsed.quiet && !parsed.jsonStdout) {
      console.error(`  SARIF 2.1.0 written -> ${abs}`);
    }
  }
  if (parsed.markdownPath) {
    const abs = path.resolve(parsed.markdownPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, generateMarkdownReport(report), "utf8");
    if (!parsed.quiet && !parsed.jsonStdout) {
      console.error(`  Markdown summary written -> ${abs}`);
    }
  }
  if (parsed.jsonPath) {
    const abs = path.resolve(parsed.jsonPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, JSON.stringify(report, null, 2), "utf8");
    if (!parsed.quiet && !parsed.jsonStdout) {
      console.error(`  JSON report written -> ${abs}`);
    }
  }

  if (parsed.jsonStdout) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatTerminalReport(report));
  }
}

function makeProgressLogger(quiet: boolean): ((ev: AutopsyProgressEvent) => void) | undefined {
  if (quiet) return undefined;
  return (ev) => {
    if (ev.type === "stage") {
      process.stderr.write(`  [${ev.stage}] ${ev.message}\n`);
    } else if (ev.type === "baseline_done") {
      process.stderr.write(
        `  [baseline] ${ev.passed ? "PASSED" : "FAILED"} in ${ev.durationMs}ms\n`
      );
    } else if (ev.type === "mutant_done") {
      const sym = ev.result.status === "survived" ? "SURVIVED!" : ev.result.status.toUpperCase();
      process.stderr.write(
        `  [${ev.index}/${ev.total}] ${sym.padEnd(9)} ${ev.result.mutant.id} ${ev.result.mutant.file}:${ev.result.mutant.line} (${ev.result.mutant.operator})\n`
      );
    }
  };
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));

  if (parsed.version) {
    console.log(TESTBLUFF_VERSION);
    return;
  }
  if (parsed.help || parsed.command === "help") {
    printHelp();
    return;
  }
  if (parsed.command === "init") {
    printInitSnippets();
    return;
  }
  if (parsed.command === "mcp") {
    startStdioMcpServer();
    return;
  }

  if (parsed.command === "setup") {
    const cliFile = fileURLToPath(import.meta.url);
    const pkgRoot = path.resolve(path.dirname(cliFile), "..");
    const skillSourcePath = path.join(pkgRoot, "skills", "testbluff", "SKILL.md");
    const explicitTargets: AgentTarget[] | undefined = parsed.setupAll
      ? ["codex", "claude", "cursor", "antigravity", "hook"]
      : parsed.setupTargets.length > 0
        ? [...new Set(parsed.setupTargets)]
        : undefined;

    const summary = runAutoSetup({
      projectRoot: process.cwd(),
      cliPath: cliFile,
      skillSourcePath,
      targets: explicitTargets,
      useNpx: parsed.useNpx,
      dryRun: parsed.dryRun,
      uninstall: parsed.uninstall,
    });

    if (parsed.jsonStdout) {
      console.log(JSON.stringify(summary, null, 2));
      return;
    }

    const heading = summary.uninstall
      ? "TESTBLUFF UNINSTALL"
      : summary.dryRun
        ? "TESTBLUFF SETUP (DRY RUN — no files modified)"
        : "TESTBLUFF AUTO-SETUP COMPLETE";
    console.log(`\n  ${heading}`);
    console.log("  " + "─".repeat(68));
    for (const r of summary.results) {
      console.log(`  [${r.action.toUpperCase().padEnd(9)}] (${r.target.padEnd(11)}) ${r.file}`);
      console.log(`              ${r.detail}`);
    }
    console.log("  " + "─".repeat(68));
    if (!summary.dryRun && !summary.uninstall) {
      console.log("  Restart Codex / Claude Code / Cursor / Antigravity to activate TestBluff MCP.\n");
    }
    return;
  }

  if (parsed.command === "watch") {
    console.log(`\n  TESTBLUFF WATCH v${TESTBLUFF_VERSION} — monitoring ${process.cwd()}`);
    console.log(`  Mode: ${parsed.auditOnly ? "Fast static test-theater audit on every save" : "Auto-audit tests + mutate changed source files on save"}`);
    console.log("  Press Ctrl+C to stop.\n");

    const handle = startWatchMode({
      rootDir: process.cwd(),
      targets: parsed.positionals.length > 0 ? parsed.positionals : undefined,
      runnerCommand: parsed.runner,
      concurrency: parsed.concurrency ?? 2,
      maxMutants: parsed.maxMutants ?? 16,
      auditOnly: parsed.auditOnly,
      onReport: (report, changedFile) => {
        console.log(`\n  [watch] Triggered by ${changedFile} (${report.mode})`);
        console.log(formatTerminalReport(report, 6));
      },
      onError: (err, changedFile) => {
        console.error(`\n  [watch] ${changedFile}: ${err.message}`);
      },
    });

    process.on("SIGINT", () => {
      handle.close();
      process.exit(0);
    });
    await new Promise(() => {});
  }

  const onProgress = makeProgressLogger(parsed.quiet || parsed.jsonStdout);

  if (parsed.command === "studio") {
    const handle = await startStudioServer({
      port: parsed.port,
      demoMode: parsed.demo,
      runOptions: {
        rootDir: process.cwd(),
        targets: parsed.positionals.length > 0 ? parsed.positionals : undefined,
        runnerCommand: parsed.runner,
        concurrency: parsed.concurrency,
        maxMutants: parsed.maxMutants ?? 40,
        includeTheater: !parsed.noTheater,
      },
    });
    console.log(`\n  TESTBLUFF Autopsy Studio live at: ${handle.url}`);
    console.log(`  Mode: ${parsed.demo ? "Built-in Payment & RBAC Auth Demo" : process.cwd()}`);
    console.log(`  Press Ctrl+C to stop.\n`);
    void handle.triggerRun();
    return;
  }

  if (parsed.command === "demo") {
    const demo = createDemoWorkspace();
    try {
      const report = await runAutopsy({
        rootDir: demo.dir,
        mode: "demo",
        concurrency: parsed.concurrency,
        maxMutants: parsed.maxMutants ?? 28,
        onProgress,
      });
      writeOutputs(report, parsed);

      if (parsed.studio) {
        const handle = await startStudioServer({
          port: parsed.port,
          demoMode: true,
          initialReport: report,
          runOptions: { rootDir: demo.dir, maxMutants: parsed.maxMutants ?? 28 },
        });
        console.log(`\n  Studio opened at ${handle.url} (Ctrl+C to exit)\n`);
        await new Promise(() => {});
      }
    } finally {
      demo.cleanup();
    }
    return;
  }

  if (parsed.command === "verify") {
    const mutantId = parsed.positionals[0];
    if (!mutantId) {
      console.error("Error: `testbluff verify` requires a mutant ID (e.g. testbluff verify M-a1b2c3d4).");
      process.exitCode = 2;
      return;
    }
    const report = await runAutopsy({
      rootDir: process.cwd(),
      targets: parsed.positionals.slice(1),
      runnerCommand: parsed.runner,
      mutantIds: new Set([mutantId]),
      includeTheater: false,
      onProgress,
    });
    writeOutputs(report, parsed);
    const survived = report.survivors.length > 0;
    if (survived) process.exitCode = 1;
    return;
  }

  const mode =
    parsed.command === "audit"
      ? "audit"
      : parsed.command === "diff"
        ? "diff"
        : "run";

  const diffBase =
    mode === "diff"
      ? (parsed.base ?? parsed.positionals[0] ?? "HEAD")
      : parsed.base;
  const targets =
    mode === "diff"
      ? (parsed.base ? parsed.positionals : parsed.positionals.slice(1))
      : parsed.positionals;

  const report = await runAutopsy({
    rootDir: process.cwd(),
    targets: targets.length > 0 ? targets : undefined,
    diffBase,
    mode,
    runnerCommand: parsed.runner,
    concurrency: parsed.concurrency,
    maxMutants: parsed.maxMutants,
    includeTheater: !parsed.noTheater,
    onProgress,
  });

  writeOutputs(report, parsed);

  if (parsed.failUnder !== undefined && report.summary.honestyScore < parsed.failUnder) {
    if (!parsed.jsonStdout) {
      console.error(
        `Honesty Gate FAILED: ${report.summary.honestyScore.toFixed(1)}% < required ${parsed.failUnder}%.`
      );
    }
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`\nTESTBLUFF ERROR: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
