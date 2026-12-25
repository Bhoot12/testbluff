import crypto from "node:crypto";
import type { Language, MutantCategory, MutantSeverity, MutantSite } from "../types.js";
import { scanSource, type ScannedLine } from "./tokenizer.js";

const SECURITY_KEYWORDS_RE =
  /\b(auth|authorized|isAuthorized|isAdmin|admin|role|permission|perm|access|check_access|guard|policy|acl|rbac|token|jwt|session|secret|signature|hmac|verify|verified|validate|csrf|origin|rate|limit|quota|allowed|allowlist|deny|forbid|sanitize|escape|owner|tenant|scope|expired|expiry|balance|credit|amount|price|refund|fraud|lock|nonce|signatureValid|timingSafeEqual|password|hash)\b/i;

function makeMutantId(
  file: string,
  line: number,
  operator: string,
  originalLine: string,
  mutatedLine: string
): string {
  const digest = crypto
    .createHash("sha256")
    .update(`${file}|${line}|${operator}|${originalLine.trim()}|${mutatedLine.trim()}`)
    .digest("hex")
    .slice(0, 8);
  return `M-${digest}`;
}

export function severityRank(sev: MutantSeverity): number {
  switch (sev) {
    case "critical":
      return 0;
    case "high":
      return 1;
    case "medium":
      return 2;
    case "low":
      return 3;
  }
}

interface CandidateMatch {
  column: number;
  endColumn: number;
  operator: string;
  category: MutantCategory;
  severity: MutantSeverity;
  originalSlice: string;
  mutatedSlice: string;
  mutatedLine: string;
  description: string;
  securityContext?: string;
}

function replaceSpan(raw: string, start: number, end: number, replacement: string): string {
  return raw.slice(0, start) + replacement + raw.slice(end);
}

function isSecurityContext(line: ScannedLine): string | undefined {
  const m = line.masked.match(SECURITY_KEYWORDS_RE) ?? line.raw.match(SECURITY_KEYWORDS_RE);
  if (m?.[1]) return m[1];
  const sym = line.enclosingSymbol.match(SECURITY_KEYWORDS_RE);
  if (sym?.[1]) return sym[1];
  return undefined;
}

