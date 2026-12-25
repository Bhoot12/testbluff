import type { AutopsyReport } from "../types.js";

export function generateMarkdownReport(report: AutopsyReport): string {
  const { summary } = report;
  const icon =
    summary.verdict === "VERIFIED"
      ? "✅"
      : summary.verdict === "SUSPICIOUS"
        ? "⚠️"
        : "🚨";

  const lines: string[] = [];
  lines.push(`## ${icon} TestBluff Autopsy — **${summary.verdict}** (${summary.honestyScore.toFixed(1)}% Honesty)`);
  lines.push("");
  lines.push("| Metric | Value |");
  lines.push("| --- | --- |");
  lines.push(`| **Honesty Score** | **${summary.honestyScore.toFixed(1)}%**${summary.theaterPenalty > 0 ? ` (-${summary.theaterPenalty}% theater penalty)` : ""} |`);
  lines.push(
    `| **Security Guard Proof** | ${
      summary.securityScore === null
        ? "N/A"
        : `**${summary.securityScore.toFixed(1)}%** (${summary.securityKilled}/${summary.securityTotal} caught)`
    } |`
  );
  lines.push(
    `| **Mutants** | ${summary.killed} killed · **${summary.survived} survived** · ${summary.timeout} timeout (of ${summary.totalMutants}) |`
  );
  lines.push(
    `| **AI Test Theater** | ${summary.theaterCount} findings (${summary.theaterCritical} critical, ${summary.theaterHigh} high) |`
  );
  lines.push(
    `| **Duration** | ${(summary.totalDurationMs / 1000).toFixed(2)}s (baseline ${summary.baselineDurationMs}ms) |`
  );
  lines.push("");

  if (report.survivors.length > 0) {
    lines.push(`### Surviving Mutants (${report.survivors.length} bugs missed by green tests)`);
    lines.push("");
    for (const r of report.survivors.slice(0, 15)) {
      const m = r.mutant;
      lines.push(
        `- **\`${m.id}\`** [${m.severity.toUpperCase()}] \`${m.file}:${m.line}\` in \`${m.enclosingSymbol}\` — ${m.description}`
      );
      lines.push("  ```diff");
      lines.push(`  - ${m.originalLine.trim()}`);
      lines.push(`  + ${m.mutatedLine.trim()}`);
      lines.push("  ```");
    }
    if (report.survivors.length > 15) {
      lines.push(`\n_...and ${report.survivors.length - 15} more surviving mutants._`);
    }
    lines.push("");
  }

  if (report.theaterFindings.length > 0) {
    lines.push(`### Test Theater & Diff Sabotage (${report.theaterFindings.length})`);
    lines.push("");
    lines.push("| Rule | Severity | Location | Finding |");
    lines.push("| --- | --- | --- | --- |");
    for (const f of report.theaterFindings.slice(0, 20)) {
      lines.push(
        `| \`${f.ruleId}\` | ${f.severity.toUpperCase()} | \`${f.file}:${f.line}\` | ${f.message.replace(/\|/g, "\\|")} |`
      );
    }
    lines.push("");
  }

  lines.push("<sub>Generated locally by <a href=\"https://github.com/Bhoot12/testbluff\">testbluff</a> — zero cloud, zero API keys.</sub>");
  return lines.join("\n");
}
