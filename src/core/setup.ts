import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type AgentTarget = "codex" | "claude" | "cursor" | "antigravity" | "hook";

export interface SetupOptions {
  /** Repository/project root where project-scoped configs & git hooks live. */
  projectRoot: string;
  /** User home directory (overridable for hermetic tests). */
  homeDir?: string;
  /** Absolute path to built `dist/cli.js`. */
  cliPath: string;
  /** Absolute path to `skills/testbluff/SKILL.md`. */
  skillSourcePath: string;
  /** Explicit list of targets; when omitted, auto-detects installed agents + git repo. */
  targets?: AgentTarget[];
  /** Use `npx -y testbluff mcp` instead of local `node <cliPath> mcp`. */
  useNpx?: boolean;
  /** Preview changes without writing any files. */
  dryRun?: boolean;
  /** Remove TestBluff entries cleanly instead of installing. */
  uninstall?: boolean;
}

export interface SetupActionResult {
  target: AgentTarget;
  file: string;
  action: "created" | "updated" | "unchanged" | "removed" | "skipped";
  detail: string;
}

export interface SetupSummary {
  detectedTargets: AgentTarget[];
  dryRun: boolean;
  uninstall: boolean;
  results: SetupActionResult[];
}

const HOOK_START = "# >>> testbluff pre-commit >>>";
const HOOK_END = "# <<< testbluff pre-commit <<<";
const TOML_START = "# >>> testbluff mcp >>>";
const TOML_END = "# <<< testbluff mcp <<<";

const CURSOR_RULE_CONTENT = `---
description: Enforce honest test verification with TestBluff before claiming tests pass
globs: ["**/*.test.*", "**/*.spec.*", "**/tests/**/*", "**/test_*.py", "**/*_test.py"]
alwaysApply: true
---

# TestBluff Honesty Rule

Before claiming a fix, feature, or refactor is complete or "all tests pass":
1. Call \`testbluff_audit_theater\` to ensure zero fake-green test patterns (zero-assertion tests, \`expect(true).toBe(true)\`, swallowed \`catch {}\`, skipped tests, or deleted assertions).
2. Call \`testbluff_run_autopsy\` on modified files (\`diff_base: "HEAD"\`) to catch surviving security guards and boundary bugs.
3. For every surviving critical/high mutant, add a real discriminating test and confirm with \`testbluff_verify_kill\`.
`;

function mcpServerSpec(cliPath: string, useNpx: boolean): { command: string; args: string[] } {
  if (useNpx) {
    return { command: "npx", args: ["-y", "testbluff", "mcp"] };
  }
  return { command: "node", args: [cliPath.replace(/\\/g, "/"), "mcp"] };
}

function readJsonSafe(filePath: string): Record<string, unknown> {
  if (!fs.existsSync(filePath)) return {};
  try {
    const raw = fs.readFileSync(filePath, "utf8").trim();
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function writeWithBackup(filePath: string, content: string, dryRun: boolean): "created" | "updated" | "unchanged" {
  const exists = fs.existsSync(filePath);
  if (exists) {
    const current = fs.readFileSync(filePath, "utf8");
    if (current === content) return "unchanged";
    if (!dryRun) {
      fs.copyFileSync(filePath, `${filePath}.testbluff.bak`);
      fs.writeFileSync(filePath, content, "utf8");
    }
    return "updated";
  }
  if (!dryRun) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content, "utf8");
  }
  return "created";
}

function mergeJsonMcpConfig(
  target: AgentTarget,
  filePath: string,
  spec: { command: string; args: string[] },
  dryRun: boolean,
  uninstall: boolean
): SetupActionResult {
  const exists = fs.existsSync(filePath);
  if (uninstall) {
    if (!exists) {
      return { target, file: filePath, action: "unchanged", detail: "Config file not present" };
    }
    const obj = readJsonSafe(filePath);
    const servers = obj["mcpServers"] as Record<string, unknown> | undefined;
    if (!servers || !("testbluff" in servers)) {
      return { target, file: filePath, action: "unchanged", detail: "No testbluff entry found" };
    }
    delete servers["testbluff"];
    const next = JSON.stringify(obj, null, 2) + "\n";
    if (!dryRun) {
      fs.copyFileSync(filePath, `${filePath}.testbluff.bak`);
      fs.writeFileSync(filePath, next, "utf8");
    }
    return { target, file: filePath, action: "removed", detail: "Removed mcpServers.testbluff" };
  }

  const obj = readJsonSafe(filePath);
  const existingServers =
    obj["mcpServers"] && typeof obj["mcpServers"] === "object" && !Array.isArray(obj["mcpServers"])
      ? { ...(obj["mcpServers"] as Record<string, unknown>) }
      : {};
  existingServers["testbluff"] = {
    command: spec.command,
    args: spec.args,
  };
  obj["mcpServers"] = existingServers;

  const next = JSON.stringify(obj, null, 2) + "\n";
  const action = writeWithBackup(filePath, next, dryRun);
  return {
    target,
    file: filePath,
    action,
    detail: action === "unchanged" ? "Already configured" : "Configured mcpServers.testbluff",
  };
}

