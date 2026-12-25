# Contributing to TestBluff

Thank you for helping make green CI builds honest again!

## Development Setup

```bash
git clone https://github.com/Bhoot12/testbluff.git
cd testbluff
npm install
npm test
```

## Core Principles

- **Zero runtime dependencies** — keep `package.json` `"dependencies": {}` so `npx testbluff` stays instantaneous, auditable, and supply-chain-safe.
- **No test theater** — every new mutator, theater rule, or reporter must ship with real discriminating tests that fail when the behavior regresses. Run `node dist/cli.js audit . --fail-under 100` before opening a PR.
- **Safety first** — never write mutations directly into the user's working tree; always run inside `SandboxPool`.

## Adding a New Mutation Operator

1. Add the operator to `src/core/mutators.ts` using the executable `masked` projection from `src/core/tokenizer.ts` (never mutate inside strings, comments, or imports).
2. Add tailored kill-test synthesis guidance in `src/core/synthesizer.ts`.
3. Add positive AND negative test cases in `tests/mutators.test.ts`.
4. Verify with `npm run typecheck && npm test`.

## Adding a New Test-Theater Rule

1. Register the next `TH-0XX` ID in `src/types.ts`.
2. Implement detection in `src/core/theater.ts` for both JS/TS and Python where applicable.
3. Add failing-pattern and clean-code regression tests in `tests/theater.test.ts`.
