#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 server (AWS Lightsail or EC2, 2 GB memory or more).
# Run on the server, from the cloned repo:  bash deploy/setup.sh example.com [G-XXXXXXXXXX]
# Run it again after `git pull` to rebuild and restart: every step is safe to repeat.
set -euo pipefail

DOMAIN="${1:?Usage: bash deploy/setup.sh your-domain.com [Google Analytics ID]}"
GA_ID="${2:-}"
APP="$(cd "$(dirname "$0")/.." && pwd)"
[ "$APP" = /home/ubuntu/startup-globe ] || { echo "Clone the repo to /home/ubuntu/startup-globe first (the service files expect it there)."; exit 1; }

# Memory for the Next.js build and the backend's first load on a 2 GB server.
if ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
  echo "/swapfile none swap sw 0 0" | sudo tee -a /etc/fstab >/dev/null
fi

# Python, Node 22, Caddy and the AWS command line (for backups to S3).
if ! command -v caddy >/dev/null; then
  sudo apt-get update
  sudo apt-get install -y python3-venv python3-pip curl debian-keyring debian-archive-keyring apt-transport-https unzip
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo apt-get update
  sudo apt-get install -y nodejs caddy
fi
if ! command -v aws >/dev/null; then
  curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-$(uname -m).zip" -o /tmp/awscli.zip
  unzip -qo /tmp/awscli.zip -d /tmp && sudo /tmp/aws/install --update
fi

# Backend.
cd "$APP/backend"
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install -q -r requirements.txt
[ -f .env ] || { cp .env.example .env; echo "Created backend/.env: fill in ADMIN_TOKEN (and the rest) now."; }
chmod 600 .env
[ -f data/cities5000.zip ] && ls data/*.gz >/dev/null 2>&1 || echo "WARNING: backend/data has no imports yet. Copy it from your computer (see deploy/README.md)."

# Frontend. Its public settings are baked in at build time.
cd "$APP/frontend"
{ echo "SITE_URL=https://$DOMAIN"; [ -n "$GA_ID" ] && echo "NEXT_PUBLIC_GA_ID=$GA_ID"; } > .env.production.local
npm ci
npm run build

# Services, web server and the daily backup.
sudo cp "$APP"/deploy/startup-globe-*.service "$APP"/deploy/startup-globe-backup.timer /etc/systemd/system/
sed "s/^DOMAIN {/$DOMAIN {/" "$APP/deploy/Caddyfile" | sudo tee /etc/caddy/Caddyfile >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable --now startup-globe-backup.timer
sudo systemctl enable startup-globe-backend startup-globe-frontend
sudo systemctl restart startup-globe-backend startup-globe-frontend caddy

echo "Done. Point $DOMAIN's DNS A record at this server, then open https://$DOMAIN"
echo "Logs: journalctl -u startup-globe-backend -f   (the first load takes a minute or two)"
