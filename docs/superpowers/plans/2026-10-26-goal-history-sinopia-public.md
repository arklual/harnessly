# Goal History and Clean Public Design Viewing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep achieved goals out of the composer with a persistent way to resume them, let guests open the current design board without any wrapper, and make public board assets use the owner's fast local/cache path.

**Architecture:** The existing `met` goal record is the history boundary: the composer shows only active/paused goals, while the existing feed marker gains a pessimistic Continue action using the existing same-text goal command. Guests use the existing public board URL in a noopener tab, retaining gateway token and sandbox behavior. Public HTML receives the same vendor/resource and asset-version transforms as owner HTML; static files share safe resolved paths and the existing ETag/gzip machinery with private cache directives.

**Tech Stack:** React 19, TypeScript, Vitest/Testing Library, Go `net/http`, Go tests, Playwright benchmark.

**Spec:** TCK-3189 and the user's 2026-10-26 request: achieved goal disappears and can be continued; public design opens clean/full-screen without comments or device chrome; investigate slow loading and release after verification.

## Global Constraints

- No fallback content, optimistic mutations, nested ternaries, inline styles, or new UI libraries.
- Preserve public token checks, path confinement, HTML `no-store`, and existing commented guest mode.
- Run heavy checks under `nice`; do not use the person's runtime for benchmarks.
- Commit and release only after targeted and full verification; report pre-existing unrelated failures separately.

## Review Focus

- A met goal must stay out of the composer after remount; test in Task 1.
- Continue must not duplicate commands and must expose failure/retry; test in Task 1.
- Clean viewing must preserve the current board query and use `noopener`; test in Task 2.
- Public HTML and the project index must remain `no-store`; test in Task 3.
- Versioned private assets must not become shared-public cache entries; test in Task 3.
- Token/path/symlink protections must remain intact; run the complete `internal/design` suite in Task 3.

---

### Task 1: Achieved Goal History and Resume

**Files:**
- Modify: `web/app/next/features/composer/goal-bar.tsx`
- Modify: `web/app/next/features/composer/goal-bar.test.tsx`
- Modify: `web/app/next/features/chat/goal-note.tsx`
- Create: `web/app/next/features/chat/goal-note.test.tsx`
- Modify: `web/app/next/features/chat/feed.tsx`
- Modify: `web/app/next/bindings/chat-view.tsx`
- Modify: `web/app/next/dev/smallfeats-gallery.tsx`
- Modify: `web/app/next/styles/goal.css`
- Modify: `web/app/locales/{ru,en}/next-chatstate.json`

**Interfaces:**
- `GoalBar` keeps its current props but renders no `met` goal.
- `Feed.goalReached` becomes `{ text: string; onContinue: () => Promise<unknown> } | null`.
- `GoalNote` accepts the same `text` and `onContinue`; its internal `usePending` guards duplicates and offers retry.

- [ ] Change the met-goal bar test to assert absence initially and after unmount/render; add GoalNote action, duplicate, failure, and retry tests.
- [ ] Run the two focused Vitest files and verify the new assertions fail.
- [ ] Remove component-local met dismissal, wire Continue through `settled(setGoal(machine, conv, text))`, and add minimal action/error labels and styling.
- [ ] Run the focused tests and verify they pass.

### Task 2: Clean Guest Board in a New Tab

**Files:**
- Modify: `web/app/next/features/designly/site-view.tsx`
- Modify: `web/app/next/features/designly/guest/guest-app.tsx`
- Create: `web/app/next/features/designly/guest/guest-app.test.tsx` or extend the nearest existing guest test.

**Interfaces:**
- The existing More menu offers `outside` for guests as well as owners.
- Guest `onOpenOutside` opens the current `boardUrl(config.filesBase, path)` with `window.open(src, '_blank', 'noopener')`; null/empty board has no action.

- [ ] Add a test proving a guest can open the current encoded board URL in a noopener new tab while ordinary guest commenting remains mounted.
- [ ] Run the focused test and verify it fails because the action is suppressed/no-op.
- [ ] Enable the existing action and supply the current board URL; do not add a second clean-route implementation.
- [ ] Run the focused guest tests and verify they pass.

### Task 3: Public Board Asset Fast Path and Measurement

**Files:**
- Modify: `internal/design/public.go`
- Modify: `internal/design/public_test.go`
- Modify: `internal/design/vendor.go` only if guest-relative resource URLs need a small generalization.
- Modify: `docs/design-pages.md` with before/after measurements.

**Interfaces:**
- Public board HTML injects guest client plus local React/ReactDOM/Babel resource mapping before the engine and rewrites local static assets with `tkv` versions.
- Public static responses use ETag/304 and existing gzip support; matching `tkv` responses are `private, max-age=31536000, immutable`, unversioned assets revalidate, and HTML/index stay `no-store`.
- Existing public token and `openPublic`/`ResolveProjectFile` confinement remain authoritative.

- [ ] Add failing tests for resource mapping/order, versioned private caching, ETag 304, gzip, HTML no-store, and unchanged security cases.
- [ ] Run `go test ./internal/design -run 'TestPublic' -count=1` and verify the new assertions fail.
- [ ] Reuse the owner transformations/static serving with public-safe cache policy and guest-relative vendor URLs; avoid changing the gateway contract.
- [ ] Run focused tests, then the complete `internal/design` suite.
- [ ] On an isolated runtime and copied fixture, measure cold/warm public board loads before and after with the existing benchmark; record requests, bytes, third-party calls, and timings. If warm script execution still dominates, report it rather than applying unrelated optimizations.
- [ ] Update the measurement document with the actual result.

### Final Verification and Release

- [ ] Run web lint, typecheck, complete unit tests, and production build.
- [ ] Run Go formatting, vet, targeted design/session tests, and the full suite; distinguish any baseline failures with their exact output.
- [ ] Exercise the two user flows in a browser against an isolated runtime.
- [ ] Review the diff, commit only named files with TCK-3189, push the task branch, open/merge the MR per the user's explicit release authorization, tag through the established release pipeline, deploy, and verify production behavior.
