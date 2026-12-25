import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyMutantToSource, generateMutantsForSource, severityRank } from "../src/core/mutators.js";

describe("semantic & security mutation generator", () => {
  it("prioritizes security-critical JS/TS mutations and avoids mutating strings/comments", () => {
    const src = [
      `export async function authorizeTransfer(user: any, amount: number) {`,
      `  // comment with <= and === must not mutate`,
      `  const label = "amount <= 0 && user.isAdmin";`,
      `  if (!user.isAdmin) {`,
      `    throw new Error("Forbidden");`,
      `  }`,
      `  if (amount <= 0) {`,
      `    return false;`,
      `  }`,
      `  const fee = amount * 2;`,
      `  await saveLedger(amount - fee);`,
      `  return true;`,
      `}`,
    ].join("\n");

    const mutants = generateMutantsForSource("src/transfer.ts", src, "typescript");
    assert.ok(mutants.length >= 8, `expected >= 8 mutants, got ${mutants.length}`);

    // No mutants on comment line (2) or string literal line (3)
    assert.strictEqual(mutants.some((m) => m.line === 2), false);
    assert.strictEqual(mutants.some((m) => m.line === 3), false);

    // Security mutations sorted first as critical
    assert.strictEqual(mutants[0]!.severity, "critical");
    assert.strictEqual(mutants.some((m) => m.operator === "SEC_GUARD_BYPASS"), true);
    assert.strictEqual(mutants.some((m) => m.operator === "SEC_THROW_DROP"), true);
    assert.strictEqual(mutants.some((m) => m.operator === "BOUNDARY_SHIFT"), true);
    assert.strictEqual(mutants.some((m) => m.operator === "ASYNC_DROP_AWAIT"), true);
    assert.strictEqual(mutants.some((m) => m.operator === "ARITH_OP_SWAP"), true);

    // Applying a mutant changes only its exact target line
    const target = mutants.find((m) => m.operator === "BOUNDARY_SHIFT")!;
    const mutated = applyMutantToSource(src, target);
    const mutatedLines = mutated.split("\n");
    assert.strictEqual(mutatedLines[target.line - 1], target.mutatedLine);
    assert.notStrictEqual(mutatedLines[target.line - 1], target.originalLine);
  });

  it("supports diff-line scoping via allowedLines", () => {
    const src = [
      `export function calc(a, b) {`,
      `  if (a > b) return a - b;`,
      `  return a + b;`,
      `}`,
    ].join("\n");

    const scoped = generateMutantsForSource("src/calc.js", src, "javascript", {
      allowedLines: new Set([3]),
    });
    assert.ok(scoped.length >= 1);
    assert.strictEqual(scoped.every((m) => m.line === 3), true);
  });

  it("generates accurate Python mutants including raise-drop, boundary, and boolean ops", () => {
    const py = [
      `def check_access(user, balance, cost):`,
      `    if not user.is_admin and balance < cost:`,
      `        raise PermissionError("denied")`,
      `    return True`,
    ].join("\n");

    const mutants = generateMutantsForSource("app/access.py", py, "python");
    const ops = new Set(mutants.map((m) => m.operator));

    assert.strictEqual(ops.has("SEC_GUARD_BYPASS"), true);
    assert.strictEqual(ops.has("LOGIC_BOOL_SWAP"), true);
    assert.strictEqual(ops.has("BOUNDARY_SHIFT"), true);
    assert.strictEqual(ops.has("SEC_THROW_DROP"), true);
    assert.strictEqual(ops.has("SEC_RETURN_FLIP"), true);

    const raiseDrop = mutants.find((m) => m.operator === "SEC_THROW_DROP")!;
    assert.strictEqual(raiseDrop.mutatedLine, "        pass");
  });

  it("enforces strict severity rank ordering and throws on out-of-range applyMutantToSource", () => {
    assert.strictEqual(severityRank("critical"), 0);
    assert.strictEqual(severityRank("high"), 1);
    assert.strictEqual(severityRank("medium"), 2);
    assert.strictEqual(severityRank("low"), 3);

    const src = [
      `export function mix(x, y) {`,
      `  const sum = x + y;`,
      `  if (x <= y) return sum;`,
      `  return 0;`,
      `}`,
    ].join("\n");
    const mutants = generateMutantsForSource("src/mix.js", src, "javascript");
    const ranks = mutants.map((m) => severityRank(m.severity));
    for (let i = 1; i < ranks.length; i++) {
      assert.ok(ranks[i]! >= ranks[i - 1]!, "mutants must remain sorted by severity rank");
    }

    const sample = mutants[0]!;
    assert.throws(() => applyMutantToSource(src, { ...sample, line: 0 }), /out of range/);
    assert.throws(() => applyMutantToSource(src, { ...sample, line: 99 }), /out of range/);
  });
});
