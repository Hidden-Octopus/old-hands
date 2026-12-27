#!/bin/sh
# Builds build/OldHands.app from mac/OldHands.swift with the Xcode Command Line Tools.
# Nothing is installed outside this folder. Delete build/ to undo.
set -eu
cd "$(dirname "$0")/.."
if ! command -v swiftc >/dev/null 2>&1; then
  echo "swiftc not found. Install the Command Line Tools with: xcode-select --install"; exit 1
fi
APP=${1:-build/OldHands.app} # another path tries a build without touching the one macOS has allowed
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS"
cp mac/Info.plist "$APP/Contents/Info.plist"
# Built for macOS 11 and later, whatever this Mac runs.
swiftc -O -target "$(uname -m)-apple-macosx11.0" -o "$APP/Contents/MacOS/OldHands" mac/OldHands.swift
# Ad-hoc signature: macOS ties the Screen Recording and Accessibility permissions to it.
# Rebuilding changes the signature, so macOS may ask for the permissions again.
codesign --force --sign - "$APP" >/dev/null
echo "Built $APP"
echo "Next: connect your AI app (see README), then grant Screen Recording and Accessibility to Old Hands when macOS asks."
