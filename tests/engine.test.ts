import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { createDemoWorkspace } from "../src/core/demo.js";
import { runAutopsy } from "../src/core/engine.js";

describe("shadow sandbox & mutation autopsy engine", () => {
  it("exposes real surviving bugs & test theater on built-in demo without touching original files", async () => {
    const demo = createDemoWorkspace();
    const billingBefore = fs.readFileSync(path.join(demo.dir, "src", "billing.js"), "utf8");

    try {
      const report = await runAutopsy({
        rootDir: demo.dir,
        mode: "demo",
        concurrency: 2,
        maxMutants: 16,
      });

      assert.strictEqual(report.summary.totalMutants > 0, true);
      assert.strictEqual(report.summary.survived > 0, true, "demo should have surviving bugs");
      assert.strictEqual(report.summary.killed > 0, true, "demo should kill at least some mutants");
      assert.strictEqual(report.summary.theaterCount >= 3, true, "demo should detect test theater");
      assert.strictEqual(report.summary.verdict, "BLUFFING");

      // Every survivor carries a synthesized kill-test suggestion
      for (const surv of report.survivors) {
        assert.ok(surv.suggestion, `missing suggestion for ${surv.mutant.id}`);
        assert.ok(surv.suggestion!.code.includes("assert"));
      }

      // Pristine working tree invariant: original files are NEVER modified
      const billingAfter = fs.readFileSync(path.join(demo.dir, "src", "billing.js"), "utf8");
      assert.strictEqual(billingAfter, billingBefore);
    } finally {
      demo.cleanup();
    }
  });

  it("achieves 100% VERIFIED honesty when tests genuinely kill every mutant and verifies targeted kill", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "testbluff-honest-"));
    try {
      fs.mkdirSync(path.join(tmp, "src"));
      fs.mkdirSync(path.join(tmp, "tests"));
      fs.writeFileSync(
        path.join(tmp, "package.json"),
        JSON.stringify({ name: "honest-pkg", type: "module", scripts: { test: "node --test tests/math.test.js" } })
      );
      fs.writeFileSync(
        path.join(tmp, "src", "guard.js"),
        `export function clampPositive(n) {\n  if (n <= 0) {\n    throw new Error("must be > 0");\n  }\n  return n + 10;\n}\n`
      );
      fs.writeFileSync(
        path.join(tmp, "tests", "math.test.js"),
        [
          `import { test } from "node:test";`,
          `import assert from "node:assert/strict";`,
          `import { clampPositive } from "../src/guard.js";`,
          `test("throws on 0 and negative", () => {`,
          `  assert.throws(() => clampPositive(0));`,
          `  assert.throws(() => clampPositive(-5));`,
          `});`,
          `test("adds 10 to positive values", () => {`,
          `  assert.strictEqual(clampPositive(1), 11);`,
          `  assert.strictEqual(clampPositive(7), 17);`,
          `});`,
        ].join("\n")
      );

      const report = await runAutopsy({ rootDir: tmp, concurrency: 2 });
      assert.strictEqual(report.summary.survived, 0);
      assert.strictEqual(report.summary.theaterCount, 0);
      assert.strictEqual(report.summary.honestyScore, 100);
      assert.strictEqual(report.summary.verdict, "VERIFIED");

      // Targeted mutant verify works on a specific mutant ID
      const firstId = report.files[0]!.results[0]!.mutant.id;
      const single = await runAutopsy({
        rootDir: tmp,
        mutantIds: new Set([firstId]),
        includeTheater: false,
      });
      assert.strictEqual(single.summary.totalMutants, 1);
      assert.strictEqual(single.summary.killed, 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("mutates and verifies real Python projects using stdlib unittest", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "testbluff-py-"));
    try {
      fs.writeFileSync(
        path.join(tmp, "pricing.py"),
        [
          `def compute_price(amount, is_vip):`,
          `    if amount <= 0:`,
          `        raise ValueError("invalid")`,
          `    if is_vip:`,
          `        return amount - 5`,
          `    return amount`,
        ].join("\n")
      );
      fs.writeFileSync(
        path.join(tmp, "test_pricing.py"),
        [
          `import unittest`,
          `from pricing import compute_price`,
          `class TestPricing(unittest.TestCase):`,
          `    def test_regular(self):`,
          `        self.assertEqual(compute_price(20, False), 20)`,
          `if __name__ == "__main__":`,
          `    unittest.main()`,
        ].join("\n")
      );

      const report = await runAutopsy({
        rootDir: tmp,
        concurrency: 2,
        maxMutants: 10,
      });

      assert.strictEqual(report.files.length, 1);
      assert.strictEqual(report.files[0]!.language, "python");
      assert.ok(report.summary.totalMutants >= 4);
      // Since test_pricing.py never tests amount <= 0 or is_vip=True, mutants MUST survive!
      assert.ok(report.summary.survived >= 2);
      assert.ok(report.survivors[0]!.suggestion!.code.includes("def test_"));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("scopes mutations strictly to git-diff lines and flags deleted assertions in real git repo", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "testbluff-gitdiff-"));
    try {
      const git = (args: string[]): void => {
        execFileSync("git", args, { cwd: tmp, stdio: "ignore" });
      };

      fs.mkdirSync(path.join(tmp, "src"));
      fs.mkdirSync(path.join(tmp, "tests"));
      fs.writeFileSync(
        path.join(tmp, "package.json"),
        JSON.stringify({ name: "diff-pkg", type: "module", scripts: { test: "node --test tests/calc.test.js" } })
      );
      fs.writeFileSync(
        path.join(tmp, "src", "calc.js"),
        [
          `export function add(a, b) {`,
          `  return a + b;`,
          `}`,
          `export function discount(price, pct) {`,
          `  return price;`,
          `}`,
        ].join("\n")
      );
      fs.writeFileSync(
        path.join(tmp, "tests", "calc.test.js"),
        [
          `import { test } from "node:test";`,
          `import assert from "node:assert/strict";`,
          `import { add, discount } from "../src/calc.js";`,
          `test("adds numbers", () => {`,
          `  assert.strictEqual(add(2, 3), 5);`,
          `  assert.strictEqual(add(10, 5), 15);`,
          `});`,
          `test("discount returns number", () => {`,
          `  assert.strictEqual(discount(100, 10), 100);`,
          `});`,
        ].join("\n")
      );

      git(["init", "-b", "main"]);
      git(["config", "user.name", "Test"]);
      git(["config", "user.email", "test@example.com"]);
      git(["add", "-A"]);
      git(["commit", "-m", "init"]);

      // Commit 2: change ONLY line 5 in src/calc.js AND delete an assertion in tests/calc.test.js
      fs.writeFileSync(
        path.join(tmp, "src", "calc.js"),
        [
          `export function add(a, b) {`,
          `  return a + b;`,
          `}`,
          `export function discount(price, pct) {`,
          `  if (pct > 50) throw new Error("cap");`,
          `  return price - pct;`,
          `}`,
        ].join("\n")
      );
      fs.writeFileSync(
        path.join(tmp, "tests", "calc.test.js"),
        [
          `import { test } from "node:test";`,
          `import assert from "node:assert/strict";`,
          `import { add, discount } from "../src/calc.js";`,
          `test("adds numbers", () => {`,
          `  assert.strictEqual(add(2, 3), 5);`,
          `});`,
          `test("discount subtracts pct", () => {`,
          `  assert.strictEqual(discount(100, 10), 90);`,
          `});`,
        ].join("\n")
      );
      git(["add", "-A"]);
      git(["commit", "-m", "feat: discount cap"]);

      const report = await runAutopsy({
        rootDir: tmp,
        mode: "diff",
        diffBase: "HEAD~1",
        concurrency: 2,
      });

      assert.strictEqual(report.files.length, 1);
      // Every mutant must come strictly from the modified lines (5..6), never untouched line 2!
      const allLines = report.files[0]!.results.map((r) => r.mutant.line);
      assert.ok(allLines.length >= 2);
      assert.strictEqual(allLines.every((ln) => ln === 5 || ln === 6), true);
      // Uncovered pct > 50 guard must survive
      assert.ok(report.summary.survived >= 1);
      // Deleted assertion in calc.test.js must trigger TH-009
      assert.strictEqual(
        report.theaterFindings.some((f) => f.ruleId === "TH-009"),
        true
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
