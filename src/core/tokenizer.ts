import type { Language } from "../types.js";

export interface ScannedLine {
  lineNumber: number;
  raw: string;
  /** True at index i iff raw[i] is executable code (not inside string, comment, or regex). */
  codeMask: boolean[];
  /** Executable projection where strings/comments/regexes are replaced with spaces of equal length. */
  masked: string;
  /** True if the entire line is a non-executable declaration, log, or annotation. */
  skipLine: boolean;
  /** Best-effort enclosing function, method, or class symbol name. */
  enclosingSymbol: string;
}

const JS_SKIP_LINE_PATTERNS = [
  /^\s*import\s+/,
  /^\s*export\s+type\s+/,
  /^\s*export\s+interface\s+/,
  /^\s*type\s+[A-Za-z_$][\w$]*\s*(?:<[^>]*>)?\s*=/,
  /^\s*interface\s+[A-Za-z_$][\w$]*/,
  /^\s*declare\s+/,
  /^\s*console\.(log|info|warn|debug|trace|dir|table)\s*\(/,
  /^\s*logger\.(log|info|warn|debug|trace)\s*\(/,
  /^\s*\/\//,
  /^\s*\*/,
];

const PY_SKIP_LINE_PATTERNS = [
  /^\s*import\s+/,
  /^\s*from\s+\S+\s+import\s+/,
  /^\s*print\s*\(/,
  /^\s*logging\.(debug|info|warning)\s*\(/,
  /^\s*#/,
  /^\s*@/,
];

const REGEX_PRECEDING_KEYWORDS = new Set([
  "return",
  "case",
  "throw",
  "in",
  "of",
  "typeof",
  "void",
  "delete",
  "yield",
  "await",
  "else",
  "do",
]);

function canStartRegex(maskedLine: string, pos: number): boolean {
  let j = pos - 1;
  while (j >= 0 && /\s/.test(maskedLine[j] ?? "")) j--;
  if (j < 0) return true;
  const ch = maskedLine[j] ?? "";
  if (ch !== "" && "([{:;,=!&|?+-*%^~<>".includes(ch)) return true;
  if (/[A-Za-z0-9_$]/.test(ch)) {
    let start = j;
    while (start > 0 && /[A-Za-z0-9_$]/.test(maskedLine[start - 1] ?? "")) {
      start--;
    }
    const word = maskedLine.slice(start, j + 1);
    return REGEX_PRECEDING_KEYWORDS.has(word);
  }
  return false;
}

function scanJsTs(source: string): ScannedLine[] {
  const rawLines = source.split(/\r?\n/);
  const result: ScannedLine[] = [];

  let inBlockComment = false;
  let templateDepth = 0;
  const templateBraceStack: number[] = [];
  let inTypeBlock = false;
  let typeBraceDepth = 0;

  // Symbol tracking via brace depth
  const symbolStack: Array<{ name: string; depth: number }> = [];
  let braceDepth = 0;

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx++) {
    const raw = rawLines[lineIdx] ?? "";
    const mask: boolean[] = new Array<boolean>(raw.length).fill(false);
    let maskedChars: string[] = new Array<string>(raw.length).fill(" ");

    let inSingle = false;
    let inDouble = false;
    let inRegex = false;
    let inRegexCharClass = false;
    let inLineComment = false;

    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i] ?? "";
      const next = raw[i + 1] ?? "";

      if (inLineComment) {
        continue;
      }

      if (inBlockComment) {
        if (ch === "*" && next === "/") {
          inBlockComment = false;
          i++;
        }
        continue;
      }

      if (inSingle) {
        if (ch === "\\") {
          i++;
        } else if (ch === "'") {
          inSingle = false;
        }
        continue;
      }

      if (inDouble) {
        if (ch === "\\") {
          i++;
        } else if (ch === '"') {
          inDouble = false;
        }
        continue;
      }

      if (inRegex) {
        if (ch === "\\") {
          i++;
        } else if (ch === "[") {
          inRegexCharClass = true;
        } else if (ch === "]") {
          inRegexCharClass = false;
        } else if (ch === "/" && !inRegexCharClass) {
          inRegex = false;
        }
        continue;
      }

      // Inside template string literal body (not inside ${...})
      if (templateDepth > 0 && templateBraceStack.length < templateDepth) {
        if (ch === "\\") {
          i++;
        } else if (ch === "`") {
          templateDepth--;
        } else if (ch === "$" && next === "{") {
          templateBraceStack.push(0);
          i++;
        }
        continue;
      }

      // Normal code state
      if (ch === "/" && next === "/") {
        inLineComment = true;
        break;
      }
      if (ch === "/" && next === "*") {
        inBlockComment = true;
        i++;
        continue;
      }
      if (ch === "'") {
        inSingle = true;
        continue;
      }
      if (ch === '"') {
        inDouble = true;
        continue;
      }
      if (ch === "`") {
        templateDepth++;
        continue;
      }
      if (ch === "/" && next !== "/" && next !== "*" && canStartRegex(maskedChars.join(""), i)) {
        inRegex = true;
        continue;
      }

      if (templateBraceStack.length > 0 && templateBraceStack.length === templateDepth) {
        if (ch === "{") {
          templateBraceStack[templateBraceStack.length - 1] =
            (templateBraceStack[templateBraceStack.length - 1] ?? 0) + 1;
        } else if (ch === "}") {
          const cur = templateBraceStack[templateBraceStack.length - 1] ?? 0;
          if (cur === 0) {
            templateBraceStack.pop();
            continue;
          }
          templateBraceStack[templateBraceStack.length - 1] = cur - 1;
        }
      }

      mask[i] = true;
      maskedChars[i] = ch;
    }

    const masked = maskedChars.join("");

    // Track TypeScript interface / type alias multi-line blocks
    let skipLine = false;
    if (inTypeBlock) {
      skipLine = true;
      for (const ch of masked) {
        if (ch === "{") typeBraceDepth++;
        else if (ch === "}") {
          typeBraceDepth--;
          if (typeBraceDepth <= 0) {
            inTypeBlock = false;
            typeBraceDepth = 0;
          }
        }
      }
    } else if (/^\s*(?:export\s+)?(?:interface\s+|type\s+\w+\s*(?:<[^>]*>)?\s*=\s*\{)/.test(masked)) {
      skipLine = true;
      let delta = 0;
      for (const ch of masked) {
        if (ch === "{") delta++;
        else if (ch === "}") delta--;
      }
      if (delta > 0) {
        inTypeBlock = true;
        typeBraceDepth = delta;
      }
    }

    if (!skipLine) {
      for (const pat of JS_SKIP_LINE_PATTERNS) {
        if (pat.test(masked)) {
          skipLine = true;
          break;
        }
      }
    }

    // Track enclosing symbol (class / function / method / const arrow fn)
    const startBraceDepth = braceDepth;
    let minBraceDepth = braceDepth;
    for (const ch of masked) {
      if (ch === "{") braceDepth++;
      else if (ch === "}") {
        braceDepth = Math.max(0, braceDepth - 1);
        if (braceDepth < minBraceDepth) minBraceDepth = braceDepth;
      }
    }

    // Pop any symbols whose block closed on this line (strictly before pushing a newly opened symbol)
    while (
      symbolStack.length > 0 &&
      (symbolStack[symbolStack.length - 1]?.depth ?? 0) >= minBraceDepth &&
      minBraceDepth < startBraceDepth
    ) {
      symbolStack.pop();
    }

    const symMatch =
      masked.match(/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/) ||
      masked.match(/^\s*(?:export\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/) ||
      masked.match(/^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/) ||
      masked.match(/^\s*(?:public|private|protected|static|async|readonly|\s)*([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?::\s*[^={]+)?\s*\{/);

    const matchedName = symMatch?.[1];
    const isSingleLineArrow = Boolean(
      matchedName && braceDepth === startBraceDepth && masked.includes("=>")
    );

    if (
      matchedName &&
      !["if", "for", "while", "switch", "catch", "else", "return", "new"].includes(matchedName)
    ) {
      if (braceDepth > startBraceDepth) {
        symbolStack.push({ name: matchedName, depth: startBraceDepth });
      }
    }

    const enclosingSymbol = isSingleLineArrow
      ? symbolStack.length > 0
        ? `${symbolStack.map((s) => s.name).join(".")}.${matchedName}`
        : matchedName!
      : symbolStack.length > 0
        ? symbolStack.map((s) => s.name).join(".")
        : "<module>";

    // If a block closed to or below top symbol depth at end of line (e.g. single-line fn `{ return 1; }`)
    while (
      symbolStack.length > 0 &&
      (symbolStack[symbolStack.length - 1]?.depth ?? 0) >= braceDepth
    ) {
      symbolStack.pop();
    }

    result.push({
      lineNumber: lineIdx + 1,
      raw,
      codeMask: mask,
      masked,
      skipLine: skipLine || masked.trim().length === 0,
      enclosingSymbol,
    });
  }

  return result;
}

function scanPython(source: string): ScannedLine[] {
  const rawLines = source.split(/\r?\n/);
  const result: ScannedLine[] = [];

  let tripleQuote: "'''" | '"""' | null = null;
  const symbolStack: Array<{ name: string; indent: number }> = [];

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx++) {
    const raw = rawLines[lineIdx] ?? "";
    const mask: boolean[] = new Array<boolean>(raw.length).fill(false);
    const maskedChars: string[] = new Array<string>(raw.length).fill(" ");

    let inSingle = false;
    let inDouble = false;

    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i] ?? "";
      const tri = raw.slice(i, i + 3);

      if (tripleQuote) {
        if (ch === "\\") {
          i++;
          continue;
        }
        if (tri === tripleQuote) {
          tripleQuote = null;
          i += 2;
        }
        continue;
      }

      if (inSingle) {
        if (ch === "\\") i++;
        else if (ch === "'") inSingle = false;
        continue;
      }

      if (inDouble) {
        if (ch === "\\") i++;
        else if (ch === '"') inDouble = false;
        continue;
      }

      if (ch === "#") {
        break;
      }

      if (tri === "'''" || tri === '"""') {
        tripleQuote = tri;
        i += 2;
        continue;
      }

      if (ch === "'") {
        inSingle = true;
        continue;
      }
      if (ch === '"') {
        inDouble = true;
        continue;
      }

      mask[i] = true;
      maskedChars[i] = ch;
    }

    const masked = maskedChars.join("");
    const trimmed = masked.trim();

    if (trimmed.length > 0) {
      const indent = raw.length - raw.trimStart().length;
      while (symbolStack.length > 0 && (symbolStack[symbolStack.length - 1]?.indent ?? 0) >= indent) {
        symbolStack.pop();
      }
      const defMatch =
        masked.match(/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/) ||
        masked.match(/^\s*class\s+([A-Za-z_]\w*)/);
      if (defMatch?.[1]) {
        symbolStack.push({ name: defMatch[1], indent });
      }
    }

    const enclosingSymbol =
      symbolStack.length > 0
        ? symbolStack.map((s) => s.name).join(".")
        : "<module>";

    let skipLine = trimmed.length === 0;
    if (!skipLine) {
      for (const pat of PY_SKIP_LINE_PATTERNS) {
        if (pat.test(masked)) {
          skipLine = true;
          break;
        }
      }
    }

    result.push({
      lineNumber: lineIdx + 1,
      raw,
      codeMask: mask,
      masked,
      skipLine,
      enclosingSymbol,
    });
  }

  return result;
}

export function scanSource(source: string, language: Language): ScannedLine[] {
  if (language === "python") {
    return scanPython(source);
  }
  return scanJsTs(source);
}
