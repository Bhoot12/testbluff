import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { detectInstalledTargets, runAutoSetup } from "../src/core/setup.js";
import { startWatchMode } from "../src/core/watch.js";
import type { AutopsyReport } from "../src/types.js";

describe("one-command agent auto-setup & watch mode", () => {
  it("auto-wires Codex, Claude Code, Cursor, Antigravity, and Git hook while preserving existing configs and uninstalls cleanly", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "testbluff-setup-"));
    const homeDir = path.join(tmp, "home");
    const projectRoot = path.join(tmp, "project");
    const cliPath = path.join(tmp, "testbluff", "dist", "cli.js");
    const skillSourcePath = path.resolve(process.cwd(), "skills", "testbluff", "SKILL.md");

    try {
      // Seed realistic existing agent folders & configs
      fs.mkdirSync(path.join(homeDir, ".codex"), { recursive: true });
      fs.writeFileSync(
        path.join(homeDir, ".codex", "config.toml"),
        `model = "gpt-5"\n\n[mcp_servers.other]\ncommand = "echo"\nargs = ["hi"]\n`
      );

      fs.mkdirSync(path.join(homeDir, ".claude"), { recursive: true });
      fs.mkdirSync(path.join(homeDir, ".cursor"), { recursive: true });
      fs.mkdirSync(path.join(homeDir, ".gemini", "antigravity"), { recursive: true });
      fs.writeFileSync(
        path.join(homeDir, ".gemini", "antigravity", "mcp_config.json"),
        JSON.stringify({ mcpServers: { existing: { command: "node", args: ["a.js"] } } }, null, 2)
      );

      fs.mkdirSync(path.join(projectRoot, ".git", "hooks"), { recursive: true });
      fs.writeFileSync(
        path.join(projectRoot, ".git", "hooks", "pre-commit"),
        "#!/bin/sh\necho existing-hook\n"
      );

      // 1. Auto-detects all 5 integrations
      const detected = detectInstalledTargets(projectRoot, homeDir);
      assert.deepStrictEqual(detected, ["codex", "claude", "cursor", "antigravity", "hook"]);

      // 2. Dry-run makes ZERO modifications
      const dry = runAutoSetup({
        projectRoot,
        homeDir,
        cliPath,
        skillSourcePath,
        dryRun: true,
      });
      assert.strictEqual(dry.dryRun, true);
      assert.strictEqual(fs.existsSync(path.join(projectRoot, ".mcp.json")), false);

      // 3. Real install wires all 5 targets cleanly
      const installed = runAutoSetup({
        projectRoot,
        homeDir,
        cliPath,
        skillSourcePath,
      });
      assert.ok(installed.results.length >= 9);

      // Verify Codex TOML kept existing config + added testbluff + created backup
      const codexToml = fs.readFileSync(path.join(homeDir, ".codex", "config.toml"), "utf8");
      assert.ok(codexToml.includes('[mcp_servers.other]'));
      assert.ok(codexToml.includes('[mcp_servers.testbluff]'));
      assert.strictEqual(fs.existsSync(path.join(homeDir, ".codex", "config.toml.testbluff.bak")), true);
      assert.strictEqual(fs.existsSync(path.join(homeDir, ".codex", "skills", "testbluff", "SKILL.md")), true);

      // Verify Antigravity JSON preserved existing MCP server + added testbluff
      const agyCfg = JSON.parse(
        fs.readFileSync(path.join(homeDir, ".gemini", "antigravity", "mcp_config.json"), "utf8")
      ) as { mcpServers: Record<string, unknown> };
      assert.ok(agyCfg.mcpServers["existing"]);
      assert.ok(agyCfg.mcpServers["testbluff"]);
      assert.strictEqual(
        fs.existsSync(path.join(homeDir, ".gemini", "config", "skills", "testbluff", "SKILL.md")),
        true
      );

      // Verify Claude .mcp.json + Cursor rule
      const claudeCfg = JSON.parse(fs.readFileSync(path.join(projectRoot, ".mcp.json"), "utf8")) as {
        mcpServers: Record<string, { command: string; args: string[] }>;
      };
      assert.strictEqual(claudeCfg.mcpServers["testbluff"]!.command, "node");
      assert.strictEqual(fs.existsSync(path.join(projectRoot, ".cursor", "rules", "testbluff.mdc")), true);

      // Verify Git hook preserved existing command + appended testbluff
      const hookText = fs.readFileSync(path.join(projectRoot, ".git", "hooks", "pre-commit"), "utf8");
      assert.ok(hookText.includes("echo existing-hook"));
      assert.ok(hookText.includes("audit . --fail-under 100"));

      // 4. Idempotent second run changes nothing
      const second = runAutoSetup({
        projectRoot,
        homeDir,
        cliPath,
        skillSourcePath,
      });
      assert.strictEqual(
        second.results.every((r) => r.action === "unchanged"),
        true
      );

      // 5. Uninstall cleanly removes ONLY testbluff entries while keeping existing user config/hooks
      const removed = runAutoSetup({
        projectRoot,
        homeDir,
        cliPath,
        skillSourcePath,
        uninstall: true,
      });
      assert.ok(removed.results.some((r) => r.action === "removed"));

      const codexAfter = fs.readFileSync(path.join(homeDir, ".codex", "config.toml"), "utf8");
      assert.ok(codexAfter.includes("[mcp_servers.other]"));
      assert.strictEqual(codexAfter.includes("[mcp_servers.testbluff]"), false);

      const agyAfter = JSON.parse(
        fs.readFileSync(path.join(homeDir, ".gemini", "antigravity", "mcp_config.json"), "utf8")
      ) as { mcpServers: Record<string, unknown> };
      assert.ok(agyAfter.mcpServers["existing"]);
      assert.strictEqual("testbluff" in agyAfter.mcpServers, false);

      const hookAfter = fs.readFileSync(path.join(projectRoot, ".git", "hooks", "pre-commit"), "utf8");
      assert.ok(hookAfter.includes("echo existing-hook"));
      assert.strictEqual(hookAfter.includes("testbluff"), false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("watch mode runs fast static audit on test edits and mutation autopsy on source edits", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "testbluff-watch-"));
    try {
      fs.mkdirSync(path.join(tmp, "src"));
      fs.mkdirSync(path.join(tmp, "tests"));
      fs.writeFileSync(
        path.join(tmp, "package.json"),
        JSON.stringify({ name: "watch-pkg", type: "module", scripts: { test: "node --test tests/sum.test.js" } })
      );
      fs.writeFileSync(
        path.join(tmp, "src", "sum.js"),
        `export function add(a, b) {\n  return a + b;\n}\n`
      );
      fs.writeFileSync(
        path.join(tmp, "tests", "sum.test.js"),
        [
          `import { test } from "node:test";`,
          `import assert from "node:assert/strict";`,
          `import { add } from "../src/sum.js";`,
          `test("adds cleanly", () => { assert.strictEqual(add(2, 3), 5); });`,
        ].join("\n")
      );

      const seen: Array<{ file: string; report: AutopsyReport }> = [];
      const handle = startWatchMode({
        rootDir: tmp,
        concurrency: 1,
        maxMutants: 4,
        onReport: (report, changedFile) => {
          seen.push({ file: changedFile, report });
        },
      });

      try {
        await handle.trigger("tests/sum.test.js");
        await handle.trigger("src/sum.js");
      } finally {
        handle.close();
      }

      assert.strictEqual(seen.length, 2);
      assert.strictEqual(seen[0]!.report.mode, "audit");
      assert.strictEqual(seen[0]!.report.summary.honestyScore, 100);
      assert.strictEqual(seen[1]!.report.mode, "run");
      assert.strictEqual(seen[1]!.report.summary.verdict, "VERIFIED");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
