# Public-only patches

`tools/oss-export.sh` applies every `*.patch` here, in name order, to the public tree before the excludes; this
directory itself is excluded. A patch that stops applying stops the export: regenerate it from the current main.

No patches at the moment. The `vizloom` chart package was removed from the internal line too (HRN-918), so the old
`0001-no-vizloom.patch` is gone and both lines use the built-in `web/viz` chart.
