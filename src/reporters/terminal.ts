import type { AutopsyReport, MutantSeverity, TheaterSeverity } from "../types.js";

const useColor = (): boolean =>
  !process.env["NO_COLOR"] && (Boolean(process.stdout.isTTY) || process.env["FORCE_COLOR"] === "1");

const c = {
  reset: (s: string) => (useColor() ? `\x1b[0m${s}\x1b[0m` : s),
  bold: (s: string) => (useColor() ? `\x1b[1m${s}\x1b[0m` : s),
  dim: (s: string) => (useColor() ? `\x1b[2m${s}\x1b[0m` : s),
  red: (s: string) => (useColor() ? `\x1b[31m${s}\x1b[0m` : s),
  brightRed: (s: string) => (useColor() ? `\x1b[91m${s}\x1b[0m` : s),
  green: (s: string) => (useColor() ? `\x1b[32m${s}\x1b[0m` : s),
  brightGreen: (s: string) => (useColor() ? `\x1b[92m${s}\x1b[0m` : s),
  yellow: (s: string) => (useColor() ? `\x1b[33m${s}\x1b[0m` : s),
  cyan: (s: string) => (useColor() ? `\x1b[36m${s}\x1b[0m` : s),
  magenta: (s: string) => (useColor() ? `\x1b[35m${s}\x1b[0m` : s),
  bgRed: (s: string) => (useColor() ? `\x1b[41m\x1b[97m${s}\x1b[0m` : `[${s}]`),
  bgGreen: (s: string) => (useColor() ? `\x1b[42m\x1b[30m${s}\x1b[0m` : `[${s}]`),
  bgYellow: (s: string) => (useColor() ? `\x1b[43m\x1b[30m${s}\x1b[0m` : `[${s}]`),
};

function renderBar(pct: number, width = 28): string {
  const clamped = Math.max(0, Math.min(100, pct));
  const filled = Math.round((clamped / 100) * width);
  const empty = width - filled;
  const bar = `${"█".repeat(filled)}${"░".repeat(empty)}`;
  if (clamped >= 85) return c.brightGreen(bar);
  if (clamped >= 65) return c.yellow(bar);
  return c.brightRed(bar);
}

function severityTag(sev: MutantSeverity | TheaterSeverity): string {
  if (sev === "critical") return c.bgRed(" CRITICAL ");
  if (sev === "high") return c.brightRed("HIGH    ");
  if (sev === "medium") return c.yellow("MEDIUM  ");
  return c.dim("LOW     ");
}

function verdictBadge(verdict: AutopsyReport["summary"]["verdict"]): string {
  if (verdict === "VERIFIED") return c.bgGreen(" VERIFIED HONEST ");
  if (verdict === "SUSPICIOUS") return c.bgYellow(" SUSPICIOUS ");
  return c.bgRed(" BLUFF EXPOSED ");
}

