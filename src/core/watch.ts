import fs from "node:fs";
import path from "node:path";
import type { AutopsyReport } from "../types.js";
import { detectLanguage, isTestFile } from "./discovery.js";
import { runAutopsy } from "./engine.js";

export interface WatchOptions {
  rootDir: string;
  targets?: string[];
  runnerCommand?: string;
  concurrency?: number;
  maxMutants?: number;
  debounceMs?: number;
  auditOnly?: boolean;
  onReport: (report: AutopsyReport, changedFile: string) => void;
  onError?: (err: Error, changedFile: string) => void;
}

export interface WatchHandle {
  close: () => void;
  trigger: (changedFile: string) => Promise<void>;
}

const IGNORED_PATH_PARTS = new Set([
  "node_modules",
  ".git",
  "dist",
  "dist-test",
  "build",
  ".testbluff",
  "coverage",
  "__pycache__",
  ".venv",
  "venv",
  "docs",
]);

function shouldWatchFile(relPath: string): boolean {
  const parts = relPath.replace(/\\/g, "/").split("/");
  if (parts.some((p) => IGNORED_PATH_PARTS.has(p))) return false;
  return detectLanguage(relPath) !== null;
}

export function startWatchMode(options: WatchOptions): WatchHandle {
  const rootDir = path.resolve(options.rootDir);
  const debounceMs = options.debounceMs ?? 350;
  let timer: NodeJS.Timeout | null = null;
  let running = false;
  let pendingFile: string | null = null;
  let closed = false;

  const runForFile = async (relFile: string): Promise<void> => {
    if (closed) return;
    if (running) {
      pendingFile = relFile;
      return;
    }
    running = true;
    try {
      const testEdited = isTestFile(relFile);
      const mode = options.auditOnly || testEdited ? "audit" : "run";
      const report = await runAutopsy({
        rootDir,
        targets: mode === "audit" ? options.targets : [relFile],
        mode,
        runnerCommand: options.runnerCommand,
        concurrency: options.concurrency ?? 2,
        maxMutants: options.maxMutants ?? 16,
      });
      options.onReport(report, relFile);
    } catch (err) {
      options.onError?.(err instanceof Error ? err : new Error(String(err)), relFile);
    } finally {
      running = false;
      if (pendingFile && !closed) {
        const next = pendingFile;
        pendingFile = null;
        void runForFile(next);
      }
    }
  };

  // Watch root directory recursively (Node 20+ supports recursive fs.watch on Windows, macOS, and Linux)
  const watcher = fs.watch(rootDir, { recursive: true }, (_eventType, filename) => {
    if (closed || !filename) return;
    const rel = String(filename).replace(/\\/g, "/");
    if (!shouldWatchFile(rel)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      void runForFile(rel);
    }, debounceMs);
  });

  return {
    trigger: runForFile,
    close: () => {
      closed = true;
      if (timer) clearTimeout(timer);
      try {
        watcher.close();
      } catch {
        // ignore
      }
    },
  };
}
