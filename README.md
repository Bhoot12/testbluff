<p align="center">
  <img src="./assets/banner.svg" alt="TESTBLUFF — Your tests are green. Call their bluff." width="100%" />
</p>

<p align="center">
  <a href="https://github.com/Bhoot12/testbluff/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Bhoot12/testbluff/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status" /></a>
  <a href="https://bhoot12.github.io/testbluff/"><img src="https://img.shields.io/badge/Live%20Demo-Interactive%20Autopsy%20Studio-ff4757?style=flat-square" alt="Live Interactive Demo" /></a>
  <img src="https://img.shields.io/badge/runtime%20deps-0-22c55e?style=flat-square" alt="Zero Runtime Dependencies" />
  <img src="https://img.shields.io/badge/languages-JS%20%7C%20TS%20%7C%20Python-38bdf8?style=flat-square" alt="JS TS Python" />
  <img src="https://img.shields.io/badge/MCP-Codex%20%7C%20Claude%20%7C%20Cursor-a855f7?style=flat-square" alt="MCP Ready" />
  <img src="https://img.shields.io/badge/SARIF-2.1.0-f59e0b?style=flat-square" alt="SARIF 2.1.0" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-93a0b8?style=flat-square" alt="MIT License" /></a>
</p>

<p align="center">
  <a href="https://bhoot12.github.io/testbluff/"><strong>▶ Explore the Live Interactive Autopsy Demo (No Install Needed)</strong></a>
</p>

<h3 align="center">
  <strong>AI coding agents write 10x more code than humans can review — and green tests lie.</strong><br/>
  <code>testbluff</code> exposes fake-green test theater, injects real security &amp; logic bugs inside isolated shadow sandboxes, and hands your agent the exact survivors to kill.
</h3>

---

## Why `testbluff` Exists

In 2026, open-source maintainers are drowning in AI-assisted PRs that pass CI with **95% line coverage** while silently shipping:
- **Bypassed security guards** (`if (!actor.isAdmin) throw` deleted — and all tests stay green)
- **Off-by-one boundary bugs** (`amount <= 0` flipped to `amount < 0` — zero failures)
- **AI Test Theater** (zero-assertion smoke tests, `expect(true).toBe(true)`, `catch {}` swallowing failures, mock-mirroring)
- **Diff sabotage** (assertions quietly deleted, tests `.skip`ped, or `|| true` slipped into CI to force a green checkmark)

Traditional mutation frameworks require heavy plugins, slow full-repo runs, and zero awareness of security guards or coding agents.

**`testbluff` fixes all of it in a single zero-runtime-dependency TypeScript package:**
- **Zero runtime npm dependencies** (`"dependencies": {}`), **zero cloud calls**, **zero API keys**.
- **100% isolated shadow sandboxes** — clones your workspace into `os.tmpdir()` (junctioning/symlinking `node_modules` / `.venv`) and **never mutates your real working tree**.
- **Security-First Prioritization** — grades **Security Guard Proof** separately (`SEC_GUARD_BYPASS`, `SEC_THROW_DROP`, `SEC_EQ_INVERT`, `SEC_RETURN_FLIP`) alongside overall **Honesty Score**.
- **14 Static Test-Theater & Git-Diff Sabotage Rules (`TH-001`–`TH-014`)** — runs in `<100ms` without executing a single test.
- **Built for Humans AND Coding Agents** — Ships as a **CLI**, **Live Local Web Studio (SSE)**, **Single-File Interactive HTML Autopsy**, **SARIF 2.1.0**, **GitHub Action**, **Agent Skill (`SKILL.md`)**, and **Native STDIO MCP Server** for **OpenAI Codex CLI**, **Claude Code**, **Cursor**, and **Antigravity**.

---

## How `testbluff` Compares

