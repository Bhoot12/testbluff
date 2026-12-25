import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Language, RunnerInfo } from "../types.js";

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "dist-test",
  "build",
  "out",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".testbluff",
  "coverage",
  ".venv",
  "venv",
  "env",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  ".tox",
  "target",
  "vendor",
]);

const JS_EXTS = new Set([".js", ".mjs", ".cjs", ".jsx"]);
const TS_EXTS = new Set([".ts", ".mts", ".cts", ".tsx"]);
const PY_EXTS = new Set([".py"]);

export function detectLanguage(filePath: string): Language | null {
  const ext = path.extname(filePath).toLowerCase();
  if (JS_EXTS.has(ext)) return "javascript";
  if (TS_EXTS.has(ext)) return "typescript";
  if (PY_EXTS.has(ext)) return "python";
  return null;
}

export function isTestFile(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, "/").toLowerCase();
  const base = path.posix.basename(normalized);
  if (
    normalized.includes("/__tests__/") ||
    normalized.startsWith("__tests__/") ||
    normalized.includes("/tests/") ||
    normalized.startsWith("tests/") ||
    normalized.includes("/test/") ||
    normalized.startsWith("test/")
  ) {
    return true;
  }
  if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(base)) return true;
  if (/^test_.*\.py$/.test(base) || /_test\.py$/.test(base) || base === "conftest.py") {
    return true;
  }
  return false;
}

export function isConfigOrDeclarationFile(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, "/").toLowerCase();
  const base = path.posix.basename(normalized);
  if (base.endsWith(".d.ts") || base.endsWith(".d.mts") || base.endsWith(".d.cts")) return true;
  if (/^(vite|vitest|jest|eslint|prettier|webpack|rollup|tailwind|postcss|babel|next)\.config\./.test(base)) {
    return true;
  }
  if (base === "setup.py" || base === "manage.py") return true;
  return false;
}

export interface DiscoveredRepo {
  sourceFiles: string[];
  testFiles: string[];
}

export function discoverFiles(rootDir: string, targets?: string[]): DiscoveredRepo {
  const sourceFiles: string[] = [];
  const testFiles: string[] = [];

  const visit = (absPath: string, forceInclude: boolean): void => {
    if (!fs.existsSync(absPath)) return;
    const stat = fs.statSync(absPath);
    if (stat.isDirectory()) {
      const base = path.basename(absPath);
      if (!forceInclude && IGNORED_DIRS.has(base)) return;
      for (const entry of fs.readdirSync(absPath, { withFileTypes: true })) {
        if (entry.isDirectory() && IGNORED_DIRS.has(entry.name)) continue;
        visit(path.join(absPath, entry.name), false);
      }
      return;
    }

    const rel = path.relative(rootDir, absPath).replace(/\\/g, "/");
    const lang = detectLanguage(rel);
    if (!lang) return;
    if (isTestFile(rel)) {
      testFiles.push(rel);
    } else if (!isConfigOrDeclarationFile(rel)) {
      sourceFiles.push(rel);
    }
  };

  if (targets && targets.length > 0) {
    for (const target of targets) {
      const abs = path.isAbsolute(target) ? target : path.resolve(rootDir, target);
      visit(abs, true);
    }
    // Always also discover test files across repo for theater auditing
    if (testFiles.length === 0) {
      const allTests: string[] = [];
      const findTests = (dir: string): void => {
        if (!fs.existsSync(dir)) return;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (entry.isDirectory()) {
            if (!IGNORED_DIRS.has(entry.name)) {
              findTests(path.join(dir, entry.name));
            }
          } else {
            const rel = path.relative(rootDir, path.join(dir, entry.name)).replace(/\\/g, "/");
            if (detectLanguage(rel) && isTestFile(rel)) {
              allTests.push(rel);
            }
          }
        }
      };
      findTests(rootDir);
      testFiles.push(...allTests);
    }
  } else {
    visit(rootDir, true);
  }

  sourceFiles.sort();
  testFiles.sort();
  return {
    sourceFiles: [...new Set(sourceFiles)],
    testFiles: [...new Set(testFiles)],
  };
}

