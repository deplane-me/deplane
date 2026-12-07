#!/usr/bin/env bash
# Tarballs in the homelab's CI cache, by key: node_modules by the lockfile's
# hash (ci.yml's check job). Copied from Compulsed/nestjs-template's
# .github/actions/blob-cache/blob-cache.sh. The homelab's runner pods set
# HOMELAB_CI_CACHE and HOMELAB_CI_CACHE_TOKEN when the cache answers; anywhere
# else (GitHub's runners) they're unset, and this does nothing: `get` misses,
# `put` skips.
#
#   blob-cache.sh get <key> <dir>             untar into <dir>; exit 1 on a miss
#   blob-cache.sh put <key> <dir> <path>...   tar <path>s (relative to <dir>)
#
# Never fails a job over the cache: a broken download is a miss, a failed
# upload a warning.
set -uo pipefail
cmd=$1
key=$2
dir=$3
shift 3
if [ -z "${HOMELAB_CI_CACHE:-}" ]; then
  echo "No CI cache on this runner."
  [ "$cmd" = put ]
  exit
fi
url="$HOMELAB_CI_CACHE/v8/artifacts/$key?slug=blobs"
auth="Authorization: Bearer ${HOMELAB_CI_CACHE_TOKEN:-}"
tarball="${RUNNER_TEMP:-/tmp}/blob-$key.tar.zst"
start=$SECONDS
case $cmd in
  get)
    if ! curl -fsS -m 120 -H "$auth" "$url" -o "$tarball" 2> /dev/null; then
      echo "$key: not in the CI cache"
      rm -f "$tarball"
      exit 1
    fi
    mkdir -p "$dir"
    if ! tar -I zstd -xf "$tarball" -C "$dir"; then
      echo "::warning::$key: the CI cache's tarball didn't unpack; treating it as a miss"
      rm -f "$tarball"
      exit 1
    fi
    echo "$key: from the CI cache, $(stat -c %s "$tarball") bytes, $((SECONDS - start)) s"
    rm -f "$tarball"
    ;;
  put)
    if tar -C "$dir" -I 'zstd -T0 -1' -cf "$tarball" "$@" &&
      curl -fsS -m 300 -X PUT -H "$auth" -H 'Content-Type: application/octet-stream' \
        --data-binary "@$tarball" "$url" -o /dev/null; then
      echo "$key: saved to the CI cache, $(stat -c %s "$tarball") bytes, $((SECONDS - start)) s"
    else
      echo "::warning::$key: couldn't save it to the CI cache"
    fi
    rm -f "$tarball"
    ;;
esac
