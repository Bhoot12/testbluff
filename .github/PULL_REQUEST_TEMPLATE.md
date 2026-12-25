## Summary
Describe what this PR changes and why.

## Checklist
- [ ] `"dependencies"` in `package.json` remains `{}` (zero runtime dependencies)
- [ ] `npm run typecheck` passes with 0 errors
- [ ] `npm test` passes with 0 failures
- [ ] `npm run self-check` passes (`100%` theater audit + `100%` self-mutation gate)
- [ ] No mutations touch the real working tree (sandbox isolation preserved)
