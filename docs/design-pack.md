# The portable pack

One file with Sinopia projects and the UI kits they are pinned to, to carry to another harnessly (a closed network, no
outside access) and open there. A project pinned to a kit version draws only where that version is installed, so the
pack brings both.

```
harnessly design pack export <project…> [--all] [--kit ID[@VERSION]…] --out FILE [--accept-restricted] [--library DIR] [--kits DIR] [--json]
harnessly design pack import <file> [--dry-run] [--library DIR] [--kits DIR] [--json]
```

Both work on the library and the kits folder directly, without a running runtime. The same checks are routes of the
runtime: `GET /api/platform/design/pack/export?project=<id>&project=<id>` (or `all=1`, `kit=<id>[@version]`,
`acceptRestricted=1`) and `POST /api/platform/design/pack/import` (`dryRun=1`, `upload=<id>` for a chunked upload).

## The file

A `.tar.gz` whose first entry is `sinopia-pack.json`:

```
{ "format": "sinopia-pack", "schema": 1, "exportedAt": "…",
  "projects": [ { "id", "title", "kit": {"id","version"}, "files", "bytes", "sha256" } ],
  "kits":     [ { "id", "version", "file": "kits/<id>/<version>.kit.tar.gz", "size", "sha256", "requires": […] } ],
  "files":    [ { "path", "size", "sha256" } ],     every other entry of the file
  "sha256": "…" }                                    hash of the sorted "path size sha256" lines of files
```

- `projects/<id>/…` are the project's files as «Весь проект» takes them: `meta/` (pages with their ids, notes, the pin
  to a kit version), `project/` (the boards and what they load), `artifact.json`. Service folders (a name starting with
  a dot), files that look like credentials and the agent's instruction files (`CLAUDE.md`, `AGENTS.md`…) stay out, on
  the way in as well.
- `kits/…` is each kit as its own export (`design kit export`, with its `kit-export.json`), parents (`requires`)
  included. So a kit's own checks, the refusal to overwrite a version and the license confirmation are the kit's.

## Export

Packs the named projects (`--all`: the whole library) and every kit version they are pinned to, with the kits those
require. `--kit` adds a kit on its own. A project pinned to a kit that is not installed here is an error that names it.
Kit files with a restricted license (a corporate font) are packed only with `--accept-restricted`; the export lists them
first. A file that changes while the pack is written fails the export instead of getting a hash that is no longer true.

## Import

1. The file is unpacked aside (regular files only, names inside the folder) and the manifest is checked against the
   bytes: every listed file with its size and sha256, no unlisted file, the manifest's own hash. A pack from a newer
   `schema` is refused with a message saying so; nothing is written.
2. The plan: each kit version is *added*, *unchanged* or in *conflict* (installed with other content). A conflict
   refuses the whole import and writes nothing (a kit version never changes). Each project is *added*, *renamed* (its
   id is taken by another project: it gets `id-2`, …, and the other project is not touched) or *unchanged*.
3. `--dry-run` stops here and prints the plan.
4. Otherwise the kits are installed, parents first, then each project is placed as one rename. Page ids and the kit pin
   are kept as they are in the files.

Importing the same pack again changes nothing: the library remembers (`<library>/.pack-imports.json`) which project a
pack's project became, even after it was edited here. Nothing goes out to the network.

Not in this stage: buttons in the interface, taking a folder of projects as a unit, a pack in the hub's shared storage.
