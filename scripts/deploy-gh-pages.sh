#!/usr/bin/env bash
set -euo pipefail

npm run build

REMOTE_URL="$(git remote get-url origin)"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

cp -r dist/. "$TMP_DIR/"
touch "$TMP_DIR/.nojekyll"

git -C "$TMP_DIR" init -b gh-pages
git -C "$TMP_DIR" add -A
git -C "$TMP_DIR" commit -m "Deploy Kora dist to GitHub Pages"
git -C "$TMP_DIR" push -f "$REMOTE_URL" gh-pages:gh-pages
echo "Published clean dist/ to gh-pages branch!"