function mergeCodexToml(
  filePath: string,
  spec: { command: string; args: string[] },
  dryRun: boolean,
  uninstall: boolean
): SetupActionResult {
  const exists = fs.existsSync(filePath);
  const current = exists ? fs.readFileSync(filePath, "utf8") : "";

  const stripBlock = (text: string): string => {
    const blockRe = new RegExp(`\\r?\\n?${TOML_START}[\\s\\S]*?${TOML_END}\\r?\\n?`, "g");
    return text.replace(blockRe, "\n").replace(/\n{3,}/g, "\n\n").trimEnd();
  };

  if (uninstall) {
    if (!exists || (!current.includes(TOML_START) && !current.includes("[mcp_servers.testbluff]"))) {
      return { target: "codex", file: filePath, action: "unchanged", detail: "No testbluff entry in config.toml" };
    }
    const cleaned = stripBlock(current) + "\n";
    if (!dryRun) {
      fs.copyFileSync(filePath, `${filePath}.testbluff.bak`);
      fs.writeFileSync(filePath, cleaned, "utf8");
    }
    return { target: "codex", file: filePath, action: "removed", detail: "Removed [mcp_servers.testbluff]" };
  }

  const argsToml = spec.args.map((a) => JSON.stringify(a)).join(", ");
  const block = [
    TOML_START,
    "[mcp_servers.testbluff]",
    `command = ${JSON.stringify(spec.command)}`,
    `args = [${argsToml}]`,
    TOML_END,
  ].join("\n");

  // If already manually defined without markers, leave untouched to avoid duplicate TOML tables
  if (current.includes("[mcp_servers.testbluff]") && !current.includes(TOML_START)) {
    return {
      target: "codex",
      file: filePath,
      action: "unchanged",
      detail: "[mcp_servers.testbluff] already defined manually",
    };
  }

  const base = current.includes(TOML_START) ? stripBlock(current) : current.trimEnd();
  const next = base ? `${base}\n\n${block}\n` : `${block}\n`;
  const action = writeWithBackup(filePath, next, dryRun);
  return {
    target: "codex",
    file: filePath,
    action,
    detail: action === "unchanged" ? "Already configured" : "Configured [mcp_servers.testbluff] in config.toml",
  };
}

function installSkillFile(
  target: AgentTarget,
  destSkillPath: string,
  skillSourcePath: string,
  dryRun: boolean,
  uninstall: boolean
): SetupActionResult {
  if (uninstall) {
    if (!fs.existsSync(destSkillPath)) {
      return { target, file: destSkillPath, action: "unchanged", detail: "Skill file not present" };
    }
    if (!dryRun) {
      fs.rmSync(destSkillPath, { force: true });
    }
    return { target, file: destSkillPath, action: "removed", detail: "Removed SKILL.md" };
  }

  if (!fs.existsSync(skillSourcePath)) {
    return { target, file: destSkillPath, action: "skipped", detail: "Source SKILL.md not found" };
  }

  const content = fs.readFileSync(skillSourcePath, "utf8");
  const action = writeWithBackup(destSkillPath, content, dryRun);
  return {
    target,
    file: destSkillPath,
    action,
    detail: action === "unchanged" ? "Skill already up to date" : "Installed testbluff SKILL.md",
  };
}

function installGitHook(
  projectRoot: string,
  cliPath: string,
  useNpx: boolean,
  dryRun: boolean,
  uninstall: boolean
): SetupActionResult {
  const gitDir = path.join(projectRoot, ".git");
  const hookPath = path.join(gitDir, "hooks", "pre-commit");

  if (!fs.existsSync(gitDir)) {
    return { target: "hook", file: hookPath, action: "skipped", detail: "Not a git repository (.git not found)" };
  }

  const exists = fs.existsSync(hookPath);
  const current = exists ? fs.readFileSync(hookPath, "utf8") : "";
  const blockRe = new RegExp(`\\r?\\n?${HOOK_START}[\\s\\S]*?${HOOK_END}\\r?\\n?`, "g");

  if (uninstall) {
    if (!exists || !current.includes(HOOK_START)) {
      return { target: "hook", file: hookPath, action: "unchanged", detail: "No testbluff git hook found" };
    }
    const stripped = current.replace(blockRe, "\n").trim();
    if (!dryRun) {
      if (!stripped || stripped === "#!/bin/sh" || stripped === "#!/usr/bin/env sh") {
        fs.rmSync(hookPath, { force: true });
      } else {
        fs.writeFileSync(hookPath, stripped + "\n", "utf8");
      }
    }
    return { target: "hook", file: hookPath, action: "removed", detail: "Removed testbluff pre-commit hook" };
  }

  const cmd = useNpx
    ? "npx -y testbluff audit . --fail-under 100"
    : `node "${cliPath.replace(/\\/g, "/")}" audit . --fail-under 100`;

  const hookBlock = [
    HOOK_START,
    "# Automatically block AI test theater & deleted assertions before commit (<200ms)",
    cmd,
    HOOK_END,
  ].join("\n");

  const base = current.includes(HOOK_START) ? current.replace(blockRe, "\n").trimEnd() : current.trimEnd();
  const next = base
    ? `${base}\n\n${hookBlock}\n`
    : `#!/bin/sh\nset -e\n\n${hookBlock}\n`;

  const action = writeWithBackup(hookPath, next, dryRun);
  if (!dryRun && fs.existsSync(hookPath)) {
    try {
      fs.chmodSync(hookPath, 0o755);
    } catch {
      // Windows chmod is a no-op
    }
  }
  return {
    target: "hook",
    file: hookPath,
    action,
    detail: action === "unchanged" ? "Pre-commit hook already installed" : "Installed fast pre-commit honesty gate",
  };
}

