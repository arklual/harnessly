#!/usr/bin/env bash
# Build the pinned Tauri CLI with the isolated CEF helper bundler patch.
set -euo pipefail

vendor_dir=$(cd "$(dirname "$0")" && pwd)
source_dir=$(mktemp -d)
trap 'rm -rf "$source_dir"' EXIT

cli_version=3.0.0-alpha.6
bundler_version=3.0.0-alpha.5

fetch_crate() {
  local name=$1 version=$2 checksum=$3
  local archive="$source_dir/$name.crate"
  curl -fsS --retry 3 "https://static.crates.io/crates/$name/$name-$version.crate" -o "$archive"
  printf '%s  %s\n' "$checksum" "$archive" | shasum -a 256 --check
  tar -xzf "$archive" -C "$source_dir"
}

fetch_crate tauri-cli "$cli_version" f10097923ce015a8a11d5fd840acbaa5b6081a441d065b04f840f995a122cdba
fetch_crate tauri-bundler "$bundler_version" 3584509319122de69155798e3bf6ab931e1bb9165d80e7536cb53ab6ce7bb6f6

cli_dir="$source_dir/tauri-cli-$cli_version"
bundler_dir="$source_dir/tauri-bundler-$bundler_version"
patch -d "$bundler_dir" -p1 < "$vendor_dir/tauri-bundler-$bundler_version.patch"

# Keep the published CLI lockfile. Only change the bundler source to the
# checksum-verified local copy so that --locked still pins every dependency.
python3 - "$cli_dir" "$bundler_version" <<'PY'
from pathlib import Path
import re
import sys

cli_dir = Path(sys.argv[1])
version = sys.argv[2]
manifest = cli_dir / "Cargo.toml"
source = manifest.read_text()
heading = "[dependencies.tauri-bundler]\n"
if source.count(heading) != 1:
    raise SystemExit("Expected one Tauri bundler dependency")
manifest.write_text(source.replace(heading, heading + f'path = "../tauri-bundler-{version}"\n'))

lockfile = cli_dir / "Cargo.lock"
source = lockfile.read_text()
entry = f'name = "tauri-bundler"\nversion = "{version}"\n'
updated, count = re.subn(
    re.escape(entry) + r'source = "registry\+[^"]+"\nchecksum = "[0-9a-f]{64}"\n',
    entry,
    source,
)
if count != 1:
    raise SystemExit("Expected one locked Tauri bundler package")
lockfile.write_text(updated)
PY

cargo install --path "$cli_dir" --locked
