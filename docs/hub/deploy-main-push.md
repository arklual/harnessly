# Shipping straight to main

Internal runbook (HRN-1372). Changes of this repository go straight to `main`, without a merge request: every push is
checked by the main pipeline, a newer push replaces the older pipeline, and the newest green commit is released. Merge
requests still work the old way (a person's review, the merge queue); they are no longer required.

## How to ship

```sh
git fetch origin
git rebase origin/main                     # your commits on top of the newest main
# the checks of what you changed, locally, once: go test ./internal/<pkg>, vitest run <file>, tsc/eslint for web
git push origin HEAD:main
```

- Rejected because main moved on: `git fetch origin && git rebase origin/main && git push origin HEAD:main` again.
  It takes seconds: no pipeline waits on a rebase any more.
- Never `--force` or `--force-with-lease` into main.
- Commit subjects are Conventional Commits with the task key: `fix(hub): … (HRN-123)`. The hub's version comes from
  the types (`feat` minor, `fix` patch); a subject without a type is not released.
- Push often and small: one commit that breaks main holds back every release behind it until it is fixed.

## What the pipeline does with a push

1. The checks of a merge request run on main: verify, test, adapter-upgrade, minio-test, golangci, gitleaks, web-lint,
   web-test, e2e-smoke (and the release build beside them).
2. A newer push to main cancels the checks and release builds of the older pipeline (`auto_cancel` on new commit,
   interruptible jobs only). Nothing is lost: the newer pipeline checks and releases everything since the last tag.
3. `main-checks` passes when all the checks did. Then `runtime-tag` cuts the next `vX.Y.Z` when runtime paths changed
   since the last tag, and the tag reaches the machines as before (publish-linux, llm-platform-machines).
4. A merge request merged by the queue's bot is not checked again on main: its MR pipeline proved the same SHA.

## The hub image

The hub's release (semantic-release, a plain `X.Y.Z` tag, the gitops bridge) still needs a candidate image built by a
merge request pipeline: the shared ci-cd components build candidates only there. Until the components can build one
on a push to main (the second step of HRN-1372), a hub change pushed straight to main is released with the next commit
that comes through a merge request. A hub fix that must go out now: open a merge request for it.

## When main is red

- No release while the newest commit is red. Fix forward with a new commit; revert only the commit that broke it.
- A flaky job: retry it in the pipeline of the newest commit, not of an older one (an older one is cancelled anyway).
- See what runs: the pipelines of `main` in GitLab; `runtime-tag`'s log says why it released or not.

## Turning it off

Revert the HRN-1372 commit of `.gitlab-ci.yml`: main goes back to "no checks, release only what a merge request proved".
