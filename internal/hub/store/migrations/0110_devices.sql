-- A person's desktop shell as a device of the hub (HRN-1900, docs/hub/devices.md): its own WebSocket to the hub, signed
-- with a key it keeps in the system's keychain, and tools an agent of the person's machines may call while the window
-- is closed. Additive only: a revision that does not know the tables never reads them. Times are Unix milliseconds.

CREATE TABLE devices (
    id            TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name          TEXT NOT NULL DEFAULT '',
    os            TEXT NOT NULL DEFAULT '',
    arch          TEXT NOT NULL DEFAULT '',
    public_key    TEXT NOT NULL UNIQUE,
    shell_version TEXT NOT NULL DEFAULT '',
    -- What the person allowed on the device itself (JSON: {"screen":true,"files":["/Users/a/Docs"],...}), as the shell
    -- last said. The hub refuses a tool without its right; the shell refuses it again.
    grants        TEXT NOT NULL DEFAULT '{}',
    -- Rights taken away in the hub's settings and not yet confirmed by the shell (JSON list of names).
    revoked_grants TEXT NOT NULL DEFAULT '[]',
    created_at    BIGINT NOT NULL,
    last_seen_at  BIGINT NOT NULL DEFAULT 0,
    revoked_at    BIGINT
);
CREATE INDEX devices_user ON devices (user_id);

-- Who holds each device's link when the hub runs as several replicas: the same shape as machine_links.
CREATE TABLE device_links (
    device_id   TEXT PRIMARY KEY REFERENCES devices (id) ON DELETE CASCADE,
    owner       TEXT NOT NULL DEFAULT '',
    addr        TEXT NOT NULL DEFAULT '',
    fence       BIGINT NOT NULL DEFAULT 0,
    lease_until BIGINT NOT NULL DEFAULT 0,
    updated_at  BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX device_links_lease ON device_links (lease_until);
