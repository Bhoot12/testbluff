import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { scanSource } from "../src/core/tokenizer.js";

describe("tokenizer / lexical scanner", () => {
  it("masks JS/TS strings, comments, regexes, and template literals without touching code", () => {
    const src = [
      `import { foo } from "./bar.js";`,
      `export function checkAuth(user: { isAdmin: boolean }, msg: string) {`,
      `  // if (a === b) return false;`,
      `  const s = "a === b && c <= d";`,
      `  const t = \`prefix \${user.isAdmin === true} suffix >= 0\`;`,
      `  const re = /a === b/;`,
      `  if (!user.isAdmin) throw new Error("forbidden");`,
      `}`,
    ].join("\n");

    const lines = scanSource(src, "typescript");
    assert.strictEqual(lines.length, 8);
    assert.strictEqual(lines[0]!.skipLine, true);
    assert.strictEqual(lines[2]!.skipLine, true);
    // String content masked out
    assert.strictEqual(lines[3]!.masked.includes("==="), false);
    assert.strictEqual(lines[3]!.masked.includes("<="), false);
    // Template interpolation preserved while surrounding template text masked
    assert.strictEqual(lines[4]!.masked.includes("==="), true);
    assert.strictEqual(lines[4]!.masked.includes(">="), false);
    // Regex body masked
    assert.strictEqual(lines[5]!.masked.includes("==="), false);
    // Enclosing symbol accurately tracked
    assert.strictEqual(lines[6]!.enclosingSymbol, "checkAuth");
    assert.strictEqual(lines[6]!.skipLine, false);
  });

  it("skips multi-line TypeScript interfaces and block comments", () => {
    const src = [
      `export interface BillingAccount {`,
      `  balance: number;`,
      `  limit: number;`,
      `}`,
      `/*`,
      ` * if (x <= y) return 0;`,
      ` */`,
      `export const add = (a: number, b: number) => a + b;`,
    ].join("\n");

    const lines = scanSource(src, "typescript");
    assert.strictEqual(lines[0]!.skipLine, true);
    assert.strictEqual(lines[1]!.skipLine, true);
    assert.strictEqual(lines[2]!.skipLine, true);
    assert.strictEqual(lines[3]!.skipLine, true);
    assert.strictEqual(lines[5]!.skipLine, true);
    assert.strictEqual(lines[7]!.skipLine, false);
    assert.strictEqual(lines[7]!.enclosingSymbol, "add");
  });

  it("masks Python comments, triple-quoted docstrings, and tracks def/class scope", () => {
    const src = [
      `import os`,
      `class Vault:`,
      `    """`,
      `    if amount <= 0: raise ValueError()`,
      `    """`,
      `    def withdraw(self, amount):`,
      `        # if amount > 0:`,
      `        if amount <= 0:`,
      `            raise ValueError("must be positive")`,
      `        return amount`,
    ].join("\n");

    const lines = scanSource(src, "python");
    assert.strictEqual(lines[0]!.skipLine, true);
    assert.strictEqual(lines[3]!.skipLine, true);
    assert.strictEqual(lines[6]!.skipLine, true);
    assert.strictEqual(lines[7]!.skipLine, false);
    assert.strictEqual(lines[7]!.enclosingSymbol, "Vault.withdraw");
    assert.strictEqual(lines[8]!.enclosingSymbol, "Vault.withdraw");
  });

  it("distinguishes leading regex literals from division expressions at column 0 and after identifiers", () => {
    const src = [
      `  /a === b/.test(input);`,
      `x / (a === b) / y;`,
      `const r = total / count / (a === b ? 1 : 2);`,
    ].join("\n");

    const lines = scanSource(src, "javascript");
    // Indented leading regex must mask `===` inside regex literal
    assert.strictEqual(lines[0]!.masked.includes("==="), false);
    // Division after single-char identifier at column 0 must NOT swallow `(a === b)` as a regex
    assert.strictEqual(lines[1]!.masked.includes("==="), true);
    // Division after identifier must NOT swallow `(a === b ? 1 : 2)` as a regex
    assert.strictEqual(lines[2]!.masked.includes("==="), true);
  });
});
