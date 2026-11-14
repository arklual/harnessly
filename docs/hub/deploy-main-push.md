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
2. A newer push to main cancels the older main pipelines still running (job `main-supersede`, `tools/ci/main-supersede.sh`;
   GitLab's own auto-cancel is off on main). Nothing is lost: the newer pipeline checks and releases everything since
   the last tag. Two exceptions, so that a steady stream of pushes still releases (14.11: 64 commits, no release):
   - the release anchor, the oldest running pipeline whose commit has `HL_RELEASE_EVERY` (10) or more unreleased commits
     since the newest release tag (`tools/ci/unreleased-commits.sh`), runs to the end, and its `runtime-tag` and the
     hub's semantic-release cut the release although main moved on. One anchor at a time;
   - a pipeline whose release, promote or deploy stage has started is left alone.
   The cancel needs `HL_SUPERSEDE_TOKEN` (project access token `main-supersede`, Maintainer, `api`, masked and
   protected); without it nothing is cancelled and the older pipelines run on.
3. `main-checks` passes when all the checks did. Then `runtime-tag` cuts the next `vX.Y.Z` when runtime paths changed
   since the last tag, and the tag reaches the machines as before (publish-linux, llm-platform-machines).
4. A merge request merged by the queue's bot is not checked again on main: its MR pipeline proved the same SHA.

## The hub image

A direct push to main releases the hub image too (ci-cd components 1.0.0-rc.45, opt-in `allow_default_branch_push`).
The push pipeline itself runs the hub jobs a merge request pipeline runs: `harnessly-hub-go-verify` / `-finalize`,
`harnessly-hub-public-tree`, `harnessly-hub-candidate-image-build` / `-finalize`. The candidate image `sha-<SHA>` and its
record in the bucket are made there; the manifest has `merge_request_iid: null` and the pre-release tag is
`<version>-main.<short SHA>`. `harnessly-hub-semantic-release-tag` waits (optional needs) for the candidate and for
`main-checks`, accepts the push pipeline as the candidate's source (a successful `push` pipeline on the default branch,
same project and SHA) and cuts `X.Y.Z` when the commits since the last tag have a release type; the tag pipeline promotes
the same image and the gitops bridge goes to production as before. No `feat`/`fix` in the push: no release, and the
semantic-release log says the candidate was not built for lack of a release type.

A merge through the queue's bot is unchanged: its candidate comes from the merge request pipeline and the push pipeline
of that merge does not repeat the checks. A newer push cancels the older pipeline (`main-supersede`) and releases for both, unless it is the anchor.

## When main is red

- No release while the newest commit is red. Fix forward with a new commit; revert only the commit that broke it.
- A flaky job: retry it in the pipeline of the newest commit, not of an older one (an older one is cancelled anyway).
- See what runs: the pipelines of `main` in GitLab; `runtime-tag`'s log says why it released or not.

## Turning it off

Revert the HRN-1372 commit of `.gitlab-ci.yml`: main goes back to "no checks, release only what a merge request proved".
