import path from "node:path";
import type { KillTestSuggestion, MutantSite } from "../types.js";

function inferTestFile(sourceFile: string): string {
  const normalized = sourceFile.replace(/\\/g, "/");
  const ext = path.posix.extname(normalized);
  const base = path.posix.basename(normalized, ext);
  if (ext === ".py") {
    return `tests/test_${base}.py`;
  }
  return `tests/${base}.test${ext}`;
}

function buildExplanation(mutant: MutantSite): string {
  switch (mutant.operator) {
    case "SEC_GUARD_BYPASS":
      return `Security guard \`${mutant.originalSlice.trim()}\` in \`${mutant.enclosingSymbol}\` was forced to \`${mutant.mutatedSlice}\`, yet every test stayed green. Unauthorized or invalid input is not asserted to fail.`;
    case "SEC_THROW_DROP":
      return `Removing \`${mutant.originalSlice.trim()}\` in \`${mutant.enclosingSymbol}\` let execution fail-open without tripping any test. Add a negative test proving an exception is raised.`;
    case "BOUNDARY_SHIFT":
      return `Flipping \`${mutant.originalSlice}\` to \`${mutant.mutatedSlice}\` in \`${mutant.enclosingSymbol}\` went unnoticed. No test exercises the exact equality boundary.`;
    case "SEC_EQ_INVERT":
    case "LOGIC_EQ_INVERT":
      return `Inverting \`${mutant.originalSlice}\` to \`${mutant.mutatedSlice}\` in \`${mutant.enclosingSymbol}\` did not fail any test. Both matching and non-matching cases need concrete assertions.`;
    case "LOGIC_BOOL_SWAP":
      return `Swapping \`${mutant.originalSlice}\` to \`${mutant.mutatedSlice}\` in \`${mutant.enclosingSymbol}\` survived. Add a test where one clause is true and the other is false.`;
    case "SEC_RETURN_FLIP":
    case "RETURN_BOOL_FLIP":
      return `Flipping the boolean return in \`${mutant.enclosingSymbol}\` (\`${mutant.originalSlice}\` -> \`${mutant.mutatedSlice}\`) did not break any test.`;
    case "RETURN_SABOTAGE":
      return `Replacing the return value of \`${mutant.enclosingSymbol}\` with \`${mutant.mutatedSlice}\` left all tests green. Assert the exact returned value/properties.`;
    case "ASYNC_DROP_AWAIT":
      return `Dropping \`await\` in \`${mutant.enclosingSymbol}\` still passed. Assert on resolved asynchronous state or side effects after completion.`;
    case "ARITH_OP_SWAP":
      return `Swapping \`${mutant.originalSlice}\` to \`${mutant.mutatedSlice}\` in \`${mutant.enclosingSymbol}\` survived. Assert exact numeric output on non-trivial non-zero inputs.`;
    default:
      return `Mutating \`${mutant.originalSlice.trim()}\` -> \`${mutant.mutatedSlice}\` at ${mutant.file}:${mutant.line} left all tests passing.`;
  }
}

