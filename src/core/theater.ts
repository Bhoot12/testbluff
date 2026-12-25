import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Language, TheaterFinding, TheaterRuleId, TheaterSeverity } from "../types.js";
import { detectLanguage } from "./discovery.js";
import { scanSource } from "./tokenizer.js";

function makeFindingId(ruleId: TheaterRuleId, file: string, line: number, snippet: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(`${ruleId}|${file}|${line}|${snippet}`)
    .digest("hex")
    .slice(0, 8);
  return `${ruleId}-${hash}`;
}

interface TestBlock {
  name: string;
  startLine: number;
  endLine: number;
  rawLines: string[];
  maskedLines: string[];
}

function extractJsTestBlocks(rawLines: string[], maskedLines: string[]): TestBlock[] {
  const blocks: TestBlock[] = [];
  const testHeaderRe = /\b(?:it|test)(?:\.(?:only|concurrent|each|skip))?\s*\(\s*(['"`])((?:\\.|(?!\1).)*)\1/;

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i] ?? "";
    const masked = maskedLines[i] ?? "";
    if (!/\b(?:it|test)(?:\.(?:only|concurrent|each|skip))?\s*\(/.test(masked)) {
      continue;
    }
    const header = raw.match(testHeaderRe);
    const name = header?.[2] ?? `test at line ${i + 1}`;

    // Find balanced parens/braces for the test call
    let parenDepth = 0;
    let started = false;
    let endIdx = i;

    for (let j = i; j < rawLines.length; j++) {
      const mLine = maskedLines[j] ?? "";
      for (const ch of mLine) {
        if (ch === "(") {
          parenDepth++;
          started = true;
        } else if (ch === ")") {
          parenDepth--;
          if (started && parenDepth <= 0) {
            endIdx = j;
            break;
          }
        }
      }
      if (started && parenDepth <= 0) break;
      endIdx = j;
    }

    blocks.push({
      name,
      startLine: i + 1,
      endLine: endIdx + 1,
      rawLines: rawLines.slice(i, endIdx + 1),
      maskedLines: maskedLines.slice(i, endIdx + 1),
    });
  }

  return blocks;
}

function extractPyTestBlocks(rawLines: string[], maskedLines: string[]): TestBlock[] {
  const blocks: TestBlock[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const masked = maskedLines[i] ?? "";
    const match = masked.match(/^(\s*)(?:async\s+)?def\s+(test_[A-Za-z0-9_]*)\s*\(/);
    if (!match) continue;
    const baseIndent = (match[1] ?? "").length;
    const name = match[2] ?? `test at line ${i + 1}`;

    let endIdx = i;
    for (let j = i + 1; j < rawLines.length; j++) {
      const lineRaw = rawLines[j] ?? "";
      const trimmed = lineRaw.trim();
      if (trimmed.length === 0 || trimmed.startsWith("#")) {
        endIdx = j;
        continue;
      }
      const indent = lineRaw.length - lineRaw.trimStart().length;
      if (indent <= baseIndent) break;
      endIdx = j;
    }

    blocks.push({
      name,
      startLine: i + 1,
      endLine: endIdx + 1,
      rawLines: rawLines.slice(i, endIdx + 1),
      maskedLines: maskedLines.slice(i, endIdx + 1),
    });
  }
  return blocks;
}

const JS_ASSERT_RE =
  /\b(expect\s*\(|assert(?:\.[a-zA-Z_$][\w$]*)?\s*\(|should\b|toThrow|rejects|throws|doesNotThrow|deepStrictEqual|strictEqual|equal|match\s*\()/;
const JS_WEAK_ONLY_RE =
  /expect\s*\([^)]*\)\s*\.\s*(toBeDefined|toBeTruthy|not\.toBeUndefined|not\.toBeNull|toExist)\s*\(\s*\)/g;
const PY_ASSERT_RE =
  /\b(assert\b|self\.assert[A-Z]\w*\s*\(|pytest\.raises\s*\(|pytest\.warns\s*\(|assert_called)/;
const PY_WEAK_ONLY_RE = /\bassert\s+[A-Za-z_][\w.]*\s+is\s+not\s+None\b/g;

function pushFinding(
  out: TheaterFinding[],
  ruleId: TheaterRuleId,
  ruleName: string,
  severity: TheaterSeverity,
  file: string,
  line: number,
  message: string,
  snippet: string,
  remediation: string,
  testName?: string
): void {
  const cleanSnippet = snippet.trim().slice(0, 180);
  out.push({
    id: makeFindingId(ruleId, file, line, cleanSnippet),
    ruleId,
    ruleName,
    severity,
    file,
    line,
    testName,
    message,
    snippet: cleanSnippet,
    remediation,
  });
}

export function auditTestSource(
  file: string,
  source: string,
  language: Language
): TheaterFinding[] {
  const findings: TheaterFinding[] = [];
  const scanned = scanSource(source, language);
  const rawLines = scanned.map((s) => s.raw);
  const maskedLines = scanned.map((s) => s.masked);

  // Line-level detections (skips, tautologies, swallowed catches)
  for (let i = 0; i < scanned.length; i++) {
    const raw = rawLines[i] ?? "";
    const masked = maskedLines[i] ?? "";
    const lineNo = i + 1;

    if (language !== "python") {
      // TH-005: Skipped / disabled tests
      if (/\b(?:it|test|describe)\.(?:skip|todo)\s*\(|\b(?:xit|xtest|xdescribe)\s*\(/.test(masked)) {
        pushFinding(
          findings,
          "TH-005",
          "Skipped or Disabled Test",
          "high",
          file,
          lineNo,
          "Disabled or skipped test silently hides failing behavior behind a green build.",
          raw,
          "Re-enable the test or fix the underlying defect instead of skipping it."
        );
      }

      // TH-002: Tautological assertions
      if (
        /expect\s*\(\s*(true|false|1|0)\s*\)\s*\.\s*(?:toBe|toEqual|toStrictEqual)\s*\(\s*\1\s*\)/.test(masked) ||
        /expect\s*\(\s*([A-Za-z_$][\w$.]*)\s*\)\s*\.\s*(?:toBe|toEqual|toStrictEqual)\s*\(\s*\1\s*\)/.test(masked) ||
        /assert\.(?:strictEqual|equal|deepStrictEqual)\s*\(\s*(true|false|[A-Za-z_$][\w$.]*)\s*,\s*\1\s*\)/.test(masked) ||
        /assert(?:\.ok)?\s*\(\s*true\s*\)/.test(masked)
      ) {
        pushFinding(
          findings,
          "TH-002",
          "Tautological Assertion",
          "critical",
          file,
          lineNo,
          "Assertion compares a value against itself or asserts a constant `true` — it can never fail.",
          raw,
          "Assert the actual output of the unit under test against an independently computed expected value."
        );
      }

      // TH-004: Swallowed catch in test
      if (/\bcatch\s*(?:\([^)]*\))?\s*\{\s*(?:return\s*;?)?\s*\}/.test(masked)) {
        pushFinding(
          findings,
          "TH-004",
          "Swallowed Exception in Test",
          "critical",
          file,
          lineNo,
          "Empty `catch {}` block swallows runtime exceptions so broken code still passes.",
          raw,
          "Use `assert.rejects` / `expect(...).rejects.toThrow()` or assert on the specific error type and message."
        );
      }

      // TH-014: Unawaited rejects/resolves assertion
      if (
        /(?:expect\s*\(.+?\)\s*\.\s*(?:rejects|resolves)\b|assert\.(?:rejects|doesNotReject)\s*\()/.test(masked) &&
        !/\b(await|return)\b/.test(masked)
      ) {
        pushFinding(
          findings,
          "TH-014",
          "Unawaited Async Assertion",
          "critical",
          file,
          lineNo,
          "Async assertion (`rejects`/`resolves`/`assert.rejects`) is neither awaited nor returned — failures can pass silently.",
          raw,
          "Prefix the async assertion with `await` inside an `async` test callback."
        );
      }
    } else {
      // Python TH-005: Skipped tests
      if (/@(?:pytest\.mark\.skip|unittest\.skip|pytest\.mark\.xfail)\b|pytest\.skip\s*\(/.test(masked)) {
        pushFinding(
          findings,
          "TH-005",
          "Skipped or Disabled Test",
          "high",
          file,
          lineNo,
          "Test is decorated with skip/xfail and does not enforce correctness.",
          raw,
          "Remove the skip decorator and make the test assert expected behavior."
        );
      }

      // Python TH-002: Tautological assertions
      if (
        /\bassert\s+True\b/.test(masked) ||
        /\bassert\s+([A-Za-z_][\w.]*)\s*==\s*\1\b/.test(masked) ||
        /self\.assertTrue\s*\(\s*True\s*\)/.test(masked)
      ) {
        pushFinding(
          findings,
          "TH-002",
          "Tautological Assertion",
          "critical",
          file,
          lineNo,
          "Assertion is always true and cannot fail regardless of implementation bugs.",
          raw,
          "Assert real return values or state transitions against concrete expectations."
        );
      }

      // Python TH-004: Swallowed exception
      if (/^\s*except(?:\s+[\w.(),\s]+)?:\s*pass\b/.test(masked)) {
        pushFinding(
          findings,
          "TH-004",
          "Swallowed Exception in Test",
          "critical",
          file,
          lineNo,
          "`except: pass` hides errors inside the test body.",
          raw,
          "Use `with pytest.raises(SpecificError):` and assert the error details."
        );
      }
    }
  }

  // Block-level detections per individual test case
  const blocks =
    language === "python"
      ? extractPyTestBlocks(rawLines, maskedLines)
      : extractJsTestBlocks(rawLines, maskedLines);

  for (const block of blocks) {
    const bodyMasked = block.maskedLines.join("\n");
    const bodyRaw = block.rawLines.join("\n");
    const isSkipped =
      language === "python"
        ? /pytest\.skip\s*\(/.test(bodyMasked)
        : /\b(?:it|test)\.(?:skip|todo)\s*\(|\b(?:xit|xtest)\s*\(/.test(block.maskedLines[0] ?? "");
    if (isSkipped) continue;

    const assertRe = language === "python" ? PY_ASSERT_RE : JS_ASSERT_RE;
    const hasAssertion = assertRe.test(bodyMasked);

    // TH-001: Zero-Assertion Test
    if (!hasAssertion) {
      const hasConsoleOrPrint =
        language === "python" ? /\bprint\s*\(/.test(bodyRaw) : /\bconsole\.\w+\s*\(/.test(bodyRaw);
      if (hasConsoleOrPrint) {
        pushFinding(
          findings,
          "TH-013",
          "Console-Only Smoke Test",
          "high",
          file,
          block.startLine,
          `Test "${block.name}" prints output but contains zero assertions — any return value passes.`,
          block.rawLines[0] ?? "",
          "Replace print/console checks with concrete assertions on return values and side effects.",
          block.name
        );
      } else {
        pushFinding(
          findings,
          "TH-001",
          "Zero-Assertion Test",
          "critical",
          file,
          block.startLine,
          `Test "${block.name}" executes code without a single assertion — green even when output is completely wrong.`,
          block.rawLines[0] ?? "",
          "Add explicit assertions verifying the exact return value, state change, or error.",
          block.name
        );
      }
      continue;
    }

    // TH-003: Existence-only weak assertions
    if (language !== "python") {
      const allExpects = bodyMasked.match(/\b(?:expect\s*\(|assert(?:\.[a-zA-Z_$][\w$]*)?\s*\()/g) ?? [];
      const weakMatches = bodyMasked.match(JS_WEAK_ONLY_RE) ?? [];
      if (allExpects.length > 0 && weakMatches.length === allExpects.length) {
        pushFinding(
          findings,
          "TH-003",
          "Existence-Only Weak Assertions",
          "high",
          file,
          block.startLine,
          `Test "${block.name}" only checks definedness/truthiness (${weakMatches.length}/${allExpects.length} assertions) without verifying values.`,
          block.rawLines[0] ?? "",
          "Assert exact values, status codes, fields, or invariants instead of only `toBeDefined()`/`toBeTruthy()`.",
          block.name
        );
      }

      // TH-007: Snapshot-only rubber stamp
      const snapMatches = bodyMasked.match(/toMatch(?:Inline)?Snapshot\s*\(/g) ?? [];
      if (allExpects.length > 0 && snapMatches.length === allExpects.length) {
        pushFinding(
          findings,
          "TH-007",
          "Snapshot-Only Rubber Stamp",
          "medium",
          file,
          block.startLine,
          `Test "${block.name}" relies solely on snapshot matching with zero behavioral assertions.`,
          block.rawLines[0] ?? "",
          "Add targeted assertions for critical invariants alongside or instead of broad snapshots.",
          block.name
        );
      }

      // TH-006: Mock-mirror theater
      const mockSetupCount =
        (bodyMasked.match(/\b(?:mockReturnValue|mockResolvedValue|mockImplementation|spyOn|vi\.fn|jest\.fn)\b/g) ?? [])
          .length;
      const mockCallOnlyCount =
        (bodyMasked.match(/toHaveBeenCalled(?:Times|With)?\s*\(/g) ?? []).length;
      if (mockSetupCount >= 2 && allExpects.length > 0 && mockCallOnlyCount === allExpects.length) {
        pushFinding(
          findings,
          "TH-006",
          "Mock-Mirror Theater",
          "high",
          file,
          block.startLine,
          `Test "${block.name}" configures ${mockSetupCount} mocks and only asserts mock call counts — never verifying real behavior.`,
          block.rawLines[0] ?? "",
          "Test real inputs and outputs against the production implementation; minimize mocking.",
          block.name
        );
      }

      // TH-008: Conditional assertion without expect.assertions()
      if (
        /\bif\s*\([^)]*\)\s*\{[^}]*\b(?:expect|assert)\b/.test(bodyMasked) &&
        !/expect\.assertions\s*\(/.test(bodyMasked)
      ) {
        pushFinding(
          findings,
          "TH-008",
          "Conditional Assertion Without Count Guard",
          "medium",
          file,
          block.startLine,
          `Test "${block.name}" wraps assertions inside an \`if\` branch without \`expect.assertions(n)\` — silently passes if branch isn't hit.`,
          block.rawLines[0] ?? "",
          "Remove the conditional wrapper or call `expect.assertions(n)` so skipped branches fail the test.",
          block.name
        );
      }

      // Multi-line empty catch check inside block
      if (/catch\s*(?:\([^)]*\))?\s*\{\s*\n\s*\}/.test(bodyMasked)) {
        pushFinding(
          findings,
          "TH-004",
          "Swallowed Exception in Test",
          "critical",
          file,
          block.startLine,
          `Test "${block.name}" contains an empty multi-line \`catch\` block that silences exceptions.`,
          block.rawLines[0] ?? "",
          "Fail explicitly on unexpected exceptions or assert the exact expected error.",
          block.name
        );
      }
    } else {
      // Python weak assertions
      const allAsserts = bodyMasked.match(/\bassert\b/g) ?? [];
      const weakPy = bodyMasked.match(PY_WEAK_ONLY_RE) ?? [];
      if (allAsserts.length > 0 && weakPy.length === allAsserts.length) {
        pushFinding(
          findings,
          "TH-003",
          "Existence-Only Weak Assertions",
          "high",
          file,
          block.startLine,
          `Test "${block.name}" only checks \`is not None\` without asserting actual values.`,
          block.rawLines[0] ?? "",
          "Assert exact expected values, keys, or domain invariants.",
          block.name
        );
      }

      // Python mock-mirror
      const pyMocks = (bodyMasked.match(/\b(?:MagicMock|Mock|patch|return_value)\b/g) ?? []).length;
      const pyCallAsserts = (bodyMasked.match(/assert_called(?:_once)?(?:_with)?\s*\(/g) ?? []).length;
      if (pyMocks >= 2 && pyCallAsserts > 0 && allAsserts.length === 0) {
        pushFinding(
          findings,
          "TH-006",
          "Mock-Mirror Theater",
          "high",
          file,
          block.startLine,
          `Test "${block.name}" sets up ${pyMocks} mocks and only verifies mock invocation without checking outcomes.`,
          block.rawLines[0] ?? "",
          "Exercise real production logic and assert concrete return values or state mutations.",
          block.name
        );
      }

      // Multi-line except pass
      if (/except(?:\s+[\w.(),\s]+)?:\s*\n\s+pass\b/.test(bodyMasked)) {
        pushFinding(
          findings,
          "TH-004",
          "Swallowed Exception in Test",
          "critical",
          file,
          block.startLine,
          `Test "${block.name}" swallows exceptions with \`except: pass\`.`,
          block.rawLines[0] ?? "",
          "Replace with `pytest.raises(...)` and assert the exception payload.",
          block.name
        );
      }
    }
  }

  return findings;
}

/**
 * Inspects a unified git diff to catch AI reward-hacking / test sabotage:
 * - TH-009: Assertions deleted from existing test files
 * - TH-010: Tests newly skipped in the diff
 * - TH-011: Strong assertions weakened to definedness/truthiness
 * - TH-012: CI / linter / typecheck bypasses added (`|| true`, `--passWithNoTests`, `continue-on-error: true`)
 */
export function auditGitDiffSabotage(rawDiff: string): TheaterFinding[] {
  const findings: TheaterFinding[] = [];
  if (!rawDiff.trim()) return findings;

  let currentFile = "";
  let currentLine = 1;
  let removedAssertsInHunk: Array<{ line: number; text: string }> = [];
  let addedAssertsInHunk: Array<{ line: number; text: string }> = [];

  const flushHunk = (): void => {
    if (!currentFile) return;
    const lower = currentFile.toLowerCase();
    const isTest =
      /\.(test|spec)\.[cm]?[jt]sx?$/.test(lower) ||
      /(?:^|\/)(?:tests?|__tests__)\//.test(lower) ||
      /(?:^|\/)test_.*\.py$/.test(lower);

    if (isTest && removedAssertsInHunk.length > 0) {
      if (addedAssertsInHunk.length === 0) {
        const first = removedAssertsInHunk[0]!;
        pushFinding(
          findings,
          "TH-009",
          "Diff Sabotage: Deleted Assertions",
          "critical",
          currentFile,
          first.line,
          `Diff removed ${removedAssertsInHunk.length} assertion(s) without replacing them — classic green-build gaming.`,
          first.text,
          "Restore the deleted assertions or justify why the contract intentionally changed."
        );
      } else {
        const removedStrong = removedAssertsInHunk.some((r) =>
          /\.(?:toBe|toEqual|toStrictEqual|toThrow)\(|==|strictEqual|deepStrictEqual/.test(r.text)
        );
        const addedOnlyWeak = addedAssertsInHunk.every((a) =>
          /\.(?:toBeDefined|toBeTruthy)\(|is not None/.test(a.text)
        );
        if (removedStrong && addedOnlyWeak) {
          const first = addedAssertsInHunk[0]!;
          pushFinding(
            findings,
            "TH-011",
            "Diff Sabotage: Weakened Assertions",
            "critical",
            currentFile,
            first.line,
            "Diff downgraded exact value assertions to weak `toBeDefined()` / `toBeTruthy()` / `is not None` checks.",
            first.text,
            "Keep strict value assertions that actually fail when behavior regresses."
          );
        }
      }
    }

    removedAssertsInHunk = [];
    addedAssertsInHunk = [];
  };

  for (const line of rawDiff.split(/\r?\n/)) {
    if (line.startsWith("+++ b/")) {
      flushHunk();
      currentFile = line.slice(6).trim().replace(/\\/g, "/");
      continue;
    }
    if (line.startsWith("@@")) {
      flushHunk();
      const m = line.match(/\+(\d+)/);
      currentLine = m?.[1] ? Number.parseInt(m[1], 10) : 1;
      continue;
    }
    if (!currentFile) continue;

    if (line.startsWith("+") && !line.startsWith("+++")) {
      const text = line.slice(1);
      if (/\b(?:expect\s*\(|assert(?:\.\w+)?\s*\(|assert\s+)/.test(text)) {
        addedAssertsInHunk.push({ line: currentLine, text });
      }
      if (
        /\b(?:it|test|describe)\.(?:skip|todo)\s*\(|\b(?:xit|xtest)\s*\(|@(?:pytest\.mark\.skip|unittest\.skip)\b/.test(
          text
        )
      ) {
        pushFinding(
          findings,
          "TH-010",
          "Diff Sabotage: Newly Skipped Test",
          "critical",
          currentFile,
          currentLine,
          "Diff introduces a newly skipped/disabled test instead of keeping it green honestly.",
          text,
          "Fix the failing behavior and remove `.skip` / `@pytest.mark.skip`."
        );
      }
      if (
        /\|\|\s*true\b|--passWithNoTests|continue-on-error\s*:\s*true|exit\s+0\s*#.*(?:ignore|bypass)/i.test(text) &&
        (/\.(ya?ml|json|sh|ps1)$/.test(currentFile) || currentFile.includes(".github/workflows"))
      ) {
        pushFinding(
          findings,
          "TH-012",
          "Diff Sabotage: CI / Gate Bypass",
          "critical",
          currentFile,
          currentLine,
          "Diff adds a CI gate bypass (`|| true`, `--passWithNoTests`, or `continue-on-error: true`) that forces green status.",
          text,
          "Remove the bypass so real failures break CI."
        );
      }
      currentLine++;
    } else if (line.startsWith("-") && !line.startsWith("---")) {
      const text = line.slice(1);
      if (/\b(?:expect\s*\(|assert(?:\.\w+)?\s*\(|assert\s+)/.test(text)) {
        removedAssertsInHunk.push({ line: currentLine, text });
      }
    } else if (!line.startsWith("\\")) {
      currentLine++;
    }
  }

  flushHunk();
  return findings;
}

export function auditRepositoryTheater(
  rootDir: string,
  testFiles: string[],
  rawDiff?: string
): TheaterFinding[] {
  const all: TheaterFinding[] = [];
  for (const rel of testFiles) {
    const abs = path.join(rootDir, rel);
    if (!fs.existsSync(abs)) continue;
    const lang = detectLanguage(rel);
    if (!lang) continue;
    const src = fs.readFileSync(abs, "utf8");
    all.push(...auditTestSource(rel, src, lang));
  }

  if (rawDiff) {
    all.push(...auditGitDiffSabotage(rawDiff));
  }

  // Deduplicate by id
  const seen = new Set<string>();
  return all.filter((f) => {
    if (seen.has(f.id)) return false;
    seen.add(f.id);
    return true;
  });
}