export function detectInstalledTargets(projectRoot: string, homeDir: string): AgentTarget[] {
  const detected: AgentTarget[] = [];
  if (fs.existsSync(path.join(homeDir, ".codex")) || fs.existsSync(path.join(projectRoot, ".codex"))) {
    detected.push("codex");
  }
  if (
    fs.existsSync(path.join(homeDir, ".claude")) ||
    fs.existsSync(path.join(projectRoot, ".mcp.json")) ||
    fs.existsSync(path.join(projectRoot, ".claude"))
  ) {
    detected.push("claude");
  }
  if (fs.existsSync(path.join(homeDir, ".cursor")) || fs.existsSync(path.join(projectRoot, ".cursor"))) {
    detected.push("cursor");
  }
  if (fs.existsSync(path.join(homeDir, ".gemini", "antigravity")) || fs.existsSync(path.join(homeDir, ".gemini"))) {
    detected.push("antigravity");
  }
  if (fs.existsSync(path.join(projectRoot, ".git"))) {
    detected.push("hook");
  }
  // If none of the agent folders exist yet, default to wiring project-local Claude + Codex + Cursor cleanly
  if (detected.length === 0) {
    return ["codex", "claude", "cursor"];
  }
  return detected;
}

export function runAutoSetup(options: SetupOptions): SetupSummary {
  const homeDir = options.homeDir ?? os.homedir();
  const projectRoot = path.resolve(options.projectRoot);
  const dryRun = Boolean(options.dryRun);
  const uninstall = Boolean(options.uninstall);
  const useNpx = Boolean(options.useNpx);
  const spec = mcpServerSpec(options.cliPath, useNpx);

  const targets =
    options.targets && options.targets.length > 0
      ? options.targets
      : detectInstalledTargets(projectRoot, homeDir);

  const results: SetupActionResult[] = [];

  for (const target of targets) {
    if (target === "codex") {
      results.push(
        mergeCodexToml(path.join(homeDir, ".codex", "config.toml"), spec, dryRun, uninstall)
      );
      results.push(
        installSkillFile(
          "codex",
          path.join(homeDir, ".codex", "skills", "testbluff", "SKILL.md"),
          options.skillSourcePath,
          dryRun,
          uninstall
        )
      );
    } else if (target === "claude") {
      results.push(
        mergeJsonMcpConfig("claude", path.join(projectRoot, ".mcp.json"), spec, dryRun, uninstall)
      );
      results.push(
        installSkillFile(
          "claude",
          path.join(homeDir, ".claude", "skills", "testbluff", "SKILL.md"),
          options.skillSourcePath,
          dryRun,
          uninstall
        )
      );
    } else if (target === "cursor") {
      results.push(
        mergeJsonMcpConfig(
          "cursor",
          path.join(projectRoot, ".cursor", "mcp.json"),
          spec,
          dryRun,
          uninstall
        )
      );
      const rulePath = path.join(projectRoot, ".cursor", "rules", "testbluff.mdc");
      if (uninstall) {
        if (fs.existsSync(rulePath)) {
          if (!dryRun) fs.rmSync(rulePath, { force: true });
          results.push({ target: "cursor", file: rulePath, action: "removed", detail: "Removed Cursor rule" });
        } else {
          results.push({ target: "cursor", file: rulePath, action: "unchanged", detail: "Cursor rule not present" });
        }
      } else {
        const action = writeWithBackup(rulePath, CURSOR_RULE_CONTENT, dryRun);
        results.push({
          target: "cursor",
          file: rulePath,
          action,
          detail: action === "unchanged" ? "Cursor rule already up to date" : "Installed Cursor always-apply rule",
        });
      }
    } else if (target === "antigravity") {
      results.push(
        mergeJsonMcpConfig(
          "antigravity",
          path.join(homeDir, ".gemini", "antigravity", "mcp_config.json"),
          spec,
          dryRun,
          uninstall
        )
      );
      results.push(
        installSkillFile(
          "antigravity",
          path.join(homeDir, ".gemini", "config", "skills", "testbluff", "SKILL.md"),
          options.skillSourcePath,
          dryRun,
          uninstall
        )
      );
    } else if (target === "hook") {
      results.push(installGitHook(projectRoot, options.cliPath, useNpx, dryRun, uninstall));
    }
  }

  return {
    detectedTargets: targets,
    dryRun,
    uninstall,
    results,
  };
}
