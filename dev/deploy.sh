#!/bin/sh
# Copy this repository into a Foundry Data folder as systems/mta20.
#   FOUNDRY_DATA=/path/to/FoundryVTT/Data sh dev/deploy.sh
# storage/ (your PDF library) is never deleted; packs are replaced only when not locked by a running server.
set -e
S="$(cd "$(dirname "$0")/.." && pwd)"
D="${FOUNDRY_DATA:?Set FOUNDRY_DATA to your Foundry Data folder}/systems/mta20"
mkdir -p "$D"
for f in "$S"/*; do
  n=$(basename "$f")
  case "$n" in
    dev|README.md) continue ;;
    packs) continue ;;
    storage) mkdir -p "$D/storage/mta20-library"; cp "$f/mta20-library/README.txt" "$D/storage/mta20-library/README.txt"; continue ;;
  esac
  rm -rf "$D/$n"; cp -r "$f" "$D/"
done
if rm -rf "$D/packs" 2>/dev/null; then cp -r "$S/packs" "$D/"; else echo "packs in use: left as they are"; fi
echo "deployed to $D"
