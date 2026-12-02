# Voice assistant: one pinned chat that runs many agent chats (HRN-1867)

Until now the voice belonged to the chat it was started in (HRN-1466): an agent chat's voice handed every request to
that chat's agent as a message, so the person saw the voice's prompts in the agent's feed and the talk itself nowhere.
The assistant turns this around. The voice is one place of its own, the **Assistant** chat, pinned at the top of the
sidebar: its feed is the talk (the person's words and the assistant's, like ChatGPT's voice mode), and from it the
assistant creates agent chats, picks the one in focus, gives them work, follows them, stops them and tells their
results. What it writes to an agent stays in that agent's chat; the assistant's feed shows only a folded event
(«Передал в «Лендинг»»), which opens on a click.

## Model

One assistant per machine data folder (the person's own; same-origin page session only, never an agent's cli-token,
like the ChatGPT integration). Kept in `<data>/assistant/talk.json`.

```
Talk  { rev: number, focus: ConvId | null, chats: Followed[], lines: Line[] }
Followed { conv: ConvId, title: string, since: unixMs }          // chats under the assistant's control, in order
Line  { id: string, at: unixMs, role: "user" | "assistant" | "event", text: string,
        kind?: "created" | "sent" | "focused" | "stopped" | "done" | "asked" | "failed" | "note",
        chat?: ConvId,          // the chat an event is about
        detail?: string }       // an event's long part (the prompt sent to an agent): folded in the feed
```

- `rev` grows on every change; the page re-reads when it changes.
- Lines are capped at the last 2000 (older ones dropped); `GET` returns the last 300 unless `?before=<id>`.
- `role:"user"`/`"assistant"` are what was said or typed; `"event"` is what the assistant did.

## Runtime routes (`cmd/runtime/routes_assistant.go`)

```
GET    <platform>/assistant                    ?before=<lineId>  -> {talk}
POST   <platform>/assistant/lines              {lines: [{role, text, kind?, chat?, detail?}]} -> {lines, rev}
DELETE <platform>/assistant/lines              -> {rev}                      (clear the history)
PUT    <platform>/assistant/focus              {conv: ConvId | null} -> {rev}
POST   <platform>/assistant/chats              {conv, title} -> {rev}        (take under control; idempotent)
DELETE <platform>/assistant/chats/<conv>       -> {rev}                      (let go; focus cleared if it was it)
GET    <platform>/assistant/stream             text/event-stream: `changed {rev}` on every change, `ping` every 25 s
```

Setting focus to a chat not under control also takes it under control. Bad input → 400 `{error}`.

## Voice

- `internal/voice/realtime`: mode `assistant` (`VOICE_MODE.assistant` on the page). The voice is only the mouth and
  the ears: the client behind it reads the chats and the person's memory, answers questions and gives the agents work.
  So it hands everything but small talk over at once, in the person's words; a question is answered by the client and
  is never «passed to an agent» (the voice must not say so); work goes to a chat. The «everything goes to the agent»
  rule of the other modes (`promptRouting`) is not in this mode.
- `internal/voice/router`: `Request.Mode` = `"assistant"` and `Request.Focus` (the focused chat id or ""). In that
  mode there is no "current chat" and the rules split questions from work:
  - a question — about a chat, what an agent did or found, a project, a person, a decision, the setup — is answered
    by the router itself in `say`, after a look: `{"do":"read_chat","chat":"<id>"}` (up to three chats; the runtime
    gives the second round each chat's last 40 entries via `deps.ReadChat` → `delegation.Transcript`, clipped to its
    last 6000 characters) and/or `{"do":"recall","query":"…"}` (the agents' memory files, scored by the words of
    their description first, eight best). A question never becomes `send`;
  - work goes to `send` (to the chat the person names, else the focus) or `new_chat`, with the person's words only;
    the `agent` action is never planned.
  `Plan.Read` lists the chats read, `Plan.Recalled` what memory gave. Actions in every mode:
  - `{"do":"focus","chat":"<id>"}` — make that chat the current one («переключись на лендинг»);
  - `{"do":"stop_chat","chat":"<id>"}` — interrupt that chat's agent («останови второй чат»).
- When the router fails (no sign-in, a timeout), nothing is sent anywhere: the voice says it did not work out. The
  person's words never go to an agent on their own.

## Page

- Route `/assistant` (`ROUTE.assistant`), a pinned row «Ассистент» at the top of the sidebar.
- Screen: built from the chat's own parts as the ChatGPT screen is (`.hx-chat`, `.hx-feed`, `.hx-thread`, the
  chat's bubbles and Markdown, `.hx-dock` with the shared `Composer` in its `plain` form, the voice button in its
  tools). An empty talk greets with «Чем заняться?» (`.hx-hello`) and suggestions. The person's lines are bubbles;
  the assistant's lines and its events that follow one another run on as one answer with no avatar; an event is the
  chat's folded step line (icon, text, a chevron when it has `detail`, which opens on a click) with a link to its
  chat; «Посмотрел чат …» and «Посмотрел в памяти …» are `note` events, the memory lines in their detail. A pause of
  30 minutes or more between lines puts the time between them, so the talks of separate calls read apart. The live
  partial line while someone speaks. The chats under control are a column on a wide screen and a strip of chips on
  a narrow one (title, state: работает / ждёт ответа / ждёт разрешения / готов / ошибка; the focus marked; open,
  focus, stop, let go; «Новый чат»). Typed text during a call goes into the talk as the person's words; without a
  call it goes through the router like a voice task and the plan's result is written as an assistant line.
- The voice: `VoiceLiveAssistant` (web/app/next/bindings/voice-live-assistant.tsx), mounted by the voice layer for the
  conv id `assistant:` (`ASSISTANT_CONV`). It runs wherever the person is; its tasks go through the hands with no chat
  of their own; what the hands send to a chat is recorded as an event, not as a line of the talk.

## Migration

- Setting `voiceAssistant` (Settings → Voice): `true` by default. On: the voice button of an agent chat starts (or
  joins) the assistant's talk with that chat in focus, and does not leave the screen; the chat's field shows a small
  bar «Ассистент слушает · в фокусе этот чат» with a link to the assistant. Off: the old voice of the chat (HRN-1466).
- A design board's chat (a board open for quick edits) keeps the old in-chat voice: quick edits need the board.
- The ChatGPT talk's voice is unchanged.
- Nothing to move in the data: the old voice lines lived in the agent chats' feeds and stay there.
