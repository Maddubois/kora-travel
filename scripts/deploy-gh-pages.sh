#!/usr/bin/env bash
set -euo pipefail

npm run build

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
cp -r dist/* "$TMP_DIR/"

git checkout --orphan gh-pages-deploy
git rm -rf . >/dev/null 2>&1 || true
cp -r "$TMP_DIR/"* .
touch .nojekyll
git add -A
git commit -m "Deploy Kora dist to GitHub Pages"
git push -f origin gh-pages-deploy:gh-pages
git checkout main
git branch -D gh-pages-deploy
echo "Published to gh-pages branch!"
