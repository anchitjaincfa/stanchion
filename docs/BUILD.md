# How this repository is built

## Constraints this design answers

1. **Nothing is authored on a local disk.** No clone, no scaffold directory. Every
   file reaches this repo through the GitHub Git Data API (blob to tree to commit
   to ref). Content is piped straight from a shell heredoc into a blob, so it is
   never written to a named file anywhere.

2. **GitHub Actions is unavailable on this account.** A dispatched run fails in
   five seconds with: *"The job was not started because recent account payments
   have failed or your spending limit needs to be increased."* Private-repo
   Actions minutes are metered, and this account has none available.

   The workflows that would have run the gates were therefore removed rather than
   left to fail on every push.

3. **So Vercel is the build machine.** The project is linked to this repository.
   Every push builds on Vercel's runners, and that build log is the only compiler
   feedback available. To make it a real gate rather than a smoke test, the
   verification runs *inside* the build:

   ```
   build = typecheck  ->  tests  ->  contract checks  ->  next build
   ```

   A type error, a failing test, or an untagged provenance value fails the
   deployment. Nothing merges to `main` that has not built green on a preview.

## Why dependencies are pinned exactly

There is no `package-lock.json`, because a hand-authored lockfile is fatal
(`npm ci` exits rather than repair a mismatch) and no runner is available to
generate one. Instead **every dependency is pinned to an exact version** with no
range specifiers, so direct-dependency resolution is deterministic even under a
bare `npm install`. Transitive drift is possible and accepted.

Do not add a caret or tilde to anything in `package.json`.

## The workflow per change

1. Author files onto a branch through the Git Data API.
2. Vercel builds that branch and produces a preview deployment.
3. Read the build log. It is the compiler, the test runner and the linter.
4. Merge to `main` only after the preview is green.

## If Actions is ever restored

Re-add the two workflows from git history. `bootstrap.yml` regenerates the Next
scaffold config and a real lockfile with pinned tools; `verify.yml` splits lint,
typecheck, build, ownership and database reachability into independent jobs.
`scripts/check-ownership.mjs` and `scripts/db-check.ts` are already written and
waiting for a runner.
