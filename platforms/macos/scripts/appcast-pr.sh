#!/usr/bin/env bash
# Puts a release's appcast on the website: opens a pull request on
# deplane-me/website (WEBSITE_REPO) that writes mac/appcast.xml, served as
# https://deplane.me/mac/appcast.xml once it's merged, which is when
# installed copies of Deplane Server see the new build.
#   appcast-pr.sh <tag> [<appcast.xml>]
# The appcast is the Release <tag>'s appcast.xml asset (scripts/publish.sh
# makes it; mac-release.yml uploads it), or the file given. Needs `gh` signed
# in (or GH_TOKEN) with permission to push a branch to the website's repo
# and open a pull request there.
set -euo pipefail

tag="${1:?usage: appcast-pr.sh <tag> [<appcast.xml>]}"
repo="${DEPLANE_RELEASE_REPO:-deplane-me/deplane}"
website="${WEBSITE_REPO:-deplane-me/website}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

if [ -n "${2:-}" ]; then
    cp "$2" "$work/appcast.xml"
else
    gh release download "$tag" -R "$repo" -p appcast.xml -D "$work"
fi
grep -q "releases/download/$tag/" "$work/appcast.xml" \
    || { echo "the appcast doesn't point at $tag's Release" >&2; exit 1; }

gh repo clone "$website" "$work/website" -- --depth 1 --quiet
cd "$work/website"
branch="appcast-$tag"
git checkout -q -b "$branch"
mkdir -p mac
cp "$work/appcast.xml" mac/appcast.xml
git add mac/appcast.xml
if git diff --cached --quiet; then
    echo "mac/appcast.xml is already $tag's"
    exit 0
fi
title="CHANGED: Deplane Server's update feed offers $tag"
git -c user.name="${GIT_AUTHOR_NAME:-$(gh api user -q .login)}" \
    -c user.email="${GIT_AUTHOR_EMAIL:-$(gh api user -q '.id|tostring + "+" + .login + "@users.noreply.github.com"')}" \
    commit -q -m "$title"
git push -q -u origin "$branch"
gh pr create -R "$website" --head "$branch" --title "$title" \
    --body "mac/appcast.xml, Deplane Server's Sparkle feed (https://deplane.me/mac/appcast.xml), now offers https://github.com/$repo/releases/tag/$tag. Installed copies update within the hour of this being merged."