export function detectRunner(rootDir: string, overrideCommand?: string): RunnerInfo | null {
  if (overrideCommand && overrideCommand.trim().length > 0) {
    return {
      name: "custom",
      command: overrideCommand.trim(),
      detectedFrom: "--runner flag",
      language: "custom",
    };
  }

  const pkgPath = path.join(rootDir, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
        scripts?: Record<string, string>;
        devDependencies?: Record<string, string>;
        dependencies?: Record<string, string>;
      };
      const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
      const testScript = pkg.scripts?.test ?? "";

      if (testScript && !testScript.includes("no test specified")) {
        if (testScript.includes("vitest")) {
          return {
            name: "vitest",
            command: "npx vitest run",
            detectedFrom: "package.json scripts.test",
            language: "js",
          };
        }
        if (testScript.includes("jest")) {
          return {
            name: "jest",
            command: "npx jest --ci",
            detectedFrom: "package.json scripts.test",
            language: "js",
          };
        }
        return {
          name: "npm test",
          command: "npm test",
          detectedFrom: "package.json scripts.test",
          language: "js",
        };
      }

      if (deps["vitest"]) {
        return {
          name: "vitest",
          command: "npx vitest run",
          detectedFrom: "package.json devDependencies",
          language: "js",
        };
      }
      if (deps["jest"]) {
        return {
          name: "jest",
          command: "npx jest --ci",
          detectedFrom: "package.json devDependencies",
          language: "js",
        };
      }
    } catch {
      // fall through
    }
  }

  // Check for Python project
  const hasPyProject =
    fs.existsSync(path.join(rootDir, "pyproject.toml")) ||
    fs.existsSync(path.join(rootDir, "pytest.ini")) ||
    fs.existsSync(path.join(rootDir, "requirements.txt")) ||
    fs.existsSync(path.join(rootDir, "tests"));

  const discovered = discoverFiles(rootDir);
  const hasPyTests = discovered.testFiles.some((f) => f.endsWith(".py"));
  const hasJsTests = discovered.testFiles.some((f) => /\.[cm]?[jt]sx?$/.test(f));

  if (hasJsTests) {
    return {
      name: "node:test",
      command: "node --test",
      detectedFrom: "JS/TS test files",
      language: "js",
    };
  }

  if (hasPyTests || hasPyProject) {
    // Resolve cross-platform Python binary (`python3` on POSIX, `python` on Windows/conda)
    let pyBin = "python";
    for (const candidate of process.platform === "win32" ? ["python", "python3"] : ["python3", "python"]) {
      try {
        execFileSync(candidate, ["--version"], { cwd: rootDir, stdio: "ignore", timeout: 2500 });
        pyBin = candidate;
        break;
      } catch {
        // try next
      }
    }
    // Prefer pytest if installed, else stdlib unittest
    try {
      execFileSync(pyBin, ["-m", "pytest", "--version"], {
        cwd: rootDir,
        stdio: "ignore",
        timeout: 3000,
      });
      return {
        name: "pytest",
        command: `${pyBin} -m pytest -q`,
        detectedFrom: "Python tests + pytest",
        language: "python",
      };
    } catch {
      return {
        name: "unittest",
        command: `${pyBin} -m unittest discover -s .`,
        detectedFrom: "Python stdlib unittest",
        language: "python",
      };
    }
  }

  return null;
}

export interface GitDiffData {
  changedLinesByFile: Map<string, Set<number>>;
  rawDiff: string;
  baseRef: string;
}

export function getGitDiff(rootDir: string, baseRef?: string): GitDiffData {
  const changedLinesByFile = new Map<string, Set<number>>();
  let rawDiff = "";
  const resolvedBase = baseRef ?? "HEAD";

  try {
    const args = baseRef
      ? ["diff", "-U0", `${baseRef}...HEAD`]
      : ["diff", "-U0", "HEAD"];
    rawDiff = execFileSync("git", args, {
      cwd: rootDir,
      encoding: "utf8",
      maxBuffer: 15 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    try {
      // Fallback: staged + unstaged diff or diff against previous commit
      rawDiff = execFileSync("git", ["diff", "-U0"], {
        cwd: rootDir,
        encoding: "utf8",
        maxBuffer: 15 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch {
      rawDiff = "";
    }
  }

  parseUnifiedDiffIntoLines(rawDiff, changedLinesByFile);
  return { changedLinesByFile, rawDiff, baseRef: resolvedBase };
}

export function parseUnifiedDiffIntoLines(
  rawDiff: string,
  target: Map<string, Set<number>>
): void {
  let currentFile: string | null = null;
  for (const line of rawDiff.split(/\r?\n/)) {
    if (line.startsWith("+++ b/")) {
      currentFile = line.slice(6).trim().replace(/\\/g, "/");
      continue;
    }
    if (line.startsWith("+++ /dev/null")) {
      currentFile = null;
      continue;
    }
    if (currentFile && line.startsWith("@@")) {
      const m = line.match(/\+(\d+)(?:,(\d+))?/);
      if (m?.[1]) {
        const start = Number.parseInt(m[1], 10);
        const count = m[2] !== undefined ? Number.parseInt(m[2], 10) : 1;
        if (count > 0) {
          let set = target.get(currentFile);
          if (!set) {
            set = new Set<number>();
            target.set(currentFile, set);
          }
          for (let ln = start; ln < start + count; ln++) {
            set.add(ln);
          }
        }
      }
    }
  }
}
