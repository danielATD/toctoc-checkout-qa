#!/usr/bin/env bash
# Puts the store's code in .app at the commit written in app.lock.
# APP_REPO defaults to the private GitHub repo (needs read access). A local clone path works too:
#   APP_REPO=/path/to/tienda-dropi npm run app:fetch
# Only reads from APP_REPO. Never pushes.
set -euo pipefail
cd "$(dirname "$0")/.."
REPO="${APP_REPO:-git@github.com:danielATD/tienda-dropi.git}"
SHA="$(tr -d '[:space:]' < app.lock)"
if [ ! -d .app/.git ]; then
  git clone --quiet "$REPO" .app
fi
git -C .app fetch --quiet "$REPO" "$SHA" 2>/dev/null || git -C .app fetch --quiet "$REPO"
git -C .app checkout --quiet --detach "$SHA"
echo ".app is at $(git -C .app rev-parse --short HEAD)"
