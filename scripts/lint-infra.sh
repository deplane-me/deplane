#!/usr/bin/env bash
# `npm run lint:infra`: the workflows (actionlint, with shellcheck on their
# scripts), platforms/docker/'s Dockerfile and the relay's (hadolint), compose.yaml and compose.release.yaml, and
# the Kubernetes manifests against the cluster's Kubernetes version
# (kubeconform, strict): platforms/kubernetes/. None has a
# maintained npm package, so each runs from its official image, pinned below;
# or from its binary, when the one on PATH is that same version.
set -euo pipefail

ACTIONLINT=1.7.12
HADOLINT=2.15.1
KUBECONFORM=0.8.0
KUBERNETES=1.33.4

# Is `$1` on PATH, and does `$@` (its version command) print exactly
# version $VERSION (a leading v allowed)?
has() {
  command -v "$1" >/dev/null || return 1
  command "$@" 2>&1 | grep -qE "(^|[^0-9.])v?${VERSION//./\\.}([^0-9.]|$)"
}

actionlint() {
  if VERSION=$ACTIONLINT has actionlint -version; then
    command actionlint -color
  else
    docker run --rm -v "$PWD:/repo" -w /repo "rhysd/actionlint:$ACTIONLINT" -color
  fi
}

hadolint() {
  if VERSION=$HADOLINT has hadolint --version; then
    command hadolint platforms/docker/Dockerfile relay/Dockerfile
  else
    docker run --rm -v "$PWD:/repo" -w /repo "hadolint/hadolint:v$HADOLINT" hadolint platforms/docker/Dockerfile relay/Dockerfile
  fi
}

# kubeconform <dir>. Custom resources' schemas (CloudNativePG's, say) come
# from the datreeio catalog.
kubeconform() {
  local args=(-strict -summary -kubernetes-version "$KUBERNETES"
    -schema-location default
    -schema-location 'https://raw.githubusercontent.com/datreeio/CRDs-catalog/main/{{.Group}}/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json'
    -ignore-filename-pattern kustomization.yaml)
  if VERSION=$KUBECONFORM has kubeconform -v; then
    command kubeconform "${args[@]}" "$1"
  else
    docker run --rm -v "$PWD/$1:/$1" "ghcr.io/yannh/kubeconform:v$KUBECONFORM" "${args[@]}" "/$1"
  fi
}

actionlint
hadolint
kubeconform platforms/kubernetes
docker compose -f platforms/docker/compose.yaml config --quiet
docker compose -f platforms/docker/compose.yaml --profile app config --quiet
docker compose -f platforms/docker/compose.yaml --profile lite config --quiet
docker compose -f platforms/docker/compose.release.yaml config --quiet
