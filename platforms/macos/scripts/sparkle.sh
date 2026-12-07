#!/usr/bin/env bash
# Sparkle's command-line tools for Deplane Server's auto-update
# (App/System/Updater.swift):
#   sparkle.sh key                        make the EdDSA key once (login keychain) and print its public half
#   sparkle.sh appcast <zip> <url> <out>  sign <zip> and write the appcast <out>: one item, the
#                                         build in <zip>, downloaded from <url> (the GitHub
#                                         Release's DeplaneServer.zip)
# The private key: SPARKLE_PRIVATE_KEY (the key itself, as `generate_keys -x`
# exports it: a CI secret), else the file SPARKLE_KEY_FILE (by default the one
# `sparkle.sh key` exports). It never goes in the repo. Losing it means
# installed apps can't update: back it up with `generate_keys -x <file>`.
set -euo pipefail

version="2.10.1"
tools="${SPARKLE_TOOLS:-$HOME/Library/Caches/deplane-sparkle/$version}"
# The keychain account the key was made under, and the file it's exported
# to (both kept from when the app had another name: the key is the same one,
# and DEPLANE_SPARKLE_PUBLIC_KEY in project.yml is its public half).
account="${SPARKLE_ACCOUNT:-flights-server}"
key_file="${SPARKLE_KEY_FILE:-$HOME/Library/Application Support/flights-sparkle/ed25519-private-key}"

if [ ! -x "$tools/bin/generate_appcast" ]; then
    mkdir -p "$tools"
    curl -fsSL "https://github.com/sparkle-project/Sparkle/releases/download/$version/Sparkle-$version.tar.xz" \
        | tar -xJ -C "$tools"
fi

case "${1:-}" in
    key)
        # generate_appcast reads the exported file rather than the keychain
        # item: reading the item itself, it's a different program from the
        # one that made it, so macOS asks "allow access" on the Mac's screen
        # and waits for a click.
        "$tools/bin/generate_keys" --account "$account" >/dev/null
        if [ ! -s "$key_file" ]; then
            mkdir -p "$(dirname "$key_file")"
            chmod 700 "$(dirname "$key_file")"
            (umask 077 && "$tools/bin/generate_keys" --account "$account" -x "$key_file")
        fi
        "$tools/bin/generate_keys" --account "$account" -p
        ;;
    appcast)
        zip="${2:?usage: sparkle.sh appcast <zip> <url> <out>}"
        url="${3:?usage: sparkle.sh appcast <zip> <url> <out>}"
        out="${4:?usage: sparkle.sh appcast <zip> <url> <out>}"
        work="$(mktemp -d)"
        trap 'rm -rf "$work"' EXIT
        # generate_appcast names the enclosure <prefix><file name>: the
        # file alone in a folder, named as the URL ends.
        cp "$zip" "$work/$(basename "$url")"
        args=(--download-url-prefix "${url%/*}/" --link "https://deplane.me/" --maximum-deltas 0)
        if [ -n "${SPARKLE_PRIVATE_KEY:-}" ]; then
            printf '%s' "$SPARKLE_PRIVATE_KEY" | "$tools/bin/generate_appcast" --ed-key-file - "${args[@]}" "$work"
        else
            [ -s "$key_file" ] || { echo "no Sparkle key: set SPARKLE_PRIVATE_KEY, or run just sparkle-key" >&2; exit 1; }
            "$tools/bin/generate_appcast" --ed-key-file "$key_file" "${args[@]}" "$work"
        fi
        cp "$work/appcast.xml" "$out"
        ;;
    *)
        echo "usage: sparkle.sh key | appcast <zip> <url> <out>" >&2
        exit 2
        ;;
esac
