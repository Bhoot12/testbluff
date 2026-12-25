# Changelog

All notable changes to `testbluff` are documented in this file.

## [0.3.0] — 2026-12-25

### Added
- **One-Command Auto-Setup (`testbluff setup`)**: Automatically detects and wires TestBluff MCP + `SKILL.md` / rules into **OpenAI Codex CLI** (`~/.codex/config.toml`), **Claude Code** (`.mcp.json` + `~/.claude/skills/testbluff/SKILL.md`), **Cursor** (`.cursor/mcp.json` + `.cursor/rules/testbluff.mdc`), **Google Antigravity** (`~/.gemini/antigravity/mcp_config.json` + skills), and **Git `pre-commit` hooks** — backup-first (`.testbluff.bak`), idempotent, with `--dry-run`, `--all`, `--npx`, and `--uninstall`.
- **Automatic Live File Watcher (`testbluff watch`)**: Monitors source and test files with zero dependencies, automatically running `<200ms` test-theater audits on test edits and targeted shadow-sandbox mutations on source edits.
- **Full Hermetic Test Coverage (`tests/setup.test.ts`)**: Verifies all 5 auto-setup targets, non-destructive config merging, backups, `--dry-run`, `--uninstall`, and live `watch` mode (24 tests across 7 suites).

## [0.2.0] — 2026-12-25

### Fixed
- **Windows + Node 20 Compatibility**: Replaced globbed `tests/*.test.js` runner scripts in `package.json` and the built-in `acme-payments-demo` fixture with explicit test file arguments so `node --test` passes identically on Node 20, 22, and 24 across Windows, macOS, and Linux.
- **Cross-Platform Python Detection**: Auto-detects `python3` vs `python` dynamically across POSIX and Windows environments.
- **GitHub Actions Modernization**: Upgraded CI workflow and reusable `action.yml` to `actions/checkout@v6` and `actions/setup-node@v6` (native Node 24 runner, zero deprecation warnings) across a 6-job OS × Node matrix (`ubuntu-latest` / `windows-latest` × Node `20`, `22`, `24`).

### Added
- **End-to-End Git-Diff Integration Test**: Verifies live diff-scoped mutation and `TH-009` deleted-assertion sabotage detection on a real git repository.
- **Real Spawned STDIO MCP Transport Test**: Verifies newline-delimited and `Content-Length` framed JSON-RPC 2.0 handshakes over actual child-process stdin/stdout pipes.

## [0.1.1] — 2026-12-25

### Fixed
- **Lexical Scanner (`canStartRegex`)**: Added empty-string guard (`ch !== ""`) so `"".includes("") === true` cannot misclassify regex starts after scanning back to column 0.

### Added
- **Self-Mutation Test Hardening**: Exported `severityRank` and added targeted tests killing all 8 previously surviving self-test mutants (`applyMutantToSource` out-of-range throws, strict severity rank ordering, and column-0 / division-vs-regex boundaries).

## [0.1.0] — 2026-12-25

### Added
- **Lexical Scanner (`tokenizer`)**: Comment-, string-, template-, docstring-, and regex-aware executable code masking for JavaScript, TypeScript, and Python.
- **14-Rule AI Test-Theater & Diff-Sabotage Engine (`TH-001`..`TH-014`)**: Catches zero-assertion tests, tautologies, existence-only checks, swallowed catches, mock-mirroring, skipped tests, unawaited async rejections, deleted/weakened assertions in `git diff`, and CI gate bypasses.
- **Semantic & Security Mutation Engine**: Prioritizes security guards (`SEC_GUARD_BYPASS`, `SEC_THROW_DROP`, `SEC_EQ_INVERT`, `SEC_RETURN_FLIP`), off-by-one boundaries, boolean/equality flips, return sabotage, `await` drops, and arithmetic swaps across JS/TS and Python.
- **Parallel Shadow Sandbox Pool**: Fast isolated temp workspaces with symlinked/junctioned `node_modules` / `.venv`, baseline timing calibration, adaptive timeouts, and guaranteed cleanup.
- **Kill-Test Synthesizer**: Generates targeted, copy-ready JS/TS and Python regression test skeletons for every surviving mutant.
- **Four Reporters**: Colorized ANSI Terminal UI, single-file Interactive HTML Autopsy Report, spec-compliant SARIF 2.1.0 (GitHub Code Scanning), and GitHub PR Markdown summaries.
- **Live Local Web Studio (`testbluff studio`)**: Localhost SSE dashboard streaming live mutant execution with interactive source autopsy and exports.
- **Zero-Dependency Native MCP Server (`testbluff mcp`)**: 6 closed-loop verification tools for OpenAI Codex CLI, Claude Code, Cursor, and Antigravity (`testbluff_audit_theater`, `testbluff_run_autopsy`, `testbluff_get_survivors`, `testbluff_verify_kill`, `testbluff_generate_report`, `testbluff_run_demo`).
- **Built-In Live Demo (`testbluff demo`)**, **Agent Skill (`skills/testbluff/SKILL.md`)**, and **GitHub Action (`action.yml`)**.
