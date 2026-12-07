#!/usr/bin/env bash
# Runs `just <recipe>` in the Mac's desktop session through a one-off
# LaunchAgent and streams its output. Over SSH
# the login keychain (the Apple ID in Xcode, the signing key) is locked; in
# the desktop session it isn't, so signing works without a password. Needs
# someone logged in on the Mac.
set -euo pipefail

recipe="${1:?usage: desktop.sh <recipe>}"
here="$(cd "$(dirname "$0")/.." && pwd)"
label="me.deplane.server.${recipe#_}"
domain="gui/$(id -u)"
log="$here/build/${recipe#_}.log"
plist="$(mktemp -d)/$label.plist"

# A LaunchAgent starts with launchd's environment, not this one: pass on the
# DEPLANE_* settings (DEPLANE_PAGE_DIR, mac-release's DEPLANE_RELEASE_DIR).
env=""
for name in $(compgen -v DEPLANE_); do
    value="${!name}"
    value="${value//&/&amp;}"
    value="${value//</&lt;}"
    value="${value//>/&gt;}"
    env+="<key>$name</key><string>$value</string>"
done

cat > "$plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key><array>
    <string>$(command -v just)</string><string>--justfile</string><string>$here/justfile</string><string>$recipe</string>
  </array>
  <key>WorkingDirectory</key><string>$here</string>
  <key>EnvironmentVariables</key><dict>$env</dict>
  <key>StandardOutPath</key><string>$log</string>
  <key>StandardErrorPath</key><string>$log</string>
</dict></plist>
PLIST

mkdir -p "$here/build"
: > "$log"
launchctl bootout "$domain/$label" 2>/dev/null || true
launchctl bootstrap "$domain" "$plist"
trap 'kill "$tail_pid" 2>/dev/null; launchctl bootout "$domain/$label" 2>/dev/null; rm -rf "$(dirname "$plist")"' EXIT
tail -f "$log" & tail_pid=$!
disown "$tail_pid"
launchctl kickstart "$domain/$label"

# "last exit code" reads "(never exited)" until the run ends.
code=""
while [ -z "$code" ]; do
    sleep 1
    code="$(launchctl print "$domain/$label" | sed -n 's/.*last exit code = \([0-9][0-9]*\).*/\1/p')"
done
sleep 1
exit "$code"
