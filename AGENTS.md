# Working in harnessly (internal)

- Ship straight to `main`, no merge request needed: rebase on `origin/main`, run the checks of what you changed, then
  `git push origin HEAD:main`. Rejected push: fetch, rebase, push again. Never force-push main. The whole flow and what
  the pipeline does with a push: [docs/hub/deploy-main-push.md](docs/hub/deploy-main-push.md).
- A hub image is released from a direct push to main too: its own pipeline builds the candidate (same page, «The hub image»).
- Public tree: everything except the paths in `tools/oss-exclude.txt` is published; no internal names there (the leak
  check refuses them, write example.com).
