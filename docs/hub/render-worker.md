# Render worker: design pictures without the machine

The gallery of a design library shows a picture of every board. A machine draws them for its own projects while it
runs. When the machine is off, nobody did, so a board changed in the hub's store (by another person's machine, by a
restore, by an import) kept its old picture or none. The render worker draws those (HRN-1798, epic HRN-1790: the hub is
the single truth, and the viewer works without the machine).

## How it goes

1. Someone opens a library's gallery. For each picture the browser asks, the hub compares the board's picture in the
   store's thumbs collection with the project's newest revision (`designview.View.ThumbWant`). Missing, deleted or
   older than the project's last change: the hub queues a job in `design_render_jobs` (once per board and revision; one
   look per board in 30 s, four at a time) and answers with what it has.
2. The worker (`runtime render-worker`, the runtime image, which carries Chrome) long-polls
   `POST /agent/render/claim` with `Authorization: Bearer $HUB_RENDER_TOKEN`. The hub gives the oldest job and, at
   that moment, a keyed address of the board in its store, made for the machine's owner:
   `/m/<machine>/<prefix>/design/store/<project>/k/<key>/f/<board>`. The key lives 12 hours, so a job that waited
   long still gets a live one. The job says nothing about the space or the person.
3. The worker opens `HUB_URL` + that address in a headless Chrome at the board's size (its own `w`×`h` when the project
   gives one, a phone or a desktop otherwise, as on the machine) and posts the JPEG to
   `POST /agent/render/done?id=<job>`. A failure is posted as `&error=<why>`.
4. The hub checks the picture (a JPEG, under `filestore.MaxThumbBytes`) and commits it to the thumbs collection as
   author `render`. Every viewer gets it from the store from then on, machine on or off.

The project's cover is drawn the same way. When the gallery asks for the picture of the project's first board (the
board whose shot the machine's check keeps as the cover, `design.CoverFile`) and the cover in the store's covers
collection is missing or older than the project (`designview.View.CoverWant`), the hub also queues a job of kind
`cover` for that board. The worker draws it like any other picture, and the hub commits it at `filestore.CoverPath`,
from which the library's cards take the cover.

A job claimed by a worker that went quiet is given out again after 2 minutes; a job that failed 3 times is left; rows
older than 24 hours are swept. Any number of workers can run: a claim is one conditional `UPDATE`.

## Running it

Helm: `renderWorker.enabled: true` and `renderWorker.image.tag` (a runtime release that has `render-worker`). The chart
makes the token's Secret (or takes `renderWorker.existingSecret`, key `token`) and gives it to both the hub and the
worker. The worker calls the hub's Service inside the cluster unless `renderWorker.hubUrl` names another address.

By hand:

```sh
HUB_URL=https://hub.example.com HUB_RENDER_TOKEN=... runtime render-worker
```

`HUB_RENDER_TOKEN` must be at least 32 characters. A hub without it queues nothing and serves no worker routes, as
before. Chrome is found as the design engine finds it (`RUNTIME_DESIGN_CHROME`, then the usual places).

## Not here yet

Board pictures and covers only. Page snapshots for guest links, exports (PDF, PPTX, PNG, MP4) and the board check still
come from the machine.
