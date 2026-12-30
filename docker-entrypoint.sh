#!/bin/sh
# PagePress v0.0.40 - 2026-12-31
# Docker creates a missing data folder as root, and older images used another user. Hand the folder
# to the user "node", then run the command as that user
set -e

if [ "$(id -u)" = "0" ]; then
  # Only the files that belong to somebody else
  find /app/data ! -user node -exec chown node:node {} +
  exec su-exec node "$@"
fi

exec "$@"
