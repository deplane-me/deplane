#!/usr/bin/env bash
# Publishes an image build.yml has pushed by digest and signed: checks it,
# then tags it. Both of build.yml's images (the app's and the relay's) go
# through here, after their Sign step, with the tags its plan job chose
# (scripts/release.ts, docs/releasing.md).
#
#   publish-image.sh <image> <digest> <tag> [<moving tag>...]
#
#   1. The digest is an index of linux/amd64 and linux/arm64 images.
#   2. Its signature, and each platform's, verify as a cluster's admission
#      policy would check them: keyless, from this repo's build.yml, on main
#      or a vX.Y.Z tag (this run's ref). So a run that couldn't pass
#      admission (a manual run from another branch, say) tags nothing.
#   3. <image>:<tag>, the exact tag (<run>-<sha> from main, what image
#      automation deploys; X.Y.Z from a release), is the index, by digest: a
#      copy from one index keeps its digest; checked anyway, since a
#      different one would be unsigned.
#   4. Each moving tag (edge from main; X.Y, X and latest from a release),
#      unless a newer build already has it: two builds can finish out of
#      order, and a patch to an older version mustn't take latest. edge goes
#      by run number (the image's IMAGE environment variable, <run>-<sha>),
#      the others by version (its RELEASE, X.Y.Z). Image automation should
#      follow only <run>-<sha> tags, never these.
set -euo pipefail
image=$1
digest=$2
tag=$3
shift 3

semver='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'

case "$GITHUB_REF" in
  refs/heads/main | refs/tags/v*) ;;
  *)
    echo "::error::build.yml publishes main and vX.Y.Z tags only, not $GITHUB_REF"
    exit 1
    ;;
esac

platforms=$(docker buildx imagetools inspect "$image@$digest" --raw |
  jq -r '[.manifests[].platform | "\(.os)/\(.architecture)"] | sort | join(",")')
if [ "$platforms" != linux/amd64,linux/arm64 ]; then
  echo "::error::$image@$digest has [$platforms], not linux/amd64 and linux/arm64"
  exit 1
fi

# The workflow on this run's ref. A cluster that runs main's <run>-<sha>
# builds only (the author's homelab) trusts build.yml@refs/heads/main alone:
# a release's images, signed from refs/tags/vX.Y.Z, don't pass there, and
# needn't (docs/releasing.md).
identity="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/.github/workflows/build.yml@$GITHUB_REF"
for each in "$digest" $(docker buildx imagetools inspect "$image@$digest" --raw | jq -r '.manifests[].digest'); do
  cosign verify --certificate-identity "$identity" \
    --certificate-oidc-issuer https://token.actions.githubusercontent.com \
    "$image@$each" > /dev/null
done

# The digest <image>:<tag> names now.
digest_of() {
  docker buildx imagetools inspect "$1" --format '{{json .Manifest}}' | jq -r .digest
}

# The value of environment variable $2 in the image <image>:$1 names, or
# nothing when there's no such tag (or it can't be read).
env_of() {
  docker buildx imagetools inspect "$image:$1" --format '{{json .Image}}' 2> /dev/null |
    jq -r --arg name "$2=" '(if has("config") then . else .["linux/amd64"] end).config.Env[]
      | select(startswith($name)) | ltrimstr($name)' 2> /dev/null || true
}

# Whether version $1 is newer than $2 (both X.Y.Z).
newer() {
  [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | tail -n 1)" = "$1" ]
}

publish() {
  docker buildx imagetools create -t "$image:$1" "$image@$digest"
  got=$(digest_of "$image:$1")
  if [ "$got" != "$digest" ]; then
    echo "::error::$image:$1 is $got, not the signed $digest"
    exit 1
  fi
  echo "Published $image:$1@$digest" >> "$GITHUB_STEP_SUMMARY"
}

publish "$tag"

for moving in "$@"; do
  if [[ $tag =~ $semver ]]; then
    # A release: the version that has the tag now. A main build (before
    # releases, latest followed main) has none, and gives way.
    current=$(env_of "$moving" RELEASE)
    if [[ $current =~ $semver ]] && newer "$current" "$tag"; then
      echo "$image:$moving is $current, newer than $tag: left as it is." >> "$GITHUB_STEP_SUMMARY"
      continue
    fi
  else
    current=$(env_of "$moving" IMAGE)
    current=${current%%-*}
    if [[ $current =~ ^[0-9]+$ ]] && [ "$current" -gt "${tag%%-*}" ]; then
      echo "$image:$moving is run $current's, newer than this one: left as it is." >> "$GITHUB_STEP_SUMMARY"
      continue
    fi
  fi
  publish "$moving"
done
