# AGENTS.md — Contributor Guide for Coding Agents (Codex, Claude Code, Cursor)

## Project Mission
`testbluff` is a zero-runtime-dependency TypeScript CLI, MCP server, GitHub Action, and live Web Studio that exposes fake-green tests and surviving bugs in JS/TS and Python codebases.

## Architecture Invariants
1. **Zero runtime dependencies**: `"dependencies"` in `package.json` MUST remain `{}`. Do not add runtime npm packages unless strictly justified and approved.
2. **Pristine working tree guarantee**: All mutations MUST execute inside isolated temporary shadow directories (`src/core/sandbox.ts`). Never mutate files in the user's real workspace.
3. **Cross-platform compatibility**: Every shell execution, path separator, and junction/symlink must work cleanly on Windows, macOS, and Linux.
4. **Eat our own dogfood**: Any PR modifying `src/` or `tests/` must pass:
   - `npm run typecheck`
   - `npm test`
   - `node dist/cli.js audit . --fail-under 100` (zero test theater in our own tests!)

## Codex CLI Integration
```bash
codex mcp add testbluff -- node dist/cli.js mcp
```
Use `testbluff_audit_theater`, `testbluff_run_autopsy`, and `testbluff_verify_kill` to verify every change before completing a task.
