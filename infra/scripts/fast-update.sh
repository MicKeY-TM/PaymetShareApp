#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-$HOME/PaymetShareApp}"
if [ ! -d "$APP_DIR/.git" ] && [ -d "/root/PaymetShareApp/.git" ]; then
  APP_DIR="/root/PaymetShareApp"
elif [ ! -d "$APP_DIR/.git" ] && [ -d "/home/ubuntu/PaymetShareApp/.git" ]; then
  APP_DIR="/home/ubuntu/PaymetShareApp"
fi

cd "$APP_DIR"

DOCKER="docker"
if ! docker ps >/dev/null 2>&1; then
  DOCKER="sudo docker"
fi

FORCE=false
if [ "${1:-}" = "--force" ] || [ "${1:-}" = "-f" ]; then
  FORCE=true
fi

OLD_SHA="$(git rev-parse HEAD)"
git pull origin main
NEW_SHA="$(git rev-parse HEAD)"

if [ "$OLD_SHA" = "$NEW_SHA" ] && [ "$FORCE" = false ]; then
  echo "[INFO] Git is already at latest commit ($NEW_SHA)."
  echo "[INFO] If you ran 'git pull' manually before this script, run with --force:"
  echo "       bash infra/scripts/fast-update.sh --force"
  exit 0
fi

BUILD_BACKEND=false
BUILD_FRONTEND=false
RUN_MIGRATE=false

if [ "$FORCE" = true ]; then
  BUILD_BACKEND=true
  BUILD_FRONTEND=true
  RUN_MIGRATE=true
else
  CHANGED_FILES="$(git diff --name-only "$OLD_SHA" "$NEW_SHA")"
  echo "[INFO] Changed files:"
  echo "$CHANGED_FILES"

  if echo "$CHANGED_FILES" | grep -qE '^backend/'; then
    BUILD_BACKEND=true
  fi
  if echo "$CHANGED_FILES" | grep -qE '^frontend/'; then
    BUILD_FRONTEND=true
  fi
  if echo "$CHANGED_FILES" | grep -qE '^backend/prisma/migrations/'; then
    RUN_MIGRATE=true
  fi
fi

# Build sequentially to prevent 1GB RAM swap thrashing on Oracle Micro VM
if [ "$BUILD_BACKEND" = true ]; then
  echo "[1/3] Rebuilding backend (cached layers)..."
  $DOCKER compose build backend
  $DOCKER compose up -d --no-deps backend
fi

if [ "$RUN_MIGRATE" = true ]; then
  echo "[2/3] Applying Prisma migrations..."
  $DOCKER compose exec -T backend npx prisma migrate deploy
fi

if [ "$BUILD_FRONTEND" = true ]; then
  echo "[3/3] Rebuilding frontend (cached layers)..."
  $DOCKER compose build frontend
  $DOCKER compose up -d --no-deps frontend
fi

echo "[OK] Fast update complete! Current commit: $NEW_SHA"