function findBalancedParenEnd(masked: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < masked.length; i++) {
    const ch = masked[i];
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function generateJsTsLineMutants(line: ScannedLine): CandidateMatch[] {
  const out: CandidateMatch[] = [];
  const { raw, masked } = line;
  const secCtx = isSecurityContext(line);

  // 1. Security/Guard: Neutralize `if (...)` condition -> `if (false)` / `if (true)`
  const ifMatch = masked.match(/\bif\s*\(/);
  if (ifMatch && ifMatch.index !== undefined) {
    const openIdx = masked.indexOf("(", ifMatch.index);
    const closeIdx = findBalancedParenEnd(masked, openIdx);
    if (closeIdx > openIdx + 1) {
      const inner = raw.slice(openIdx + 1, closeIdx);
      const innerTrim = inner.trim();
      if (innerTrim !== "false" && innerTrim !== "true") {
        // Guard bypass (force false)
        const isSecurityGuard = Boolean(secCtx) || /\b(throw|return\s+(?:null|false|401|403))\b/.test(masked);
        out.push({
          column: openIdx + 2,
          endColumn: closeIdx + 1,
          operator: isSecurityGuard ? "SEC_GUARD_BYPASS" : "COND_FORCE_FALSE",
          category: isSecurityGuard ? "security" : "logic",
          severity: isSecurityGuard ? "critical" : "high",
          originalSlice: inner,
          mutatedSlice: "false",
          mutatedLine: replaceSpan(raw, openIdx + 1, closeIdx, "false"),
          description: isSecurityGuard
            ? `Bypassed security/guard check \`if (${innerTrim})\` -> \`if (false)\``
            : `Forced branch condition \`if (${innerTrim})\` -> \`if (false)\``,
          securityContext: secCtx,
        });
        // Force true (when it's not an obvious single-line early return that might duplicate)
        out.push({
          column: openIdx + 2,
          endColumn: closeIdx + 1,
          operator: "COND_FORCE_TRUE",
          category: isSecurityGuard ? "security" : "logic",
          severity: isSecurityGuard ? "high" : "medium",
          originalSlice: inner,
          mutatedSlice: "true",
          mutatedLine: replaceSpan(raw, openIdx + 1, closeIdx, "true"),
          description: `Forced branch condition \`if (${innerTrim})\` -> \`if (true)\``,
          securityContext: secCtx,
        });
      }
    }
  }

  // 2. Security/Error Guard: Neutralize `throw ...;`
  const throwMatch = masked.match(/^(\s*)(throw\s+[^;]+;?)/);
  if (throwMatch && throwMatch.index !== undefined) {
    const indent = throwMatch[1] ?? "";
    const stmt = throwMatch[2] ?? "";
    const start = indent.length;
    out.push({
      column: start + 1,
      endColumn: start + stmt.length + 1,
      operator: "SEC_THROW_DROP",
      category: "security",
      severity: "critical",
      originalSlice: raw.slice(start, start + stmt.length),
      mutatedSlice: "/* testbluff: throw removed */ void 0;",
      mutatedLine: replaceSpan(raw, start, start + stmt.length, "/* testbluff: throw removed */ void 0;"),
      description: `Removed error/security \`throw\` statement (fail-open bug)`,
      securityContext: secCtx ?? "error-guard",
    });
  }

  // 3. Boundary operators: <= <-> < , >= <-> >
  const boundaryRe = /(<=|>=|<(?!=|<)|>(?!=|>))/g;
  for (const m of masked.matchAll(boundaryRe)) {
    const idx = m.index ?? -1;
    const op = m[1] ?? "";
    if (idx < 0) continue;
    // Avoid arrow functions `=>`, JSX tags `<Component`, generic types `Array<T>`
    const before = masked.slice(0, idx);
    const after = masked.slice(idx + op.length);
    if (op === ">" && before.endsWith("=")) continue;
    if ((op === "<" || op === ">") && !/\s$/.test(before) && !/^\s/.test(after)) continue;
    if (op === "<" && /^\s*[A-Z/]/.test(after)) continue;
    if (/\b(?:as|type|interface|extends|implements|new)\s+[A-Za-z_$][\w$.]*$/.test(before.trimEnd())) continue;

    const swapped =
      op === "<=" ? "<" : op === "<" ? "<=" : op === ">=" ? ">" : ">=";
    out.push({
      column: idx + 1,
      endColumn: idx + op.length + 1,
      operator: "BOUNDARY_SHIFT",
      category: secCtx ? "security" : "boundary",
      severity: secCtx ? "critical" : "high",
      originalSlice: op,
      mutatedSlice: swapped,
      mutatedLine: replaceSpan(raw, idx, idx + op.length, swapped),
      description: `Off-by-one boundary flip \`${op}\` -> \`${swapped}\``,
      securityContext: secCtx,
    });
  }

  // 4. Equality inversion: === <-> !== , == <-> !=
  const eqRe = /(===|!==|(?<![=!<>])==(?!=)|(?<![=!<>])!=(?!=))/g;
  for (const m of masked.matchAll(eqRe)) {
    const idx = m.index ?? -1;
    const op = m[1] ?? "";
    if (idx < 0) continue;
    const swapped =
      op === "===" ? "!==" : op === "!==" ? "===" : op === "==" ? "!=" : "==";
    out.push({
      column: idx + 1,
      endColumn: idx + op.length + 1,
      operator: secCtx ? "SEC_EQ_INVERT" : "LOGIC_EQ_INVERT",
      category: secCtx ? "security" : "logic",
      severity: secCtx ? "critical" : "high",
      originalSlice: op,
      mutatedSlice: swapped,
      mutatedLine: replaceSpan(raw, idx, idx + op.length, swapped),
      description: `Inverted equality operator \`${op}\` -> \`${swapped}\``,
      securityContext: secCtx,
    });
  }

  // 5. Boolean logical operators: && <-> ||
  const boolRe = /(&&|\|\|)/g;
  for (const m of masked.matchAll(boolRe)) {
    const idx = m.index ?? -1;
    const op = m[1] ?? "";
    if (idx < 0) continue;
    const swapped = op === "&&" ? "||" : "&&";
    out.push({
      column: idx + 1,
      endColumn: idx + op.length + 1,
      operator: "LOGIC_BOOL_SWAP",
      category: secCtx ? "security" : "logic",
      severity: secCtx ? "critical" : "high",
      originalSlice: op,
      mutatedSlice: swapped,
      mutatedLine: replaceSpan(raw, idx, idx + op.length, swapped),
      description: `Swapped logical operator \`${op}\` -> \`${swapped}\``,
      securityContext: secCtx,
    });
  }

  // 6. Nullish coalescing: ?? -> ||
  const nullishRe = /\?\?/g;
  for (const m of masked.matchAll(nullishRe)) {
    const idx = m.index ?? -1;
    if (idx < 0) continue;
    out.push({
      column: idx + 1,
      endColumn: idx + 3,
      operator: "LOGIC_NULLISH_SWAP",
      category: "boundary",
      severity: "medium",
      originalSlice: "??",
      mutatedSlice: "||",
      mutatedLine: replaceSpan(raw, idx, idx + 2, "||"),
      description: "Weakened nullish coalescing `??` -> `||` (breaks 0 / false / empty string)",
      securityContext: secCtx,
    });
  }

  // 7. Async `await` removal
  const awaitMatch = masked.match(/\bawait\s+/);
  if (awaitMatch && awaitMatch.index !== undefined) {
    const idx = awaitMatch.index;
    const len = awaitMatch[0].length;
    out.push({
      column: idx + 1,
      endColumn: idx + len + 1,
      operator: "ASYNC_DROP_AWAIT",
      category: "async",
      severity: "high",
      originalSlice: raw.slice(idx, idx + len),
      mutatedSlice: "",
      mutatedLine: replaceSpan(raw, idx, idx + len, ""),
      description: "Removed `await` keyword (unawaited Promise / race condition)",
      securityContext: secCtx,
    });
  }

  // 8. Arithmetic swaps: + <-> - , * <-> / (require surrounding whitespace to avoid unary/increment/comments)
  const arithRe = /(?<=\S)\s([+\-*/])\s(?=\S)/g;
  for (const m of masked.matchAll(arithRe)) {
    const op = m[1] ?? "";
    const matchStart = m.index ?? -1;
    if (matchStart < 0) continue;
    const opIdx = matchStart + 1;
    // Skip string concatenation heuristics if raw has quotes right around +
    if (op === "+" && (/['"`]\s*$/.test(raw.slice(0, opIdx)) || /^\s*['"`]/.test(raw.slice(opIdx + 1)))) {
      continue;
    }
    const swapped = op === "+" ? "-" : op === "-" ? "+" : op === "*" ? "/" : "*";
    out.push({
      column: opIdx + 1,
      endColumn: opIdx + 2,
      operator: "ARITH_OP_SWAP",
      category: "arithmetic",
      severity: secCtx ? "high" : "medium",
      originalSlice: op,
      mutatedSlice: swapped,
      mutatedLine: replaceSpan(raw, opIdx, opIdx + 1, swapped),
      description: `Swapped arithmetic operator \`${op}\` -> \`${swapped}\``,
      securityContext: secCtx,
    });
  }

  // 9. Return value sabotage (simple single-line returns)
  const returnMatch = masked.match(/^(\s*)return\s+([^;{]+?)(;?\s*)$/);
  if (returnMatch) {
    const exprMasked = (returnMatch[2] ?? "").trim();
    const exprStart = raw.indexOf("return") + "return".length;
    const leadingWs = raw.slice(exprStart).match(/^\s*/)?.[0].length ?? 1;
    const valStart = exprStart + leadingWs;
    const semi = (returnMatch[3] ?? "").includes(";") ? ";" : "";
    const valEnd = semi ? raw.lastIndexOf(";") : raw.length;
    const exprRaw = raw.slice(valStart, valEnd).trim();

    if (exprRaw === "true" || exprRaw === "false") {
      const flipped = exprRaw === "true" ? "false" : "true";
      out.push({
        column: valStart + 1,
        endColumn: valEnd + 1,
        operator: secCtx ? "SEC_RETURN_FLIP" : "RETURN_BOOL_FLIP",
        category: secCtx ? "security" : "return",
        severity: secCtx ? "critical" : "high",
        originalSlice: exprRaw,
        mutatedSlice: flipped,
        mutatedLine: replaceSpan(raw, valStart, valEnd, flipped),
        description: `Flipped boolean return \`return ${exprRaw}\` -> \`return ${flipped}\``,
        securityContext: secCtx,
      });
    } else if (
      exprMasked.length > 0 &&
      exprRaw !== "null" &&
      exprRaw !== "undefined" &&
      exprRaw !== "0" &&
      !exprRaw.endsWith("{") &&
      !exprRaw.endsWith("(") &&
      !exprRaw.endsWith("[")
    ) {
      const numeric = /^\d+(?:\.\d+)?$/.test(exprRaw);
      const replacement = numeric ? (exprRaw === "0" ? "1" : "0") : "null as any";
      // Use plain `null` in JS, keep valid syntax in TS without casting errors where possible
      const safeReplacement = numeric ? (exprRaw === "0" ? "1" : "0") : "undefined";
      if (replacement) {
        out.push({
          column: valStart + 1,
          endColumn: valEnd + 1,
          operator: "RETURN_SABOTAGE",
          category: "return",
          severity: "high",
          originalSlice: exprRaw,
          mutatedSlice: safeReplacement,
          mutatedLine: replaceSpan(raw, valStart, valEnd, safeReplacement),
          description: `Sabotaged return value \`return ${exprRaw.slice(0, 40)}\` -> \`return ${safeReplacement}\``,
          securityContext: secCtx,
        });
      }
    }
  }

  return out;
}

function generatePythonLineMutants(line: ScannedLine): CandidateMatch[] {
  const out: CandidateMatch[] = [];
  const { raw, masked } = line;
  const secCtx = isSecurityContext(line);

  // 1. `if <cond>:` / `elif <cond>:`
  const ifMatch = masked.match(/^(\s*)(if|elif)\s+(.+?):\s*$/);
  if (ifMatch) {
    const indent = ifMatch[1] ?? "";
    const kw = ifMatch[2] ?? "if";
    const condStart = indent.length + kw.length + 1;
    const colonIdx = masked.lastIndexOf(":");
    const condRaw = raw.slice(condStart, colonIdx).trim();
    if (condRaw && condRaw !== "False" && condRaw !== "True") {
      const isSecurityGuard = Boolean(secCtx);
      out.push({
        column: condStart + 1,
        endColumn: colonIdx + 1,
        operator: isSecurityGuard ? "SEC_GUARD_BYPASS" : "COND_FORCE_FALSE",
        category: isSecurityGuard ? "security" : "logic",
        severity: isSecurityGuard ? "critical" : "high",
        originalSlice: condRaw,
        mutatedSlice: "False",
        mutatedLine: replaceSpan(raw, condStart, colonIdx, "False"),
        description: isSecurityGuard
          ? `Bypassed security/guard check \`${kw} ${condRaw}:\` -> \`${kw} False:\``
          : `Forced branch \`${kw} ${condRaw}:\` -> \`${kw} False:\``,
        securityContext: secCtx,
      });
      out.push({
        column: condStart + 1,
        endColumn: colonIdx + 1,
        operator: "COND_FORCE_TRUE",
        category: isSecurityGuard ? "security" : "logic",
        severity: isSecurityGuard ? "high" : "medium",
        originalSlice: condRaw,
        mutatedSlice: "True",
        mutatedLine: replaceSpan(raw, condStart, colonIdx, "True"),
        description: `Forced branch \`${kw} ${condRaw}:\` -> \`${kw} True:\``,
        securityContext: secCtx,
      });
    }
  }

  // 2. `raise ...` removal -> `pass`
  const raiseMatch = masked.match(/^(\s*)(raise\b.*)$/);
  if (raiseMatch) {
    const indent = raiseMatch[1] ?? "";
    const stmt = raiseMatch[2] ?? "";
    out.push({
      column: indent.length + 1,
      endColumn: indent.length + stmt.length + 1,
      operator: "SEC_THROW_DROP",
      category: "security",
      severity: "critical",
      originalSlice: raw.slice(indent.length).trim(),
      mutatedSlice: "pass",
      mutatedLine: `${indent}pass`,
      description: "Removed `raise` guard statement (replaced with `pass` — fail-open bug)",
      securityContext: secCtx ?? "error-guard",
    });
  }

  // 3. Boundary operators: <= <-> < , >= <-> >
  const boundaryRe = /(<=|>=|<(?!=|<)|>(?!=|>))/g;
  for (const m of masked.matchAll(boundaryRe)) {
    const idx = m.index ?? -1;
    const op = m[1] ?? "";
    if (idx < 0) continue;
    const before = masked.slice(0, idx);
    if (op === ">" && before.endsWith("-")) continue; // return annotation `->`
    const swapped = op === "<=" ? "<" : op === "<" ? "<=" : op === ">=" ? ">" : ">=";
    out.push({
      column: idx + 1,
      endColumn: idx + op.length + 1,
      operator: "BOUNDARY_SHIFT",
      category: secCtx ? "security" : "boundary",
      severity: secCtx ? "critical" : "high",
      originalSlice: op,
      mutatedSlice: swapped,
      mutatedLine: replaceSpan(raw, idx, idx + op.length, swapped),
      description: `Off-by-one boundary flip \`${op}\` -> \`${swapped}\``,
      securityContext: secCtx,
    });
  }

  // 4. Equality inversion: == <-> !=
  const eqRe = /(?<![=!<>])(==|!=)(?!=)/g;
  for (const m of masked.matchAll(eqRe)) {
    const idx = m.index ?? -1;
    const op = m[1] ?? "";
    if (idx < 0) continue;
    const swapped = op === "==" ? "!=" : "==";
    out.push({
      column: idx + 1,
      endColumn: idx + 3,
      operator: secCtx ? "SEC_EQ_INVERT" : "LOGIC_EQ_INVERT",
      category: secCtx ? "security" : "logic",
      severity: secCtx ? "critical" : "high",
      originalSlice: op,
      mutatedSlice: swapped,
      mutatedLine: replaceSpan(raw, idx, idx + 2, swapped),
      description: `Inverted equality operator \`${op}\` -> \`${swapped}\``,
      securityContext: secCtx,
    });
  }

  // 5. Boolean operators: `and` <-> `or`
  const boolWordRe = /\b(and|or)\b/g;
  for (const m of masked.matchAll(boolWordRe)) {
    const idx = m.index ?? -1;
    const op = m[1] ?? "";
    if (idx < 0) continue;
    const swapped = op === "and" ? "or" : "and";
    out.push({
      column: idx + 1,
      endColumn: idx + op.length + 1,
      operator: "LOGIC_BOOL_SWAP",
      category: secCtx ? "security" : "logic",
      severity: secCtx ? "critical" : "high",
      originalSlice: op,
      mutatedSlice: swapped,
      mutatedLine: replaceSpan(raw, idx, idx + op.length, swapped),
      description: `Swapped logical operator \`${op}\` -> \`${swapped}\``,
      securityContext: secCtx,
    });
  }

  // 6. Arithmetic swaps
  const arithRe = /(?<=\S)\s([+\-*/])\s(?=\S)/g;
  for (const m of masked.matchAll(arithRe)) {
    const op = m[1] ?? "";
    const matchStart = m.index ?? -1;
    if (matchStart < 0) continue;
    const opIdx = matchStart + 1;
    if (op === "+" && (/['"]\s*$/.test(raw.slice(0, opIdx)) || /^\s*['"]/.test(raw.slice(opIdx + 1)))) {
      continue;
    }
    const swapped = op === "+" ? "-" : op === "-" ? "+" : op === "*" ? "/" : "*";
    out.push({
      column: opIdx + 1,
      endColumn: opIdx + 2,
      operator: "ARITH_OP_SWAP",
      category: "arithmetic",
      severity: secCtx ? "high" : "medium",
      originalSlice: op,
      mutatedSlice: swapped,
      mutatedLine: replaceSpan(raw, opIdx, opIdx + 1, swapped),
      description: `Swapped arithmetic operator \`${op}\` -> \`${swapped}\``,
      securityContext: secCtx,
    });
  }

  // 7. Return value sabotage
  const retMatch = masked.match(/^(\s*)return\s+(.+?)\s*$/);
  if (retMatch) {
    const indent = retMatch[1] ?? "";
    const valStart = raw.indexOf("return") + "return".length + 1;
    const exprRaw = raw.slice(valStart).trim();
    if (exprRaw === "True" || exprRaw === "False") {
      const flipped = exprRaw === "True" ? "False" : "True";
      out.push({
        column: valStart + 1,
        endColumn: raw.length + 1,
        operator: secCtx ? "SEC_RETURN_FLIP" : "RETURN_BOOL_FLIP",
        category: secCtx ? "security" : "return",
        severity: secCtx ? "critical" : "high",
        originalSlice: exprRaw,
        mutatedSlice: flipped,
        mutatedLine: `${indent}return ${flipped}`,
        description: `Flipped boolean return \`return ${exprRaw}\` -> \`return ${flipped}\``,
        securityContext: secCtx,
      });
    } else if (exprRaw !== "None" && !exprRaw.endsWith("(") && !exprRaw.endsWith("[") && !exprRaw.endsWith("{")) {
      const numeric = /^\d+(?:\.\d+)?$/.test(exprRaw);
      const rep = numeric ? (exprRaw === "0" ? "1" : "0") : "None";
      out.push({
        column: valStart + 1,
        endColumn: raw.length + 1,
        operator: "RETURN_SABOTAGE",
        category: "return",
        severity: "high",
        originalSlice: exprRaw,
        mutatedSlice: rep,
        mutatedLine: `${indent}return ${rep}`,
        description: `Sabotaged return value \`return ${exprRaw.slice(0, 40)}\` -> \`return ${rep}\``,
        securityContext: secCtx,
      });
    }
  }

  return out;
}

export interface GenerateMutantsOptions {
  allowedLines?: Set<number>;
  maxMutantsPerFile?: number;
}

export function generateMutantsForSource(
  file: string,
  source: string,
  language: Language,
  options: GenerateMutantsOptions = {}
): MutantSite[] {
  const scanned = scanSource(source, language);
  const sites: MutantSite[] = [];
  const seenKeys = new Set<string>();

  for (const line of scanned) {
    if (line.skipLine) continue;
    if (options.allowedLines && !options.allowedLines.has(line.lineNumber)) {
      continue;
    }

    const candidates =
      language === "python"
        ? generatePythonLineMutants(line)
        : generateJsTsLineMutants(line);

    for (const c of candidates) {
      if (c.mutatedLine === line.raw) continue;
      const dedupeKey = `${line.lineNumber}|${c.mutatedLine}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      sites.push({
        id: makeMutantId(file, line.lineNumber, c.operator, line.raw, c.mutatedLine),
        file,
        language,
        line: line.lineNumber,
        column: c.column,
        endColumn: c.endColumn,
        operator: c.operator,
        category: c.category,
        severity: c.severity,
        enclosingSymbol: line.enclosingSymbol,
        originalLine: line.raw,
        mutatedLine: c.mutatedLine,
        originalSlice: c.originalSlice,
        mutatedSlice: c.mutatedSlice,
        description: c.description,
        securityContext: c.securityContext,
      });
    }
  }

  sites.sort((a, b) => {
    const sevDiff = severityRank(a.severity) - severityRank(b.severity);
    if (sevDiff !== 0) return sevDiff;
    if (a.line !== b.line) return a.line - b.line;
    return a.column - b.column;
  });

  if (options.maxMutantsPerFile && sites.length > options.maxMutantsPerFile) {
    return sites.slice(0, options.maxMutantsPerFile);
  }
  return sites;
}

export function applyMutantToSource(source: string, mutant: MutantSite): string {
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);
  const idx = mutant.line - 1;
  if (idx < 0 || idx >= lines.length) {
    throw new Error(`Mutant line ${mutant.line} out of range for ${mutant.file}`);
  }
  lines[idx] = mutant.mutatedLine;
  return lines.join(newline);
}
