# Working in harnessly (internal)

- Ship straight to `main`, no merge request needed: rebase on `origin/main`, run the checks of what you changed, then
  `git push origin HEAD:main`. Rejected push: fetch, rebase, push again. Never force-push main. The whole flow and what
  the pipeline does with a push: [docs/hub/deploy-main-push.md](docs/hub/deploy-main-push.md).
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
