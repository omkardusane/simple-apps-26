#!/usr/bin/env bash
# Deploy a static app folder to x.swayantech.com under two routes:
#   https://x.swayantech.com/<name>/   main route, <name> = the folder name
#   https://x.swayantech.com/<slug>/   short slug
#
# Usage: SSH_KEY=/path/to/key.pem ./deploy.sh <app-folder> <slug>
#   e.g. ./deploy.sh aligner-tracker dent
set -euo pipefail

DIR="$(cd "${1:?app folder}" && pwd)"
SLUG="${2:?short slug}"
NAME="$(basename "$DIR")"
HOST="${DEPLOY_HOST:-ubuntu@x.swayantech.com}"
WEBROOT="/var/www/$NAME"
SITE="/etc/nginx/sites-enabled/x.swayantech.com"
SSH=(ssh -i "${SSH_KEY:?set SSH_KEY to the server .pem file}" -o IdentitiesOnly=yes ${SSH_OPTS:-})

[ -f "$DIR/index.html" ] || { echo "$DIR has no index.html" >&2; exit 1; }

# 1. Files
"${SSH[@]}" "$HOST" "sudo mkdir -p $WEBROOT && sudo chown ubuntu:ubuntu $WEBROOT"
COPYFILE_DISABLE=1 tar -C "$DIR" -cz \
  --exclude ./tests --exclude ./README.md --exclude ./deploy.sh --exclude .DS_Store --exclude ./.git . |
  "${SSH[@]}" "$HOST" "find $WEBROOT -mindepth 1 -delete && tar -xz -C $WEBROOT"

# 2. nginx: one location per route, added only if missing.
#    The config is backed up and tested before nginx reloads.
"${SSH[@]}" "$HOST" ROUTES="'$NAME $SLUG'" WEBROOT="$WEBROOT" SITE="$SITE" bash -s <<'REMOTE'
set -euo pipefail
SITE="$(sudo readlink -f "$SITE")"
BLOCK=""
for R in $ROUTES; do
  if sudo grep -q "location /$R/ " "$SITE"; then
    sudo grep "location /$R/ " "$SITE" | grep -q "alias $WEBROOT/;" ||
      { echo "/$R/ is already used by another app in $SITE" >&2; exit 1; }
  else
    BLOCK="$BLOCK    location = /$R { return 301 /$R/; }\n    location /$R/ { alias $WEBROOT/; index index.html; add_header Cache-Control no-cache; }\n"
  fi
done
if [ -n "$BLOCK" ]; then
  BACKUP="$HOME/nginx-x.swayantech.com.$(date +%Y%m%d-%H%M%S).bak"
  sudo cp "$SITE" "$BACKUP"
  sudo sed -i "0,/client_max_body_size.*/s||&\n\n$BLOCK|" "$SITE"
  if ! sudo nginx -t; then
    sudo cp "$BACKUP" "$SITE"; echo "nginx config rejected; restored $BACKUP" >&2; exit 1
  fi
  sudo systemctl reload nginx
  echo "nginx: routes added (backup at $BACKUP)"
else
  echo "nginx: routes already configured"
fi
REMOTE

echo "Live at https://x.swayantech.com/$SLUG/ and https://x.swayantech.com/$NAME/"
