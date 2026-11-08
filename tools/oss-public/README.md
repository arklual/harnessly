# Public-only patches

`tools/oss-export.sh` applies every `*.patch` here, in name order, to the public tree before the excludes; this
directory itself is excluded. A patch that stops applying stops the export: regenerate it from the current main.

- `0001-no-vizloom.patch` — the public line keeps the built-in `web/viz` chart instead of the `vizloom` package until
  `vizloom@0.1.0` (published 2026-11-06) passes the 30-day `minimumReleaseAge`, around 2026-12-06. Remove the patch
  then. Regenerate: `git revert --no-commit <vizloom commit>`, then
  `git diff --cached --binary HEAD -- . ':(exclude)web/e2e/parity/viz' > tools/oss-public/0001-no-vizloom.patch`,
  `git reset --hard HEAD`.
