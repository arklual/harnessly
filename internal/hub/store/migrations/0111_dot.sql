-- compat: previous
-- Proactive agent «Dot» in the hub (HRN-1912, HRN-1914, HRN-1915, HRN-1916):
-- watch_items (reminders with 14d TTL and 1-level cases with wake_at alarms),
-- item_links (stable session/MR/board IDs with 3-line summaries),
-- dot_messages (the person's calm chat stream with Dot),
-- dot_worker_runs (hidden background worker pool capped at 2 active slots / 15m timeout),
-- dot_settings (per-person pause kill-switch).
-- Additive only: a revision that does not know these tables never reads or writes them. Times are Unix milliseconds.

CREATE TABLE dot_watch_items (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind         TEXT NOT NULL,
    parent_id    TEXT NOT NULL DEFAULT '',
    title        TEXT NOT NULL,
    notes        TEXT NOT NULL DEFAULT '',
    external_ref TEXT NOT NULL DEFAULT '',
    source_kind  TEXT NOT NULL DEFAULT 'own',
    status       TEXT NOT NULL DEFAULT 'active',
    wake_at      BIGINT NOT NULL DEFAULT 0,
    expires_at   BIGINT NOT NULL DEFAULT 0,
    created_at   BIGINT NOT NULL,
    updated_at   BIGINT NOT NULL
);
CREATE INDEX dot_watch_items_user_status ON dot_watch_items (user_id, status, wake_at);
CREATE INDEX dot_watch_items_wake ON dot_watch_items (status, wake_at);
CREATE INDEX dot_watch_items_expires ON dot_watch_items (expires_at);

CREATE TABLE dot_item_links (
    id             TEXT PRIMARY KEY,
    item_id        TEXT NOT NULL REFERENCES dot_watch_items (id) ON DELETE CASCADE,
    user_id        TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    ref_kind       TEXT NOT NULL,
    ref_id         TEXT NOT NULL,
    title          TEXT NOT NULL DEFAULT '',
    summary_3lines TEXT NOT NULL DEFAULT '',
    created_at     BIGINT NOT NULL,
    updated_at     BIGINT NOT NULL
);
CREATE INDEX dot_item_links_item ON dot_item_links (item_id);
CREATE INDEX dot_item_links_user_ref ON dot_item_links (user_id, ref_kind, ref_id);

CREATE TABLE dot_messages (
    id                TEXT PRIMARY KEY,
    user_id           TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role              TEXT NOT NULL,
    body              TEXT NOT NULL,
    step_note         TEXT NOT NULL DEFAULT '',
    attachment_json   TEXT NOT NULL DEFAULT '',
    actions_json      TEXT NOT NULL DEFAULT '[]',
    source_kind       TEXT NOT NULL DEFAULT 'own',
    watch_item_id     TEXT NOT NULL DEFAULT '',
    worker_chat_id    TEXT NOT NULL DEFAULT '',
    worker_machine_id TEXT NOT NULL DEFAULT '',
    telegram_sent_at  BIGINT NOT NULL DEFAULT 0,
    created_at        BIGINT NOT NULL
);
CREATE INDEX dot_messages_user_created ON dot_messages (user_id, created_at);

CREATE TABLE dot_worker_runs (
    id                TEXT PRIMARY KEY,
    user_id           TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    trigger_kind      TEXT NOT NULL,
    source_kind       TEXT NOT NULL DEFAULT 'own',
    safety_mode       TEXT NOT NULL DEFAULT 'full',
    dedupe_key        TEXT NOT NULL DEFAULT '',
    status            TEXT NOT NULL DEFAULT 'queued',
    skip_reason       TEXT NOT NULL DEFAULT '',
    prompt_context    TEXT NOT NULL DEFAULT '',
    result_token_hash TEXT NOT NULL DEFAULT '',
    machine_id        TEXT NOT NULL DEFAULT '',
    conversation_id   TEXT NOT NULL DEFAULT '',
    watch_item_id     TEXT NOT NULL DEFAULT '',
    timeout_at        BIGINT NOT NULL DEFAULT 0,
    error             TEXT NOT NULL DEFAULT '',
    created_at        BIGINT NOT NULL,
    started_at        BIGINT NOT NULL DEFAULT 0,
    finished_at       BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX dot_worker_runs_user_status ON dot_worker_runs (user_id, status);
CREATE INDEX dot_worker_runs_dedupe ON dot_worker_runs (user_id, dedupe_key, status);
CREATE INDEX dot_worker_runs_timeout ON dot_worker_runs (status, timeout_at);

CREATE TABLE dot_settings (
    user_id    TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    paused     INTEGER NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL
);
