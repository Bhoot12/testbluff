import type { AutopsyReport, MutantSeverity, TheaterSeverity } from "../types.js";

interface SarifRule {
  id: string;
  name: string;
  shortDescription: { text: string };
  fullDescription?: { text: string };
  help?: { text: string };
  properties: {
    tags: string[];
    precision: "high" | "medium";
    "security-severity"?: string;
  };
}

interface SarifResult {
  ruleId: string;
  level: "error" | "warning" | "note";
  message: { text: string };
  locations: Array<{
    physicalLocation: {
      artifactLocation: { uri: string };
      region: { startLine: number; startColumn?: number; endColumn?: number };
    };
  }>;
  partialFingerprints: {
    primaryLocationLineHash: string;
  };
}

export interface SarifLog {
  $schema: string;
  version: "2.1.0";
  runs: Array<{
    tool: {
      driver: {
        name: string;
        version: string;
        informationUri: string;
        rules: SarifRule[];
      };
    };
    results: SarifResult[];
  }>;
}

function toSarifLevel(sev: MutantSeverity | TheaterSeverity): "error" | "warning" | "note" {
  if (sev === "critical") return "error";
  if (sev === "high") return "warning";
  return "note";
}

function toSecuritySeverity(sev: MutantSeverity | TheaterSeverity, isSec: boolean): string {
  if (sev === "critical") return isSec ? "9.1" : "7.8";
  if (sev === "high") return isSec ? "7.5" : "5.8";
  return "3.9";
}

export function generateSarif(report: AutopsyReport): SarifLog {
  const rulesMap = new Map<string, SarifRule>();
  const results: SarifResult[] = [];

  for (const surv of report.survivors) {
    const m = surv.mutant;
    const ruleId = `testbluff/${m.operator}`;
    if (!rulesMap.has(ruleId)) {
      const tags = ["test-quality", "mutation-testing", m.category];
      if (m.category === "security") tags.push("security", "external/cwe/cwe-693");
      rulesMap.set(ruleId, {
        id: ruleId,
        name: m.operator,
        shortDescription: {
          text: `Surviving mutant (${m.operator}): green test suite failed to catch injected bug`,
        },
        help: {
          text: "Add a discriminating test case that fails when this mutation is applied.",
        },
        properties: {
          tags,
          precision: "high",
          "security-severity": toSecuritySeverity(m.severity, m.category === "security"),
        },
      });
    }

    results.push({
      ruleId,
      level: toSarifLevel(m.severity),
      message: {
        text: `[${m.id}] ${m.description} in ${m.enclosingSymbol} — ALL tests stayed green! (${m.originalLine.trim()} => ${m.mutatedLine.trim()})`,
      },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: m.file.replace(/\\/g, "/") },
            region: {
              startLine: m.line,
              startColumn: Math.max(1, m.column),
              endColumn: Math.max(1, m.endColumn),
            },
          },
        },
      ],
      partialFingerprints: {
        primaryLocationLineHash: m.id,
      },
    });
  }

  for (const tf of report.theaterFindings) {
    const ruleId = `testbluff/${tf.ruleId}`;
    if (!rulesMap.has(ruleId)) {
      rulesMap.set(ruleId, {
        id: ruleId,
        name: tf.ruleName,
        shortDescription: { text: `Test theater detected: ${tf.ruleName}` },
        help: { text: tf.remediation },
        properties: {
          tags: ["test-quality", "test-theater", "ci-integrity"],
          precision: "high",
          "security-severity": toSecuritySeverity(tf.severity, false),
        },
      });
    }

    results.push({
      ruleId,
      level: toSarifLevel(tf.severity),
      message: {
        text: `${tf.message} Remediation: ${tf.remediation}`,
      },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: tf.file.replace(/\\/g, "/") },
            region: { startLine: Math.max(1, tf.line) },
          },
        },
      ],
      partialFingerprints: {
        primaryLocationLineHash: tf.id,
      },
    });
  }

  return {
    $schema:
      "https://raw.githubusercontent.com/oasis-tcs/sarif-spec/main/sarif-2.1/schema/sarif-schema-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "testbluff",
            version: report.version,
            informationUri: "https://github.com/Bhoot12/testbluff",
            rules: Array.from(rulesMap.values()),
          },
        },
        results,
      },
    ],
  };
}
