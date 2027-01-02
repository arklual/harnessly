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
     since the newest runtime tag `vX.Y.Z` (`tools/ci/unreleased-commits.sh`; not the hub's `X.Y.Z`, cut in almost every
     pipeline), runs to the end, and its `runtime-tag` and the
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

## Only what changed is checked (HRN-1448)

A push to main checks and builds only the areas changed **since the last release**, not since the previous commit: a
newer push cancels the older pipeline (`main-supersede`), so a pipeline must cover everything not yet released.

- `tools/ci/changed-areas.sh` takes the older of the newest runtime tag `vX.Y.Z` and hub tag `X.Y.Z` reachable from
  HEAD and sorts the changed files: `web` (web/, except the Go embed files web/*.go), `go` (cmd/, internal/, skills/,
  web/*.go, go.mod, go.sum, tools/oss-public/), `docs` (docs/, *.md), and anything else (CI, tools/ci, Dockerfile,
  deploy/, ...) counts as both web and go. No tag reachable or any error: everything.
- Job `changed-areas` (only on a direct push, on the checks' runner, allow_failure) writes it as a dotenv. The checks
  take it with an optional `needs`, and their first line (`.hl-area`) ends the job green at once when its area did not
  change, before any install: a page-only push runs no Go check, a Go-only push no page check, documents nothing heavy.
  A Go-only push tests only the packages the change reaches (`affected-go.sh` with `HL_AREA_BASE`); a page-only push
  runs only `./internal/apps/...` (it reads web/ from disk). A merge request and the nightly have no `changed-areas`:
  the variables are empty and everything runs, as before.
- `release-web` builds no page when `next-runtime-version.sh` says there is nothing to release (and `release-build`
  builds nothing, as before). `go-cache` / `web-cache` run on a push only when their lockfiles changed.
- The anchor and the cancel are untouched: `main-supersede`, `HL_RELEASE_EVERY`, `main-checks`, `runtime-tag` work as
  above; `main-checks` still needs `verify` and `gitleaks` (a skipped `verify` is a green one).

`HL_CI_TESTS` (14.11): `off` keeps every test job out of the pipeline (the release waits only for `verify` and
`gitleaks`, and `web-build` when the page changed: v0.16.314 was cut on a page that did not compile), and `release-linux` with them (it only feeds `e2e-smoke`). The tests run before the push on
ticksly-build-1: `tools/ci/local-checks.sh` runs the same checks for the same areas (`--all` for everything, `--e2e` for
the browser smoke, `--base origin/main` for only what is not pushed yet). `on` brings the jobs back with their own
rules (`!reference [.hl-job, rules]`: a merge request, the nightly, a direct push; never a tag or the queue's merge).
`hub-journey` (×4, 9.5 min each, 57 of 88 runs failed, allow_failure) is no longer automatic on a push: nightly, and a
button on main and on a merge request.
The nightly schedule runs every test whatever `HL_CI_TESTS` says (it holds no release); a red night sends one line to
the team's alert chat (`nightly-alert`, alerter), a green one closes it (`nightly-ok`).

The release now uses the Kubernetes runner pool `ticksly-general-k8s` (INFRA-544). Each build and publish job runs
in a fresh pod with the shared cache disabled. Only a protected default branch push can prepare binaries and cut
the runtime tag. Only a protected version tag publishes packages and triggers the fleet. `publish-linux` checks the
source SHA, version, originating pipeline and build job before reuse. It builds from the tag if reuse fails.

When a release stalls, check that `release-web` and `release-build` were assigned a pod, then check `main-checks`,
`runtime-tag`, `publish-linux`, `acceptance-pack` and `llm-platform-machines`. The hub and the fleet can have
different versions. Confirm both the fleet pin and the machine's answer to `harnessly doctor update`.

## The page apart from the runtime (HRN-1448, in progress)

The goal: a page-only change reaches the machines and the hub without a new runtime or hub image. What is in main:

- every released page carries its contract, `web-release.json` (`tools/web-compat.mjs manifest`, in `release-web` and
  the tag's `web-dist`): the calls the page makes and the server routes of its tree;
- a runtime serves a page from `RUNTIME_WEB_DIR` only when it answers every call of that page, checked against the
  routes of its own compiled-in page (`internal/webrelease`, `cmd/runtime/web_dir.go`); otherwise it serves the
  compiled-in page and logs the missing calls. A directory without the contract is served as before. This is the guard
  against "the page is newer than the runtime" (link-meta, apps: 404 in the middle of the page).
  `node tools/web-compat.mjs check <page.json> <runtime.json>` does the same check by hand.

- every runtime tag publishes its page as the generic package `web/<version>` (`publish-web`,
  `tools/ci/publish-web.sh`): `web.tar.gz` (a deterministic tar of `web/dist`) and `SHA256SUMS`. The package name is
  protected (maintainer push), so only the pipeline of a protected tag writes it; a reader checks that every file was
  written by the pipeline of tag `v<version>` and that the archive matches `SHA256SUMS`, as `publish-linux` does.

- the hub hands that page to the machines when `HUB_WEB_PACKAGE_URL` is set (off by default): every 5 minutes it takes
  the newest `web/<version>` whose every file was written by a pipeline of tag `v<version>` at the tag's commit, checks
  the archive against the registry's SHA-256 and `SHA256SUMS`, keeps it in `HUB_DATA_DIR/web-package` and serves
  `/dl/web.json` and `/dl/web.tar.gz` (`internal/hub/webpkg`). Unset the variable to roll back: the routes answer 404.

- a machine takes that page when `RUNTIME_WEB_FROM_HUB=on` (off by default): it checks the archive against the
  SHA-256 of `/dl/web.json`, refuses a page that calls a route the runtime lacks, keeps it in `<data>/web-hub/<version>`
  and serves it from its next start (`internal/webrelease/hub.go`, `cmd/runtime/web_from_hub.go`). Turn the variable
  off and restart to roll back.

Next, each behind a flag that is off by default (machines and hub keep working as now), canaried on a test machine and
a hub stand first: the
machine's agent fetches the newest one into the data directory and points `RUNTIME_WEB_DIR` at it (the guard decides);
the hub serves its own and the machines' page from a directory the same way (`HUB_WEB_DIR`); and a page-only push then
cuts no runtime tag and no hub image.

## When main is red

- No release while the newest commit is red. Fix forward with a new commit; revert only the commit that broke it.
- A flaky job: retry it in the pipeline of the newest commit, not of an older one (an older one is cancelled anyway).
- See what runs: the pipelines of `main` in GitLab; `runtime-tag`'s log says why it released or not.

## Turning it off

Revert the HRN-1372 commit of `.gitlab-ci.yml`: main goes back to "no checks, release only what a merge request proved".
