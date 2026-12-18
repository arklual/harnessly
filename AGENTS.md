# Working in harnessly (internal)

- Ship straight to `main`, no merge request needed: rebase on `origin/main`, run the checks of what you changed, then
  `git push origin HEAD:main`. Rejected push: fetch, rebase, push again. Never force-push main. The whole flow and what
  the pipeline does with a push: [docs/hub/deploy-main-push.md](docs/hub/deploy-main-push.md).
- By default, take each deployable Harnessly change straight through the standard release pipeline to production
  unless the user explicitly asks to stop earlier. Start the release as soon as the change is ready, without waiting
  for a separate release request. Keep all required checks and release gates.
- Follow CI through rollout. If a newer push supersedes the pipeline, follow the replacement that includes your
  commit. Fix failures caused by your change and continue. Verify that the released tag contains your commit,
  confirm the deployed versions of the affected hub, runtime and web client, and smoke-test the changed behavior
  in production. Report what you verified. If blocked, name the failed or unverified step and the last confirmed
  version. A push or a release tag alone does not establish that production has updated.
- A hub image is released from a direct push to main too: its own pipeline builds the candidate (same page, «The hub image»).
- Public tree: everything except the paths in `tools/oss-exclude.txt` is published; no internal names there (the leak
  check refuses them, write example.com).
- A change of what agents are told or given — the workspace prompt (`cmd/runtime/agent_skills*.go`), the skills, the MCP
  tools, the `harnessly` commands; the list is `evals/agent/surface.txt` — comes with a new or updated scenario in
  `evals/agent/` in the same commit, with `covers:` naming the paths it checks. `harnessly eval affected` says which
  scenarios a change touches, `harnessly eval suggest --write` drafts one (check its expectations), and CI warns
  (agent-evals-coverage) when the surface changed without one. Prove the change with `harnessly eval run` of the
  affected scenarios on haiku and opus on the build machine, before and after, or push with `[eval]` in the message
  when the smoke runner is there. How: docs/agent-evals.md, «New features».
