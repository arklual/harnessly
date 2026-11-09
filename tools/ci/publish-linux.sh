#!/bin/sh
# HRN-912. Publishes the linux-amd64 binaries of a release tag vX.Y.Z (agent, harnessly, runtime and their SHA256SUMS) to
# the generic package agent/X.Y.Z, which the machines take (their pin checks exactly these four files, each
# uploaded by a pipeline of this tag). Not rebuilt: the merge request pipeline of this very commit built them already
# (release-linux job, tools/ci/release-linux.sh) with this very version. They are taken only when
#   - a successful merge request pipeline ran on $CI_COMMIT_SHA (runtime-tag cut the tag only for such a SHA),
#   - its release-linux artifacts name this commit and this version,
#   - every binary says so itself: `go version -m` shows vcs.revision=$CI_COMMIT_SHA and linux/amd64, and the agent and the
#     CLI answer this version.
# Anything else, or any step that fails, builds them here from the tag (the page first), as every release did before.
#
# usage: publish-linux.sh   (tag pipeline of vX.Y.Z)
set -eu

version="${CI_COMMIT_TAG#v}"
api="$CI_API_V4_URL/projects/$CI_PROJECT_ID"
if [ -n "${RELEASE_GITLAB_TOKEN:-}" ]; then auth="PRIVATE-TOKEN: $RELEASE_GITLAB_TOKEN"; else auth="JOB-TOKEN: $CI_JOB_TOKEN"; fi
out=dist
rm -rf "$out" && mkdir -p "$out"

reuse() {
  pipelines="$(curl -fsS --header "$auth" "$api/pipelines?sha=$CI_COMMIT_SHA&source=merge_request_event&status=success&per_page=5")" || return 1
  ref="$(printf '%s' "$pipelines" | grep -o '"ref":"refs/merge-requests/[0-9]*/head"' | head -n1 | sed 's/^"ref":"//; s/"$//')"
  [ -n "$ref" ] || { echo "no successful merge request pipeline of $CI_COMMIT_SHA"; return 1; }
  enc="$(printf '%s' "$ref" | sed 's#/#%2F#g')"
  for f in release.env agent-linux-amd64 harnessly-linux-amd64 runtime-linux-amd64; do
    curl -fsS --retry 2 --header "$auth" -o "$out/$f" "$api/jobs/artifacts/$enc/raw/dist-linux/$f?job=release-linux" \
      || { echo "cannot fetch $f of release-linux on $ref"; return 1; }
  done
  built_sha="$(sed -n 's/^RELEASE_SHA=//p' "$out/release.env")"
  built_version="$(sed -n 's/^RELEASE_VERSION=//p' "$out/release.env")"
  [ "$built_sha" = "$CI_COMMIT_SHA" ] || { echo "release-linux of $ref built $built_sha, not $CI_COMMIT_SHA"; return 1; }
  [ "$built_version" = "$version" ] || { echo "release-linux of $ref built version $built_version, not $version"; return 1; }
  for bin in agent harnessly runtime; do
    info="$(go version -m "$out/$bin-linux-amd64")" || { echo "$bin-linux-amd64 is not a Go binary"; return 1; }
    printf '%s\n' "$info" | grep -Eq "^[[:space:]]+build[[:space:]]+vcs.revision=$CI_COMMIT_SHA\$" \
      || { echo "$bin-linux-amd64 was not built from $CI_COMMIT_SHA"; return 1; }
    if ! printf '%s\n' "$info" | grep -Eq '^[[:space:]]+build[[:space:]]+GOOS=linux$' \
      || ! printf '%s\n' "$info" | grep -Eq '^[[:space:]]+build[[:space:]]+GOARCH=amd64$'; then
      echo "$bin-linux-amd64 is not linux/amd64"; return 1
    fi
  done
  chmod 0755 "$out"/*-linux-amd64
  # -trimpath keeps -ldflags out of the build info: the version is what the binaries answer (the runtime has no such
  # command; it is linked in the same loop and must carry the same string).
  [ "$("$out/agent-linux-amd64" version)" = "$version" ] || { echo "agent-linux-amd64 is not version $version"; return 1; }
  [ "$("$out/harnessly-linux-amd64" version)" = "harnessly $version" ] || { echo "harnessly-linux-amd64 is not version $version"; return 1; }
  grep -aqF "$version" "$out/runtime-linux-amd64" || { echo "runtime-linux-amd64 does not carry $version"; return 1; }
  echo "reusing the binaries release-linux built on $ref for $CI_COMMIT_SHA, version $version"
}

if ! reuse; then
  echo "building the linux-amd64 binaries of $CI_COMMIT_TAG here"
  rm -rf "$out" && mkdir -p "$out"
  if [ ! -f web/dist/index.html ]; then
    node_version=22.12.0
    # .tar.gz, not .tar.xz: the Go image has no xz.
    curl -sSfL "https://nodejs.org/dist/v${node_version}/node-v${node_version}-linux-x64.tar.gz" | tar -xz -C /tmp
    PATH="/tmp/node-v${node_version}-linux-x64/bin:$PATH"
    export PATH
    # Not corepack: the node tarball ships a corepack whose registry keys are out of date (hub-journey).
    npm install -g "$(sed -n 's/.*"packageManager": *"\(pnpm@[^"]*\)".*/\1/p' web/package.json)" >/dev/null
    (cd web && pnpm install --frozen-lockfile && pnpm build)
  fi
  go test -tags webui -count=1 -run TestWebUIBuild ./cmd/runtime
  tools/ci/release-linux.sh "$out" "$version"
fi

(cd "$out" && sha256sum agent-linux-amd64 harnessly-linux-amd64 runtime-linux-amd64 > SHA256SUMS && cat SHA256SUMS)
for f in agent-linux-amd64 harnessly-linux-amd64 runtime-linux-amd64 SHA256SUMS; do
  curl --fail --silent --show-error --header "JOB-TOKEN: $CI_JOB_TOKEN" --upload-file "$out/$f" \
    "$api/packages/generic/agent/$version/$f" >/dev/null
done
echo "published agent/$version: agent, harnessly and runtime for linux-amd64"