| Capability | Line Coverage (c8 / coverage.py) | Traditional Mutation Tools (Stryker / mutmut) | **`testbluff`** |
| --- | :---: | :---: | :---: |
| Proves tests actually fail when code breaks | ❌ | ✅ | ✅ |
| Detects AI test theater (`expect(true).toBe(true)`, `catch {}`, zero-assert) | ❌ | ❌ | ✅ (`14` rules, `<100ms`) |
| Catches PR git-diff sabotage (deleted/weakened assertions, `\|\| true`) | ❌ | ❌ | ✅ |
| Security-guard prioritization (`isAdmin`, `throw`, auth bypass proof) | ❌ | ❌ | ✅ (`Security Proof` score) |
| Zero runtime dependencies (`dependencies: {}`) & zero config | ❌ | ❌ | ✅ |
| JS/TS **and** Python in one binary | ❌ | ❌ | ✅ |
| Native STDIO MCP server + `SKILL.md` for Codex / Claude Code / Cursor | ❌ | ❌ | ✅ (`6` closed-loop tools) |
| Interactive Live Web Studio + Single-File Offline HTML + SARIF 2.1.0 | ❌ | Partial | ✅ |

---

## Live Autopsy Studio

Run `testbluff studio --demo` (or export any run with `--html autopsy.html`) to inspect surviving bugs, click crimson source lines to expand inline diffs, audit AI test theater, and copy synthesized kill tests:

<p align="center">
  <img src="./assets/studio-preview.png" alt="TestBluff Live Autopsy Studio" width="100%" />
</p>

---

## 1-Command Auto-Setup (Works Automatically With Codex, Claude Code, Cursor & Antigravity)

Download once and let `testbluff setup` wire itself into **every installed AI coding agent on your machine + Git pre-commit hooks** automatically (creates `.testbluff.bak` backups before editing, never overwrites existing MCP servers, supports `--dry-run` and `--uninstall`):

```bash
git clone https://github.com/Bhoot12/testbluff.git
cd testbluff && npm install && npm run build

# Auto-detect & connect Codex CLI, Claude Code, Cursor, Antigravity & Git pre-commit hook:
node dist/cli.js setup

# Or target everything explicitly (preview first with --dry-run):
node dist/cli.js setup --all --dry-run
node dist/cli.js setup --all

# Want automatic live verification every time you or your agent saves a file?
node dist/cli.js watch src/
```

Once linked, restart Codex / Claude Code / Cursor / Antigravity — your AI agent automatically gets TestBluff's `SKILL.md` + 6 MCP tools and refuses to ship fake-green tests.

---

## 10-Second Demo (Zero Config, Zero API Keys)

Try `testbluff` right now on its built-in realistic Payment, RBAC Auth, and Rate-Limit project (whose test suite passes 100% green while hiding critical security bugs & test theater):

```bash
git clone https://github.com/Bhoot12/testbluff.git
cd testbluff
npm install && npm run build

# 1. Watch it expose surviving security bugs in your terminal:
node dist/cli.js demo

# 2. Or launch the live SSE Web Studio in your browser:
node dist/cli.js studio --demo
```

Real output from `node dist/cli.js demo --max-mutants 28`:

```text
TESTBLUFF v0.1.0  [ BLUFF EXPOSED ]
────────────────────────────────────────────────────────────────────────
  Honesty Score  ░░░░░░░░░░░░░░░░░░░░░░░░░░░░ 0.0% (-35% theater penalty)
  Security Proof ██████████░░░░░░░░░░░░░░░░░░ 36.4% (8/22 security guards caught)

  28 mutants  |  8 killed  |  20 survived  |  0 timeout  |  4 test-theater  |  11.69s
  Runner: npm test (package.json scripts.test, baseline 710ms)

  FILE HONESTY BREAKDOWN
  ──────────────────────────────────────────────────────────────────────
    0.0%  src/rateLimit.js                   0K 3S
    9.1%  src/billing.js                     1K 10S  sec:11%
   50.0%  src/auth.js                        7K 7S  sec:54%

  SURVIVING MUTANTS — BUGS YOUR GREEN TESTS MISSED (20)
  ──────────────────────────────────────────────────────────────────────
  [ CRITICAL ] M-8d14ee71 src/billing.js:14 in processRefund [SEC_GUARD_BYPASS]
    Bypassed security/guard check `if (!actor || !actor.isAdmin)` -> `if (false)`
    - if (!actor || !actor.isAdmin) {
    + if (false) {
    Why it survived: Security guard `!actor || !actor.isAdmin` in `processRefund`
    was forced to `false`, yet every test stayed green.

  [ CRITICAL ] M-bc2cded8 src/billing.js:7 in applyCouponDiscount [SEC_THROW_DROP]
    Removed error/security `throw` statement (fail-open bug)
    - throw new Error("Coupon exceeds maximum 50% safety cap");
    + /* testbluff: throw removed */ void 0;
```

