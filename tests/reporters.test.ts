import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generateHtmlReport } from "../src/reporters/html.js";
import { generateMarkdownReport } from "../src/reporters/markdown.js";
import { generateSarif } from "../src/reporters/sarif.js";
import { formatTerminalReport } from "../src/reporters/terminal.js";
import type { AutopsyReport } from "../src/types.js";

function makeSampleReport(): AutopsyReport {
  return {
    version: "0.1.0",
    generatedAt: "2026-12-25T12:00:00.000Z",
    rootDir: "/repo/sample",
    mode: "run",
    runner: { name: "node:test", command: "node --test", detectedFrom: "package.json", language: "js" },
    summary: {
      honestyScore: 40,
      securityScore: 0,
      theaterPenalty: 10,
      verdict: "BLUFFING",
      totalMutants: 2,
      killed: 1,
      survived: 1,
      timeout: 0,
      errors: 0,
      securityTotal: 1,
      securityKilled: 0,
      securitySurvived: 1,
      theaterCount: 1,
      theaterCritical: 1,
      theaterHigh: 0,
      theaterMedium: 0,
      baselineDurationMs: 120,
      totalDurationMs: 450,
      filesAnalyzed: 1,
      testFilesAudited: 1,
    },
    files: [
      {
        file: "src/auth.js",
        language: "javascript",
        sourceLines: [
          `export function check(u) {`,
          `  if (!u.isAdmin) throw new Error("</script><img onerror=alert(1)>");`,
          `  return true;`,
          `}`,
        ],
        totalMutants: 2,
        killed: 1,
        survived: 1,
        timeout: 0,
        errors: 0,
        honestyScore: 50,
        securityScore: 0,
        results: [
          {
            mutant: {
              id: "M-deadbeef",
              file: "src/auth.js",
              language: "javascript",
              line: 2,
              column: 7,
              endColumn: 17,
              operator: "SEC_GUARD_BYPASS",
              category: "security",
              severity: "critical",
              enclosingSymbol: "check",
              originalLine: `  if (!u.isAdmin) throw new Error("</script><img onerror=alert(1)>");`,
              mutatedLine: `  if (false) throw new Error("</script><img onerror=alert(1)>");`,
              originalSlice: "!u.isAdmin",
              mutatedSlice: "false",
              description: "Bypassed security guard",
              securityContext: "isAdmin",
            },
            status: "survived",
            durationMs: 95,
            exitCode: 0,
            suggestion: {
              mutantId: "M-deadbeef",
              title: "Kill M-deadbeef",
              explanation: "Non-admin access was not tested.",
              targetTestFile: "tests/auth.test.js",
              code: `assert.throws(() => check({ isAdmin: false }));`,
            },
          },
        ],
      },
    ],
    theaterFindings: [
      {
        id: "TH-002-abc12345",
        ruleId: "TH-002",
        ruleName: "Tautological Assertion",
        severity: "critical",
        file: "tests/auth.test.js",
        line: 5,
        message: "Assertion always passes",
        snippet: "expect(true).toBe(true);",
        remediation: "Assert actual behavior.",
      },
    ],
    survivors: [],
  };
}

describe("reporters (SARIF 2.1.0, HTML, Markdown, Terminal)", () => {
  it("generates spec-compliant SARIF 2.1.0 with CWE tags for security survivors and theater findings", () => {
    const report = makeSampleReport();
    report.survivors = [report.files[0]!.results[0]!];

    const sarif = generateSarif(report);
    assert.strictEqual(sarif.version, "2.1.0");
    assert.strictEqual(sarif.runs.length, 1);
    assert.strictEqual(sarif.runs[0]!.tool.driver.name, "testbluff");
    assert.strictEqual(sarif.runs[0]!.results.length, 2);

    const secRule = sarif.runs[0]!.tool.driver.rules.find((r) => r.id === "testbluff/SEC_GUARD_BYPASS");
    assert.ok(secRule);
    assert.strictEqual(secRule!.properties.tags.includes("external/cwe/cwe-693"), true);
  });

  it("safely escapes embedded </script> tags in single-file HTML report", () => {
    const report = makeSampleReport();
    report.survivors = [report.files[0]!.results[0]!];

    const html = generateHtmlReport(report);
    assert.ok(html.startsWith("<!DOCTYPE html>"));
    assert.strictEqual(html.includes('"</script><img'), false, "raw </script> must be escaped");
    assert.strictEqual(html.includes("\\u003c/script\\u003e"), true);
    assert.strictEqual(html.includes("M-deadbeef"), true);
  });

  it("formats Markdown PR comment and ANSI-free terminal output cleanly", () => {
    const report = makeSampleReport();
    report.survivors = [report.files[0]!.results[0]!];

    const md = generateMarkdownReport(report);
    assert.ok(md.includes("## 🚨 TestBluff Autopsy"));
    assert.ok(md.includes("M-deadbeef"));
    assert.ok(md.includes("TH-002"));

    process.env["NO_COLOR"] = "1";
    const term = formatTerminalReport(report);
    delete process.env["NO_COLOR"];
    assert.ok(term.includes("TESTBLUFF"));
    assert.ok(term.includes("BLUFF EXPOSED"));
    assert.ok(term.includes("M-deadbeef"));
  });
});
