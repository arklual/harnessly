# Evaluation of the harness

The evaluation (HRN-1212) runs golden tasks of a repository in a sandbox on a machine, on a schedule, and gives the
Efficiency screen a verdict per change of the harness: did the tasks still pass, at what cost. It moved from the old
gateway into the hub so the gateway can be switched off. This page describes what the hub holds; the scheduler and the
runner on the machine are separate steps and are described where they land.

## Tables (migration 0062)

| Table | Whose | What |
|---|---|---|
| `eval_arms` | installation | A variant of the harness under test: `spec` (JSON) and its `fingerprint`. |
| `eval_tasks` | installation | A golden task: repository, base commit, prompt, `checks`, the `hidden` tests that grade by exit code, `forbidden` paths, `limits`, `extra`; `held_out` keeps it out of what the agent could have seen. |
| `eval_suites` | installation | A set of tasks (`task_keys`) with `k` repeats and the `arms` to compare. |
| `eval_schedules` | a machine | Days of the week (1 = Monday), the time `at_msk` (Moscow), `every_weeks`, the share of the person's weekly subscription the runs may use (`week_pct`), `enabled`. `owner_user_id` is the person whose subscription pays. |
| `eval_batches` | a machine | One launch of a suite: `reason`, `slot` (unique per schedule, so a slot is never launched twice), `state`, `expires_at`. |
| `eval_runs` | a machine | One task on one arm, with the verdict (`passed`), cost, wall time, tokens, the `diff` of files the agent changed. |
| `eval_checks` | a machine | The checks of one run by name, with exit code and time. |

JSON documents are text, times are Unix milliseconds. Deleting a space removes its machines' schedules, batches, runs and
checks; the catalog is the installation's and stays.

## Moving the old gateway's data

`hub import-llm --history --eval` (or `HUB_LLM_IMPORT_EVAL=1`) reads the old `eval_*` tables in one read-only
transaction and writes the hub's by id with `ON CONFLICT DO NOTHING`; a second run changes nothing, and a dry run (the
default) rolls back, so its numbers are the real ones.

- The catalog (arms, tasks, suites) is taken whole; a row the hub has is kept as it is.
- A schedule and a batch belong to «machine:email» of the old gateway. They go to the hub machine of that person that the
  matched chats are on, and are left, counted in the report, when the hub does not know the email or the machine.
- Schedules keep their `enabled` flag, but nothing runs them until the hub's scheduler is switched on for the person.
- A batch still `queued` or `running` in the old gateway is left with its runs: the old gateway is still running it and it
  expires by itself. Finished batches, their runs and checks move.
- Regression alerts are not here: they live in `eff_regression_alerts`.