---

## How It Works

```mermaid
flowchart LR
    A["Repo / Git Diff (JS, TS, Python)"] --> B["Comment & String-Aware Lexer"]
    A --> C["14-Rule Test Theater & Diff Sabotage Auditor"]
    B --> D["Security-Prioritized Semantic Mutator"]
    D --> E["Parallel Shadow Sandbox Pool (os.tmpdir)"]
    E --> F["Real Test Runner (node:test, vitest, jest, pytest, unittest)"]
    F --> G["Honesty Score + Security Proof + Kill-Test Synthesizer"]
    C --> G
    G --> H["CLI · Live Web Studio · Single-File HTML · SARIF 2.1.0 · MCP Loop"]
```

---

## OpenAI Codex CLI, Claude Code & Cursor Integration

### 1. Native STDIO MCP Server (Closed-Loop Kill Verification)

Give your coding agent **6 token-lean MCP tools** so it can prove its own tests kill bugs before saying "all tests pass":

**OpenAI Codex CLI:**
```bash
codex mcp add testbluff -- node /path/to/testbluff/dist/cli.js mcp
```
Or add to `~/.codex/config.toml`:
```toml
[mcp_servers.testbluff]
command = "node"
args = ["/path/to/testbluff/dist/cli.js", "mcp"]
```

**Claude Code / Cursor (`.mcp.json`):**
```json
{
  "mcpServers": {
    "testbluff": {
      "command": "node",
      "args": ["/path/to/testbluff/dist/cli.js", "mcp"]
    }
  }
}
```

| MCP Tool | Purpose |
| --- | --- |
| `testbluff_audit_theater` | `<100ms` static scan of test files & git diff for fake-green patterns |
| `testbluff_run_autopsy` | Runs diff-scoped or target-file sandboxed mutation autopsy |
| `testbluff_get_survivors` | Returns surviving mutants with diffs & copy-ready regression test skeletons |
| `testbluff_verify_kill` | Re-runs **only** a single `mutant_id` in `<1s` to prove the new test killed it |
| `testbluff_generate_report` | Writes single-file HTML, SARIF 2.1.0, Markdown, or JSON report |
| `testbluff_run_demo` | Runs live autopsy on the built-in Payment & RBAC Auth demo |

### 2. Drop-In Agent Skill (`SKILL.md`)

Copy [`skills/testbluff/SKILL.md`](./skills/testbluff/SKILL.md) into your Codex / Claude Code / Cursor / Antigravity skills folder to enforce a closed-loop honesty gate before every PR.

---

## GitHub Action & SARIF 2.1.0 Code Scanning

Drop `testbluff` into any repository to gate Pull Requests on **diff-only mutation honesty** and upload surviving security bugs directly into the **GitHub Security** tab:

```yaml
name: TestBluff Honesty Gate
on: [pull_request]

permissions:
  contents: read
  security-events: write

jobs:
  honesty:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 0

      - uses: Bhoot12/testbluff@main
        with:
          mode: diff
          diff-base: origin/${{ github.base_ref }}
          fail-under: "80"
          sarif-file: testbluff.sarif

      - uses: github/codeql-action/upload-sarif@v3
        if: always()
        with:
          sarif_file: testbluff.sarif
```

---

## CLI Command Reference

```bash
# Auto-wire into Codex, Claude Code, Cursor, Antigravity & Git pre-commit hooks
testbluff setup --all
testbluff setup --codex --claude --antigravity --hook --dry-run
testbluff setup --uninstall

# Watch files & automatically verify every save in real time
testbluff watch src/
testbluff watch --audit-only

# Fast (<100ms) static AI test-theater & git-diff sabotage scan
testbluff audit . --fail-under 100

# Diff-scoped PR mutation autopsy (mutates ONLY changed lines)
testbluff diff origin/main --fail-under 80 --sarif testbluff.sarif --html autopsy.html

# Mutate specific files or directories (JS, TS, or Python)
testbluff run src/billing.ts src/auth.ts --runner "npm test" --concurrency 4

# Prove that a single surviving mutant is now killed (<1s)
testbluff verify M-8d14ee71 src/billing.js

# Launch the live SSE Web Studio locally (127.0.0.1:4177)
testbluff studio src/ --port 4177

# Print Codex CLI, Claude Code, Cursor & GitHub Actions setup snippets
testbluff init
```

