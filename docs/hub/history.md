# Chats in the hub

The hub keeps every person's chats — the list and each chat's feed — so the workspace opens them whole while the
machine they ran on is off, rebooting or gone. The machine stays what runs the chat: sending a prompt, the live turn,
the terminal and the preview still need it. Reading does not (HRN-877: everything a person looks at is read from the
center).

## How a chat gets here

1. The machine's agent says `history` in its `hello` (a machine of the hub with a runtime next to it; an observe link of
   a cluster's machine does not — the cluster keeps that copy).
2. The hub subscribes it to `history.events` and `history.backfill` and tells it where its copy stands
   (`history.start`): the last seq stored of each channel, the revision of every chat it has, and the chats it does not
   hold whole yet (`pending`), each with the turn its walk goes on before.
3. The agent reads the runtime's replica socket (`/api/v2/replica`) and forwards every event of the conversation
   channels (`convs`, `conv:<id>`) as `history.events`; the hub stores a frame and answers how far the channel is
   stored (`history.ack`). A frame after a hole is not applied: the agent resends from there or starts a new baseline.
4. What the agent no longer has, and every chat the hub lacks, goes as `history.backfill`: the chat list, then the
   pages of turns. A chat is walked from its newest page to its first turn; each page says where it was read from
   (`history.from`), the hub moves the chat's cursor on, and the page with no older turn marks the chat whole. A walk
   cut short (the link went, the runtime restarted) goes on from the cursor next time.

Nothing is sent before the hub's `history.start`. The owner of what a machine sends is the person who added the machine,
never anything a frame says. `HUB_HISTORY=off` switches it off: the hub subscribes to nothing and the workspace asks the
home machine, as before.

## Tables

`history_conversations` (a chat per machine: its record, revision, the cursor of its walk), `history_turns`,
`history_entries` (the wire's turns and entries as JSON) and `history_cursors` (a channel's last seq per machine). Both
SQLite and Postgres; migration `0028_history.sql`.

## What the workspace reads

| Path (under the workspace's platform API, `/agents/api/<platform>/`) | What it answers |
| --- | --- |
| `GET history/conversations` | `enabled`, the person's machines with `online`/`offline`, their chats (newest prompt first) |
| `GET history/conversations/<id>?before=&limit=` | a page of a chat: up to 33 turns (100 at most), oldest first, the steps of the newest three |
| `GET history/conversations/<id>/turns/<turn>/entries` | the steps of one folded turn |

Only chats of machines the person may open and that the person owns are served. Older hubs answer these paths from the
home machine; a newer agent with an older hub sends nothing (the hub never asks).
