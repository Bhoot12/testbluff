import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SYMLINK_DIRS = new Set(["node_modules", ".venv", "venv"]);
const SKIP_COPY_DIRS = new Set([
  ".git",
  ".testbluff",
  "coverage",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
]);

function copyWorkspaceIntoSandbox(srcDir: string, destDir: string): void {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);

    if (entry.isDirectory()) {
      if (SKIP_COPY_DIRS.has(entry.name)) continue;
      if (SYMLINK_DIRS.has(entry.name)) {
        try {
          const linkType = process.platform === "win32" ? "junction" : "dir";
          fs.symlinkSync(srcPath, destPath, linkType);
          continue;
        } catch {
          // Fall back to regular copy if symlinks/junctions are disallowed
        }
      }
      copyWorkspaceIntoSandbox(srcPath, destPath);
    } else if (entry.isSymbolicLink()) {
      try {
        const target = fs.readlinkSync(srcPath);
        fs.symlinkSync(target, destPath);
      } catch {
        // Ignore broken symlinks
      }
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export interface CommandRunResult {
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  output: string;
}

function killProcessTree(pid: number): void {
  try {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
        stdio: "ignore",
        timeout: 3000,
      });
    } else {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        process.kill(pid, "SIGKILL");
      }
    }
  } catch {
    // Process already exited
  }
}

export function executeCommand(
  command: string,
  cwd: string,
  timeoutMs: number
): Promise<CommandRunResult> {
  return new Promise((resolve) => {
    const start = Date.now();
    const isWin = process.platform === "win32";
    const cleanEnv: NodeJS.ProcessEnv = { ...process.env };
    delete cleanEnv["NODE_TEST_CONTEXT"];
    delete cleanEnv["JEST_WORKER_ID"];
    delete cleanEnv["VITEST_WORKER_ID"];
    delete cleanEnv["VITEST_POOL_ID"];
    delete cleanEnv["PYTEST_CURRENT_TEST"];

    const child = spawn(command, {
      cwd,
      shell: true,
      detached: !isWin,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...cleanEnv,
        CI: "true",
        FORCE_COLOR: "0",
        NO_COLOR: "1",
        TESTBLUFF_SANDBOX: "1",
      },
    });

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const MAX_CAPTURE = 16_384;

    const onData = (buf: Buffer): void => {
      if (totalBytes < MAX_CAPTURE) {
        chunks.push(buf.subarray(0, MAX_CAPTURE - totalBytes));
        totalBytes += buf.length;
      }
    };

    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);

    let timedOut = false;
    let settled = false;

    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid) killProcessTree(child.pid);
    }, timeoutMs);

    const finish = (exitCode: number | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        exitCode,
        timedOut,
        durationMs: Date.now() - start,
        output: Buffer.concat(chunks).toString("utf8").trim(),
      });
    };

    child.on("error", () => finish(1));
    child.on("close", (code) => finish(code));
  });
}

export class SandboxSlot {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  writeRelative(relPath: string, content: string): void {
    const abs = path.join(this.dir, relPath);
    fs.writeFileSync(abs, content, "utf8");
  }

  run(command: string, timeoutMs: number): Promise<CommandRunResult> {
    return executeCommand(command, this.dir, timeoutMs);
  }
}

export class SandboxPool {
  readonly baseTempDir: string;
  readonly slots: SandboxSlot[];

  private constructor(baseTempDir: string, slots: SandboxSlot[]) {
    this.baseTempDir = baseTempDir;
    this.slots = slots;
  }

  static create(sourceRootDir: string, count: number): SandboxPool {
    const id = crypto.randomBytes(6).toString("hex");
    const baseTempDir = path.join(os.tmpdir(), `testbluff-${id}`);
    fs.mkdirSync(baseTempDir, { recursive: true });

    const slots: SandboxSlot[] = [];
    for (let i = 0; i < count; i++) {
      const slotDir = path.join(baseTempDir, `slot-${i}`);
      copyWorkspaceIntoSandbox(sourceRootDir, slotDir);
      slots.push(new SandboxSlot(slotDir));
    }

    return new SandboxPool(baseTempDir, slots);
  }

  cleanup(): void {
    try {
      fs.rmSync(this.baseTempDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup on Windows file locks
    }
  }
}