function buildJsKillTest(mutant: MutantSite): string {
  const fn = mutant.enclosingSymbol === "<module>" ? "targetFn" : mutant.enclosingSymbol.split(".").pop() ?? "targetFn";
  const importPath = `../${mutant.file.replace(/\\/g, "/").replace(/\.ts$/, ".js")}`;

  if (mutant.operator === "SEC_THROW_DROP" || mutant.operator === "SEC_GUARD_BYPASS") {
    return [
      `import { test } from "node:test";`,
      `import assert from "node:assert/strict";`,
      `import { ${fn} } from "${importPath}";`,
      ``,
      `test("${fn} enforces guard at ${mutant.file}:${mutant.line} (kills ${mutant.id})", () => {`,
      `  // Arrange an unauthorized / invalid input that triggers: ${mutant.originalLine.trim()}`,
      `  assert.throws(() => {`,
      `    ${fn}(/* invalid or unauthorized input */);`,
      `  });`,
      `});`,
    ].join("\n");
  }

  if (mutant.operator === "BOUNDARY_SHIFT") {
    return [
      `import { test } from "node:test";`,
      `import assert from "node:assert/strict";`,
      `import { ${fn} } from "${importPath}";`,
      ``,
      `test("${fn} handles exact boundary at ${mutant.file}:${mutant.line} (kills ${mutant.id})", () => {`,
      `  // Exercise exact equality case where \`${mutant.originalSlice}\` differs from \`${mutant.mutatedSlice}\``,
      `  const result = ${fn}(/* exact boundary value */);`,
      `  assert.deepStrictEqual(result, /* expected boundary result */);`,
      `});`,
    ].join("\n");
  }

  if (mutant.operator === "LOGIC_BOOL_SWAP") {
    return [
      `import { test } from "node:test";`,
      `import assert from "node:assert/strict";`,
      `import { ${fn} } from "${importPath}";`,
      ``,
      `test("${fn} distinguishes ${mutant.originalSlice} vs ${mutant.mutatedSlice} at ${mutant.file}:${mutant.line} (kills ${mutant.id})", () => {`,
      `  // Provide input where left clause is TRUE and right clause is FALSE`,
      `  const result = ${fn}(/* mixed-clause input */);`,
      `  assert.deepStrictEqual(result, /* expected result under ${mutant.originalSlice} */);`,
      `});`,
    ].join("\n");
  }

  return [
    `import { test } from "node:test";`,
    `import assert from "node:assert/strict";`,
    `import { ${fn} } from "${importPath}";`,
    ``,
    `test("${fn} catches mutation ${mutant.operator} at ${mutant.file}:${mutant.line} (kills ${mutant.id})", () => {`,
    `  // Original: ${mutant.originalLine.trim()}`,
    `  // Survived: ${mutant.mutatedLine.trim()}`,
    `  const actual = ${fn}(/* discriminating input */);`,
    `  assert.deepStrictEqual(actual, /* exact expected output */);`,
    `});`,
  ].join("\n");
}

function buildPythonKillTest(mutant: MutantSite): string {
  const fn = mutant.enclosingSymbol === "<module>" ? "target_fn" : mutant.enclosingSymbol.split(".").pop() ?? "target_fn";
  const mod = mutant.file.replace(/\\/g, "/").replace(/\.py$/, "").replace(/\//g, ".");

  if (mutant.operator === "SEC_THROW_DROP" || mutant.operator === "SEC_GUARD_BYPASS") {
    return [
      `import pytest`,
      `from ${mod} import ${fn}`,
      ``,
      `def test_${fn}_enforces_guard_${mutant.line}():`,
      `    # Kills ${mutant.id}: ${mutant.originalLine.trim()}`,
      `    with pytest.raises(Exception):`,
      `        ${fn}(...)  # pass unauthorized or invalid input`,
    ].join("\n");
  }

  if (mutant.operator === "BOUNDARY_SHIFT") {
    return [
      `from ${mod} import ${fn}`,
      ``,
      `def test_${fn}_exact_boundary_${mutant.line}():`,
      `    # Kills ${mutant.id}: distinguishes \`${mutant.originalSlice}\` vs \`${mutant.mutatedSlice}\``,
      `    result = ${fn}(...)  # pass exact boundary input`,
      `    assert result == ...  # exact expected boundary outcome`,
    ].join("\n");
  }

  return [
    `from ${mod} import ${fn}`,
    ``,
    `def test_${fn}_kills_${mutant.id.toLowerCase().replace("-", "_")}():`,
    `    # Original: ${mutant.originalLine.trim()}`,
    `    # Survived: ${mutant.mutatedLine.trim()}`,
    `    result = ${fn}(...)  # pass discriminating input`,
    `    assert result == ...`,
  ].join("\n");
}

export function synthesizeKillTest(mutant: MutantSite): KillTestSuggestion {
  const title = `Kill ${mutant.id} (${mutant.operator}) in ${mutant.enclosingSymbol} at ${mutant.file}:${mutant.line}`;
  const explanation = buildExplanation(mutant);
  const targetTestFile = inferTestFile(mutant.file);
  const code =
    mutant.language === "python"
      ? buildPythonKillTest(mutant)
      : buildJsKillTest(mutant);

  return {
    mutantId: mutant.id,
    title,
    explanation,
    targetTestFile,
    code,
  };
}
