#!/usr/bin/env bash
set -euo pipefail

DOMAIN="${1:-}"
EMAIL="${2:-}"

if [ -z "$DOMAIN" ]; then
  read -rp "Enter your Dynu domain (e.g. paymetshare.dynu.net): " DOMAIN
fi
if [ -z "$EMAIL" ]; then
  read -rp "Enter your email for Let's Encrypt SSL: " EMAIL
fi

APP_DIR="$HOME/PaymetShareApp"
REPO_URL="https://github.com/MicKeY-TM/PaymetShareApp.git"

echo "=== [1/7] Checking swap (for 1GB AMD / low-RAM VMs) & opening firewall ports ==="
if [ "$(swapon --show | wc -l)" -eq 0 ] && [ "$(free -m | awk '/^Mem:/{print $2}')" -lt 2500 ]; then
  echo "[INFO] Creating 2GB swapfile for 1GB RAM stability..."
  sudo fallocate -l 2G /swapfile || sudo dd if=/dev/zero of=/swapfile bs=1M count=2048
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi
export DEBIAN_FRONTEND=noninteractive
sudo -E apt-get update -y
echo iptables-persistent iptables-persistent/autosave_v4 boolean true | sudo debconf-set-selections || true
echo iptables-persistent iptables-persistent/autosave_v6 boolean true | sudo debconf-set-selections || true
sudo -E apt-get install -y curl git openssl iptables-persistent || sudo -E apt-get install -y curl git openssl
sudo ufw allow 22/tcp || true
sudo ufw allow 80/tcp || true
sudo ufw allow 443/tcp || true
sudo ufw --force enable || true
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT || true
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT || true
sudo netfilter-persistent save || true

echo "=== [2/7] Installing Docker & Docker Compose ==="
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER" || true
fi

DOCKER="docker"
if ! docker ps >/dev/null 2>&1; then
  DOCKER="sudo docker"
fi

echo "=== [3/7] Cloning / Updating repository ==="
if [ -d "$APP_DIR/.git" ]; then
  cd "$APP_DIR"
  git pull origin main
else
  git clone "$REPO_URL" "$APP_DIR"
  cd "$APP_DIR"
fi

echo "=== [4/7] Generating .env with secure random secrets ==="
if [ ! -f "$APP_DIR/.env" ]; then
  DB_PASS="$(openssl rand -hex 16)"
  JWT_ACC="$(openssl rand -hex 32)"
  JWT_REF="$(openssl rand -hex 32)"
  ADMIN_PASS="$(openssl rand -hex 12)"
  cat > "$APP_DIR/.env" <<EOF
NODE_ENV=production
PORT=3000
CORS_ORIGIN=https://${DOMAIN}

POSTGRES_USER=pymet_user
POSTGRES_PASSWORD=${DB_PASS}
POSTGRES_DB=pymet_sharing
DATABASE_URL=postgresql://pymet_user:${DB_PASS}@postgres:5432/pymet_sharing?schema=public

JWT_ACCESS_SECRET=${JWT_ACC}
JWT_REFRESH_SECRET=${JWT_REF}
ACCESS_TOKEN_TTL=15m
REFRESH_TOKEN_TTL_DAYS=3650
ENABLE_LOCAL_TEST_AUTH=false
ADMIN_PANEL_PASSCODE=${ADMIN_PASS}

SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
SMTP_FROM=

UPLOAD_DIR=./uploads
MAX_UPLOAD_BYTES=5242880
EOF
fi

echo "=== [5/7] Building and starting containers (this takes ~3-5 mins on 1GB VM) ==="
$DOCKER compose build --progress=plain
$DOCKER compose up -d
sleep 5

echo "=== [6/7] Requesting Free Let's Encrypt SSL for ${DOMAIN} ==="
if $DOCKER run --rm \
  -v paymetshareapp_certbot_www:/var/www/certbot \
  -v paymetshareapp_certbot_conf:/etc/letsencrypt \
  certbot/certbot certonly --webroot \
  -w /var/www/certbot \
  -d "$DOMAIN" \
  --email "$EMAIL" \
  --agree-tos --no-eff-email; then

  cat > "$APP_DIR/infra/nginx/nginx.conf" <<NGINXEOF
worker_processes auto;
events { worker_connections 1024; }
http {
  include /etc/nginx/mime.types;
  default_type application/octet-stream;
  sendfile on;
  client_max_body_size 10M;

  map \$http_upgrade \$connection_upgrade {
    default upgrade;
    '' close;
  }

  server {
    listen 80;
    server_name ${DOMAIN};
    location /.well-known/acme-challenge/ { root /var/www/certbot; }
    location / { return 301 https://\$host\$request_uri; }
  }

  server {
    listen 443 ssl;
    server_name ${DOMAIN};

    ssl_certificate /etc/letsencrypt/live/${DOMAIN}/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/${DOMAIN}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;

    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;

    location /api/ {
      proxy_pass http://backend:3000;
      proxy_http_version 1.1;
      proxy_set_header Host \$host;
      proxy_set_header X-Real-IP \$remote_addr;
      proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
      proxy_set_header X-Forwarded-Proto \$scheme;
    }

    location /ws/ {
      proxy_pass http://backend:3000;
      proxy_http_version 1.1;
      proxy_set_header Upgrade \$http_upgrade;
      proxy_set_header Connection \$connection_upgrade;
      proxy_set_header Host \$host;
      proxy_set_header X-Real-IP \$remote_addr;
    }

    location / {
      proxy_pass http://frontend:80;
      proxy_http_version 1.1;
      proxy_set_header Host \$host;
      proxy_set_header X-Real-IP \$remote_addr;
    }
  }
}
NGINXEOF

  $DOCKER compose restart nginx
  SSL_STATUS="https://${DOMAIN}"
else
  echo "[WARN] SSL issuance failed (verify DNS points to this VM's IP). HTTP is live."
  SSL_STATUS="http://${DOMAIN}"
fi

echo "=== [7/7] Configuring daily automated backups ==="
chmod +x "$APP_DIR/infra/scripts/backup.sh" "$APP_DIR/infra/scripts/restore.sh"
(crontab -l 2>/dev/null | grep -v "PaymetShareApp/infra/scripts/backup.sh" || true; echo "0 2 * * * cd $APP_DIR && ./infra/scripts/backup.sh >> $HOME/pymet_backup.log 2>&1") | crontab -

echo ""
echo "=================================================="
echo "  PaymetShareApp Deployment Complete!"
echo "  URL: ${SSL_STATUS}"
echo "  Optional: Edit ${APP_DIR}/.env to add SMTP_USER/SMTP_PASS for Email OTP, then run:"
echo "  cd ${APP_DIR} && $DOCKER compose up -d"
echo "=================================================="
