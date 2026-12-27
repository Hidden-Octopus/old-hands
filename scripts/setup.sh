#!/bin/sh
# Checks this Mac, builds the helper, runs the safety tests, and prints the line that connects your AI app.
# It installs nothing outside this folder and changes no settings.
set -eu
cd "$(dirname "$0")/.."
[ "$(uname)" = "Darwin" ] || { echo "Old Hands runs on a Mac."; exit 1; }
echo "macOS $(sw_vers -productVersion) on $(uname -m)"
command -v node >/dev/null 2>&1 || { echo "Node is missing. Get version 18 or later from https://nodejs.org, then run this again."; exit 1; }
[ "$(node -p 'parseInt(process.versions.node)')" -ge 18 ] || { echo "Node $(node -v) is too old. Get version 18 or later from https://nodejs.org."; exit 1; }
xcode-select -p >/dev/null 2>&1 || { echo "Apple's free Command Line Tools are missing. Run: xcode-select --install   Then run this again."; exit 1; }
# A rebuild makes macOS forget the two permissions, so only build when something changed.
if [ ! -x build/OldHands.app/Contents/MacOS/OldHands ] || [ mac/OldHands.swift -nt build/OldHands.app/Contents/MacOS/OldHands ]; then sh scripts/build-mac.sh; else echo "The helper is already built."; fi
node --test test/*.test.mjs >/dev/null || { echo "The safety tests failed, so please don't use this copy. Details: npm test"; exit 1; }
echo "Safety tests passed."
NODE="$(command -v node)"
cat <<TXT

Ready. Now connect your AI app.

Claude Code: run this in the folder you'll work from
  claude mcp add old-hands -- "$NODE" "$PWD/src/server.mjs"

Claude Desktop: Settings > Developer > Edit Config, add this inside "mcpServers", then quit and reopen the app
  "old-hands": { "command": "$NODE", "args": ["$PWD/src/server.mjs"] }

Then say: "Use Old Hands. Look at my screen and point at the Trash."
macOS will ask you to allow OldHands twice: Screen Recording and Accessibility.
TXT