---

## What `testbluff` Catches

### 14 AI Test-Theater & Diff-Sabotage Rules

| Rule | Severity | What It Catches |
| --- | --- | --- |
| `TH-001` | Critical | Zero-assertion test blocks (`it`/`test`/`def test_*` with no assertions) |
| `TH-002` | Critical | Tautological assertions (`expect(true).toBe(true)`, `assert x == x`, `assert True`) |
| `TH-003` | High | Existence-only assertions (entire test only asserts `toBeDefined()` / `is not None`) |
| `TH-004` | Critical | Swallowed exceptions (`catch {}` / `except Exception: pass`) |
| `TH-005` | High | Skipped / disabled tests (`.skip`, `.todo`, `xit`, `@pytest.mark.skip`) |
| `TH-006` | High | Mock-mirror theater (configures multiple mocks and only asserts mock call counts) |
| `TH-007` | Medium | Snapshot-only rubber stamping without behavioral invariants |
| `TH-008` | Medium | Conditional assertions (`if (...) { expect(...) }`) without `expect.assertions(n)` |
| `TH-009` | Critical | **Diff sabotage**: assertions deleted from test files without replacement |
| `TH-010` | Critical | **Diff sabotage**: tests newly `.skip`ped in the diff |
| `TH-011` | Critical | **Diff sabotage**: strict value assertions downgraded to `toBeDefined()` / `toBeTruthy()` |
| `TH-012` | Critical | **Diff sabotage**: CI bypasses (`\|\| true`, `--passWithNoTests`, `continue-on-error: true`) |
| `TH-013` | High | Console/print-only smoke tests with zero assertions |
| `TH-014` | Critical | Unawaited async assertions (`expect(p).rejects...` / `assert.rejects(...)` missing `await`) |

### Semantic & Security Mutation Operators (JS, TS & Python)

- **Security Guards (`critical`)**: `SEC_GUARD_BYPASS`, `SEC_THROW_DROP`, `SEC_EQ_INVERT`, `SEC_RETURN_FLIP`
- **Boundary Shifts (`high`)**: `BOUNDARY_SHIFT` (`<` ↔ `<=`, `>` ↔ `>=`), `LOGIC_NULLISH_SWAP` (`??` → `||`)
- **Logic & Control Flow (`high`)**: `LOGIC_EQ_INVERT` (`===` ↔ `!==`, `==` ↔ `!=`), `LOGIC_BOOL_SWAP` (`&&` ↔ `||`, `and` ↔ `or`), `COND_FORCE_FALSE`, `COND_FORCE_TRUE`
- **Return & Async (`high`)**: `RETURN_SABOTAGE`, `RETURN_BOOL_FLIP`, `ASYNC_DROP_AWAIT`
- **Arithmetic (`medium`)**: `ARITH_OP_SWAP` (`+` ↔ `-`, `*` ↔ `/`)

Every operator runs through our **comment-, string-, template-, docstring-, and regex-aware lexical scanner** (`src/core/tokenizer.ts`), avoiding junk mutations inside logs, type definitions, imports, or string literals.

---

## Supported Languages & Runners (Auto-Detected)

| Ecosystem | Auto-Detected Runners |
| --- | --- |
| **JavaScript / TypeScript** | `vitest`, `jest`, `node --test`, `npm test`, or any custom `--runner` |
| **Python** | `pytest`, `python -m unittest discover`, or any custom `--runner` |

---

## Development & Self-Audit

`testbluff` eats its own dogfood in CI — every commit must pass strict TypeScript checks, all 24 tests across 7 suites (including real Python `unittest` sandbox execution, live git-diff scoping, spawned STDIO MCP protocol, one-command agent auto-setup, live watch mode, and Studio HTTP tests), and a `100%` test-theater self-audit:

```bash
npm run typecheck
npm test
node dist/cli.js audit . --fail-under 100
```

## License

MIT — see [LICENSE](./LICENSE).
