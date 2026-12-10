## Summary

<!-- Describe what this pull request changes and why. -->

## Verification

- [ ] `npm run migrate`
- [ ] `npm run check:all` passes (`ok`, 0 errors/warnings)
- [ ] `npm test` passes
- [ ] `npm run qa:e2e` passes (for UI changes)
- [ ] `npm run verify:pack` passes (for CLI or packaging changes)

## Security & Hygiene Checklist

- [ ] No secrets, tokens, or personal paths stored in SQLite or committed files
- [ ] All worktree file/Git operations remain path-contained
- [ ] Added or updated regression test(s) in `tests/taksal.test.ts`
