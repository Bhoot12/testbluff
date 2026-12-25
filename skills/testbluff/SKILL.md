---
name: testbluff
description: Use before claiming "all tests pass" or opening a PR — detects AI test theater, injects real semantic and security mutations in isolated shadow sandboxes, and forces the coding agent to kill every surviving bug before finishing.
---

# TestBluff — Closed-Loop Honest Test Verification Skill

Never trust a green test suite on faith. Before claiming a feature, bugfix, or refactor is complete, prove that your tests can actually fail when the implementation is broken.

## When to Trigger

Run this workflow whenever:
- You finish implementing a feature or bugfix and tests are green.
- You are about to open a PR, commit, or respond "all tests pass".
- You are auditing an existing test suite or reviewing an AI-authored diff.

## Closed-Loop Protocol (MCP or CLI)

### Step 1: Audit for AI Test Theater (<100ms)
Run `testbluff_audit_theater` (or `npx testbluff audit .`).
Fix **every** `critical` and `high` finding immediately:
- `TH-001` Zero-assertion tests
- `TH-002` Tautological assertions (`expect(true).toBe(true)`)
- `TH-003` Existence-only assertions (`toBeDefined()` only)
- `TH-004` Swallowed exceptions (`catch {}` / `except: pass`)
- `TH-005` / `TH-010` Skipped tests
- `TH-009` / `TH-011` / `TH-012` Deleted or weakened assertions / CI bypasses

### Step 2: Run Diff-Scoped Mutation Autopsy
Run `testbluff_run_autopsy` with `diff_base: "HEAD"` (or `npx testbluff diff`).
TestBluff copies the workspace into isolated temporary sandboxes (never mutating your working tree), injects security-guard, boundary, logic, async, and return-value bugs, and runs your real test suite.

### Step 3: Inspect Surviving Mutants
Call `testbluff_get_survivors` (starting with `severity: "critical"`).
For each surviving mutant:
1. Read the diff showing the exact bug your green tests missed.
2. Add a real, non-mocked behavioral test that fails when that bug exists and passes on the real code.
3. Call `testbluff_verify_kill` with that exact `mutant_id` to prove in <1s that your new test killed it!

### Step 4: Hard Completion Gate
Do **not** report completion until:
- `theaterCritical === 0`
- `securitySurvived === 0` (every auth, permission, validation, and throw guard is proven tested)
- Overall `honestyScore >= 85%` (or explain any genuine equivalent mutant explicitly).
