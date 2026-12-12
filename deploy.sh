#!/usr/bin/env bash
# Updates the API on the VPS to the latest `main` and restarts it.
#
# Run on the server, from anywhere:
#   ~/app/deploy.sh
#
# What it does: pulls the latest code, installs packages, regenerates the
# Prisma client, applies any new database migrations, restarts the PM2
# process and checks /api/health answers. It stops at the first failing step,
# so a broken install or migration never restarts the running API.
#
# Server layout it expects: repo cloned to ~/app, Backend/.env in place,
# PM2 process named "crix-api" on port 5000, Nginx in front of it.

set -euo pipefail

APP_NAME="crix-api"
HEALTH_URL="http://localhost:5000/api/health"

# Everything runs inside main(), which bash reads in full before starting.
# `git pull` may rewrite this very file mid-run; without the function, bash
# would keep reading the new version from the old position.
main() {
  local repo
  repo="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  cd "$repo"

  echo "==> Pulling latest code"
  local before after
  before="$(git rev-parse --short HEAD)"
  git pull --ff-only
  after="$(git rev-parse --short HEAD)"
  if [ "$before" = "$after" ]; then
    echo "    Already up to date ($after). Restarting anyway."
  else
    echo "    $before -> $after"
    git --no-pager log --oneline "$before..$after" | head -20
  fi

  cd "$repo/Backend"

  echo "==> Installing packages"
  npm ci --no-audit --no-fund

  echo "==> Generating Prisma client"
  npx prisma generate

  echo "==> Applying database migrations"
  npx prisma migrate deploy

  echo "==> Restarting $APP_NAME"
  pm2 restart "$APP_NAME" --update-env
  pm2 save >/dev/null

  echo "==> Checking health"
  local i
  for i in $(seq 1 15); do
    if curl -fsS "$HEALTH_URL" >/dev/null 2>&1; then
      echo "    OK: $HEALTH_URL answered. Deployed $after."
      exit 0
    fi
    sleep 2
  done

  echo "!!  $HEALTH_URL did not answer within 30 seconds. Recent logs:" >&2
  pm2 logs "$APP_NAME" --lines 40 --nostream >&2 || true
  exit 1
}

main "$@"
