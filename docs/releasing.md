# Releasing

Every merge to main is built and published, for whoever follows main (the
author's own server does). Self-hosters get releases: a version, X.Y.Z, cut
when main is worth having, with a GitHub Release saying what changed.

## What a version is

One version for the whole server: `version` in every package.json (the
root's, `backend/`, `frontend/`, `relay/`, `packages/apns/`) and the Mac
app's `MARKETING_VERSION` (`platforms/macos/project.yml`), always the same.
A release is a git tag `vX.Y.Z` on a commit on main whose version is X.Y.Z.
`build.yml` refuses a tag that isn't (the plan job, `scripts/release.ts`):
the tag and package.json must say the same.

Before 1.0, a minor version (0.2.0) may change how a server is set up or what
it answers, and its notes say how; a patch (0.1.1) only fixes things. The
API's own version, which apps check, is separate: docs/api-versioning.md.

## Cutting a release

From a clean checkout, with `gh` signed in:

1. `npm run release -- 0.2.0` sets 0.2.0 everywhere on a branch
   `release-0.2.0` off main, commits, pushes and opens the pull request
   "CHANGED: Release 0.2.0". Merge it once its checks pass, as any other
   (squash, its title as the subject).
2. `npm run release -- tag 0.2.0` tags the commit that pull request made on
   main `v0.2.0` (annotated) and pushes the tag. For a version no pull
   request set, as the first, 0.1.0, it tags main as it is, if main's
   version is that.

The tag starts `build.yml`: the checks, both images, signed, tagged as
below, then a GitHub Release `v0.2.0` with the images' tags and digests, the
upgrade steps, and the titles of the pull requests merged since the last
release (GitHub's generated notes). It isn't marked as the repo's latest
Release: the Mac app's (`mac-release.yml`) are, so that
`releases/latest/download/DeplaneServer.dmg` stays the newest DMG. The Mac
app is released separately, by hand (platforms/macos/README.md).

To fix a release, release again (0.2.1); don't move or delete a tag that's
been pushed.

## What gets tagged

`ghcr.io/deplane-me/deplane` and the push relay's
`ghcr.io/deplane-me/deplane-relay`, both amd64 and arm64:

| Built from   | Image tags                    | `release`   | `build`      |
| ------------ | ----------------------------- | ----------- | ------------ |
| Tag `v0.2.0` | `0.2.0`, `0.2`, `0`, `latest` | `0.2.0`     | `0.2.0`      |
| main, run 95 | `95-81a4937`, `edge`          | `0.2.1-dev` | `95-81a4937` |

- `release` and `build` are what `GET /api/info` and `serverInfo` answer
  (docs/api-versioning.md): the image's RELEASE and IMAGE.
- A build of main reports the next version with `-dev`: `0.2.0-dev` while
  v0.2.0 isn't tagged yet, `0.2.1-dev` once it is. Its `build` says which
  run and commit.
- `latest`, `X.Y` and `X` move forward only: a patch to an older line
  (0.1.5 after 0.2.0) takes `0.1`, not `0` or `latest`. `edge` follows main
  by run number. Main's builds never move `latest`.
- The relay's image is built from main only when its sources change, and for
  every release.

## Which tag to run

- `latest`: every release. What compose.release.yaml, compose.tailscale.yaml
  and the Kubernetes example run.
- `0.2`: that minor version's patches only, so nothing changes how it's set
  up. (`0` follows 0.x's minors too.)
- `0.2.0`: exactly that, until you change it. Pin the digest too
  (`0.2.0@sha256:…`, from the Release) to be sure it's the one signed.
- `edge`, or a `<run>-<sha>`: main, merge by merge. Not for most servers.

docs/server.md, "Upgrading", has the steps on each platform.

## Signatures

Every image is signed, keyless (Sigstore), by this repo's
`.github/workflows/build.yml`. The certificate names the ref it ran on:
`refs/heads/main` for main's builds, `refs/tags/v0.2.0` for a release's. To
check a release:

```sh
cosign verify ghcr.io/deplane-me/deplane:0.2.0 \
  --certificate-identity https://github.com/deplane-me/deplane/.github/workflows/build.yml@refs/tags/v0.2.0 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

A cluster that admits only main's builds (the author's, whose admission
policy trusts `build.yml@refs/heads/main` and whose image automation follows
`<run>-<sha>`) never sees a release's images, and needn't: a release's
commit was built from main already. A cluster running releases trusts
`build.yml@refs/tags/v*`.

## Don't break

- `build.yml`'s name: its run number orders main's `<run>-<sha>` tags.
  `IMAGE_RUN_OFFSET` (a repo variable) carries them on in a new repo.
- A release tag is `vX.Y.Z`, no pre-release suffix: the plan refuses
  anything else.
