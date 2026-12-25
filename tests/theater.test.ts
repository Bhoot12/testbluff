import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { auditGitDiffSabotage, auditTestSource } from "../src/core/theater.js";

describe("static AI test-theater & diff-sabotage detector", () => {
  it("catches zero-assertion, tautological, weak-only, skipped, swallowed-catch, and unawaited JS tests", () => {
    const badJsTest = `
import { test } from "node:test";
import assert from "node:assert/strict";

test("zero assertion smoke", () => {
  const x = 1 + 2;
});

test("console only smoke", () => {
  console.log("looks good");
});

test("tautology check", () => {
  expect(true).toBe(true);
});

test("existence only", () => {
  const res = { id: 1 };
  expect(res).toBeDefined();
});

test("swallowed error", () => {
  try {
    doSomething();
  } catch {}
  assert.strictEqual(1, 1);
});

test.skip("disabled regression", () => {
  assert.strictEqual(2 + 2, 4);
});

test("unawaited rejection", () => {
  expect(fetchData()).rejects.toThrow();
});
`;

    const findings = auditTestSource("tests/bad.test.js", badJsTest, "javascript");
    const rules = new Set(findings.map((f) => f.ruleId));

    assert.strictEqual(rules.has("TH-001"), true, "expected TH-001 zero-assertion");
    assert.strictEqual(rules.has("TH-013"), true, "expected TH-013 console-only");
    assert.strictEqual(rules.has("TH-002"), true, "expected TH-002 tautology");
    assert.strictEqual(rules.has("TH-003"), true, "expected TH-003 existence-only");
    assert.strictEqual(rules.has("TH-004"), true, "expected TH-004 swallowed catch");
    assert.strictEqual(rules.has("TH-005"), true, "expected TH-005 skipped test");
    assert.strictEqual(rules.has("TH-014"), true, "expected TH-014 unawaited async");
  });

  it("catches Python test theater (zero assertion, tautology, except: pass, pytest.mark.skip)", () => {
    const badPyTest = `
import pytest

@pytest.mark.skip(reason="flaky")
def test_skipped():
    assert 1 == 2

def test_no_assert():
    value = 42

def test_tautology():
    assert True

def test_swallowed():
    try:
        risky()
    except Exception:
        pass
    assert result is not None
`;

    const findings = auditTestSource("tests/test_bad.py", badPyTest, "python");
    const rules = new Set(findings.map((f) => f.ruleId));

    assert.strictEqual(rules.has("TH-005"), true);
    assert.strictEqual(rules.has("TH-001"), true);
    assert.strictEqual(rules.has("TH-002"), true);
    assert.strictEqual(rules.has("TH-004"), true);
  });

  it("produces zero findings on clean, strict tests", () => {
    const cleanTest = `
import { test } from "node:test";
import assert from "node:assert/strict";

test("rejects negative refund amounts", async () => {
  await assert.rejects(async () => processRefund(-10), /positive/);
});

test("computes exact net total", () => {
  const total = computeTotal(1000, 15);
  assert.strictEqual(total, 850);
});
`;
    const findings = auditTestSource("tests/clean.test.js", cleanTest, "javascript");
    assert.strictEqual(findings.length, 0);
  });

  it("detects git-diff sabotage: deleted assertions, weakened assertions, added skips, and CI bypasses", () => {
    const sabotageDiff = [
      `diff --git a/tests/auth.test.ts b/tests/auth.test.ts`,
      `--- a/tests/auth.test.ts`,
      `+++ b/tests/auth.test.ts`,
      `@@ -10,3 +10,1 @@`,
      `-  expect(res.status).toBe(403);`,
      `-  expect(res.body.error).toEqual("Forbidden");`,
      `@@ -25,2 +23,2 @@`,
      `-  expect(token.role).toStrictEqual("admin");`,
      `+  expect(token.role).toBeDefined();`,
      `@@ -40,1 +38,1 @@`,
      `-test("checks expiry", () => {`,
      `+test.skip("checks expiry", () => {`,
      `diff --git a/.github/workflows/ci.yml b/.github/workflows/ci.yml`,
      `--- a/.github/workflows/ci.yml`,
      `+++ b/.github/workflows/ci.yml`,
      `@@ -12,1 +12,2 @@`,
      `+      - run: npm test || true`,
    ].join("\n");

    const findings = auditGitDiffSabotage(sabotageDiff);
    const rules = new Set(findings.map((f) => f.ruleId));

    assert.strictEqual(rules.has("TH-009"), true, "expected TH-009 deleted assertions");
    assert.strictEqual(rules.has("TH-011"), true, "expected TH-011 weakened assertions");
    assert.strictEqual(rules.has("TH-010"), true, "expected TH-010 newly skipped test");
    assert.strictEqual(rules.has("TH-012"), true, "expected TH-012 CI bypass");
  });
});