export function formatTerminalReport(report: AutopsyReport, maxSurvivors = 12): string {
  const { summary } = report;
  const lines: string[] = [];

  lines.push("");
  lines.push(
    `${c.bold(c.cyan("TESTBLUFF"))} ${c.dim(`v${report.version}`)}  ${verdictBadge(summary.verdict)}`
  );
  lines.push(c.dim("─".repeat(72)));

  // Honesty & Security Gauges
  const scoreStr = `${summary.honestyScore.toFixed(1)}%`;
  lines.push(
    `  ${c.bold("Honesty Score ")} ${renderBar(summary.honestyScore)} ${c.bold(scoreStr)}${
      summary.theaterPenalty > 0 ? c.dim(` (-${summary.theaterPenalty}% theater penalty)`) : ""
    }`
  );

  if (summary.securityScore !== null) {
    const secStr = `${summary.securityScore.toFixed(1)}%`;
    lines.push(
      `  ${c.bold("Security Proof")} ${renderBar(summary.securityScore)} ${c.bold(secStr)} ${c.dim(
        `(${summary.securityKilled}/${summary.securityTotal} security guards caught)`
      )}`
    );
  }

  lines.push("");

  // Key stats line
  const stats = [
    `${c.bold(String(summary.totalMutants))} mutants`,
    `${c.brightGreen(String(summary.killed))} killed`,
    `${summary.survived > 0 ? c.brightRed(String(summary.survived)) : c.green("0")} survived`,
    `${c.yellow(String(summary.timeout))} timeout`,
    `${summary.theaterCount > 0 ? c.brightRed(String(summary.theaterCount)) : c.green("0")} test-theater`,
    `${c.dim(`${(summary.totalDurationMs / 1000).toFixed(2)}s`)}`,
  ];
  lines.push(`  ${stats.join(c.dim("  |  "))}`);

  if (report.runner) {
    lines.push(
      `  ${c.dim(`Runner: ${report.runner.command} (${report.runner.detectedFrom}, baseline ${summary.baselineDurationMs}ms)`)}`
    );
  }

  // Per-file breakdown
  if (report.files.length > 0) {
    lines.push("");
    lines.push(c.bold("  FILE HONESTY BREAKDOWN"));
    lines.push(c.dim("  " + "─".repeat(70)));
    for (const fa of report.files) {
      const scoreColor =
        fa.honestyScore >= 85
          ? c.brightGreen
          : fa.honestyScore >= 65
            ? c.yellow
            : c.brightRed;
      const secText =
        fa.securityScore !== null ? `  sec:${fa.securityScore.toFixed(0)}%` : "";
      lines.push(
        `  ${scoreColor(fa.honestyScore.toFixed(1).padStart(5) + "%")}  ${c.bold(
          fa.file.padEnd(34)
        )} ${c.green(`${fa.killed}K`)} ${
          fa.survived > 0 ? c.brightRed(`${fa.survived}S`) : c.dim("0S")
        }${c.dim(secText)}`
      );
    }
  }

  // Surviving mutants
  if (report.survivors.length > 0) {
    lines.push("");
    lines.push(
      c.bold(
        `  SURVIVING MUTANTS — BUGS YOUR GREEN TESTS MISSED (${report.survivors.length})`
      )
    );
    lines.push(c.dim("  " + "─".repeat(70)));

    const shown = report.survivors.slice(0, maxSurvivors);
    for (const res of shown) {
      const m = res.mutant;
      lines.push(
        `  ${severityTag(m.severity)} ${c.bold(m.id)} ${c.cyan(`${m.file}:${m.line}`)} ${c.dim(
          `in ${m.enclosingSymbol} [${m.operator}]`
        )}`
      );
      lines.push(`    ${c.dim(m.description)}`);
      lines.push(`    ${c.red("- " + m.originalLine.trim())}`);
      lines.push(`    ${c.green("+ " + m.mutatedLine.trim())}`);
      if (res.suggestion) {
        lines.push(`    ${c.dim("Why it survived:")} ${res.suggestion.explanation}`);
      }
      lines.push("");
    }

    if (report.survivors.length > shown.length) {
      lines.push(
        c.dim(`  ... and ${report.survivors.length - shown.length} more survivors (use --html or --json to inspect all)`)
      );
      lines.push("");
    }
  } else if (report.mode !== "audit") {
    lines.push("");
    lines.push(
      `  ${c.brightGreen("✓")} ${c.bold("Zero surviving mutants!")} Every injected bug was caught by your test suite.`
    );
    lines.push("");
  }

  // Static Test-Theater findings
  if (report.theaterFindings.length > 0) {
    lines.push(
      c.bold(`  AI TEST THEATER & DIFF SABOTAGE (${report.theaterFindings.length})`)
    );
    lines.push(c.dim("  " + "─".repeat(70)));
    for (const f of report.theaterFindings.slice(0, 15)) {
      lines.push(
        `  ${severityTag(f.severity)} ${c.bold(f.ruleId)} ${c.cyan(`${f.file}:${f.line}`)} ${c.bold(
          f.ruleName
        )}`
      );
      lines.push(`    ${f.message}`);
      lines.push(`    ${c.dim("> " + f.snippet)}`);
      lines.push(`    ${c.dim("Fix:")} ${f.remediation}`);
      lines.push("");
    }
    if (report.theaterFindings.length > 15) {
      lines.push(
        c.dim(`  ... and ${report.theaterFindings.length - 15} more theater findings.`)
      );
      lines.push("");
    }
  }

  lines.push(c.dim("─".repeat(72)));
  return lines.join("\n");
}
