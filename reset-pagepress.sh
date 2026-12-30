#!/bin/bash

# PagePress reset script: deletes the database, uploads and fonts of this installation.
# - Makes a backup first. If the backup fails, nothing is deleted
# - Stops only the processes that run from this folder
# - Uses the database path of apps/api/.env (DATABASE_URL), not a fixed folder
# - Keeps node_modules, the lockfile and the backups in data/backups

set -uo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# The database path: the environment wins, then apps/api/.env, then the default of the API
DB_URL="${DATABASE_URL:-}"
if [ -z "$DB_URL" ] && [ -f apps/api/.env ]; then
  DB_URL=$(grep -E '^DATABASE_URL=' apps/api/.env | tail -n 1 | cut -d= -f2- | tr -d '"'"'" | tr -d '\r')
fi
DB_URL="${DB_URL:-./data/pagepress.db}"
DB_URL="${DB_URL#file:}"
case "$DB_URL" in
  /*) DB_FILE="$DB_URL" ;;
  *) DB_FILE="$SCRIPT_DIR/apps/api/$DB_URL" ;;
esac
DATA_DIR="$(dirname "$DB_FILE")"

echo -e "${YELLOW}PagePress reset${NC}"
echo ""
echo -e "${RED}This will permanently delete:${NC}"
echo "  • The database: $DB_FILE"
echo "  • The uploads and fonts in: $DATA_DIR"
echo "  • The build output (dist folders)"
echo ""
echo "A backup is made first and kept in: $DATA_DIR/backups"
echo ""
read -p "Type 'YES' to continue: " CONFIRM
if [ "$CONFIRM" != "YES" ]; then
  echo -e "${YELLOW}Reset cancelled.${NC}"
  exit 0
fi

# Step 1: Backup. If it fails, the reset stops here
echo -e "${YELLOW}[1/4] Making a backup...${NC}"
if [ -f "$DB_FILE" ]; then
  if ! (pnpm backup); then
    echo -e "${RED}The backup failed. Nothing was deleted.${NC}"
    exit 1
  fi
  echo -e "${GREEN}✓ Backup made${NC}"
else
  echo "No database yet, nothing to back up"
fi

# Step 2: Stop the processes that run from this folder, and nothing else
echo -e "${YELLOW}[2/4] Stopping PagePress processes...${NC}"
# Only node processes whose working folder is inside this one. Editors and shells are not touched
for pid in $(pgrep -x node 2>/dev/null); do
  cwd=$(readlink "/proc/$pid/cwd" 2>/dev/null || lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')
  case "$cwd" in
    "$SCRIPT_DIR"|"$SCRIPT_DIR"/*)
      kill -TERM "$pid" 2>/dev/null && echo "  stopped process $pid"
      ;;
  esac
done
sleep 1
echo -e "${GREEN}✓ Done${NC}"

# Step 3: Delete the database and its files
echo -e "${YELLOW}[3/4] Deleting the database...${NC}"
rm -f "$DB_FILE" "$DB_FILE-wal" "$DB_FILE-shm"
echo -e "${GREEN}✓ Database deleted${NC}"

# Step 4: Delete the uploads, the fonts and the build output. node_modules and the lockfile stay
echo -e "${YELLOW}[4/4] Deleting uploads, fonts and build output...${NC}"
rm -rf "$DATA_DIR/uploads" "$DATA_DIR/fonts"
mkdir -p "$DATA_DIR/uploads" "$DATA_DIR/fonts"
rm -rf apps/api/dist apps/admin/dist packages/types/dist
echo -e "${GREEN}✓ Done${NC}"

echo ""
echo -e "${GREEN}Reset finished.${NC}"
echo "  1. Run: pnpm dev"
echo "  2. Visit: http://localhost:5173/pp-admin/"
echo "  3. Create a new super admin account"
