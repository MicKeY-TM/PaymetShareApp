# Production Deployment Guide — Oracle Cloud ARM64 Always Free + Dynu + Free SSL

## Quick Single-Command Setup (Recommended)
After creating your Ubuntu ARM64 VM on Oracle Cloud (with ports `80` and `443` open in Oracle VCN Security List) and pointing your Dynu domain (e.g. `paymetshare.dynu.net`) to the VM's Public IP, SSH into the VM and run **one command**:

```bash
curl -fsSL https://raw.githubusercontent.com/MicKeY-TM/PaymetShareApp/main/infra/scripts/oracle-setup.sh | bash -s -- paymetshare.dynu.net your-email@gmail.com
```

This automatically opens UFW/iptables, installs Docker, clones the repo, generates strong random secrets in `.env`, builds & starts the app, issues a free Let's Encrypt HTTPS certificate, configures Nginx SSL, and schedules daily automated database backups.

---

## 1. Oracle Cloud VM Setup (Always Free ARM64)
1. Create an **Ubuntu 22.04 / 24.04 ARM64 (Ampere A1)** instance in Oracle Cloud Always Free Tier.
2. In Oracle Cloud **VCN Security List**, open **TCP 80 (HTTP)**, **TCP 443 (HTTPS)**, and **TCP 22 (SSH)** only. Never open `5432` or `3000` publicly.
3. On the VM, open UFW and install Docker + Docker Compose:
```bash
sudo apt update && sudo apt upgrade -y
sudo ufw allow 22/tcp && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw enable
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
```

## 2. Free Domain via Dynu DDNS
1. Create a free account at https://www.dynu.com and add a free hostname (e.g. `paymetshare.dynu.net`) pointing to your Oracle VM's public IPv4 address.
2. (Optional) Configure `ddclient` on the VM if your IP is dynamic, or use Oracle's Reserved Public IP.

## 3. Deploy Application
```bash
git clone https://github.com/MicKeY-TM/PaymetShareApp.git
cd PaymetShareApp
cp .env.example .env
# Edit .env with strong random secrets, POSTGRES_PASSWORD, CORS_ORIGIN=https://paymetshare.dynu.net, and Gmail/Brevo SMTP credentials
docker compose up -d --build
```

## 4. Free SSL Certificate (Let's Encrypt)
Run Certbot via Docker using the Nginx webroot:
```bash
docker run --rm -v $(pwd)/certbot_www:/var/www/certbot -v $(pwd)/certbot_conf:/etc/letsencrypt certbot/certbot certonly --webroot -w /var/www/certbot -d paymetshare.dynu.net --email you@example.com --agree-tos --no-eff-email
```
Then add the `listen 443 ssl;` server block in `infra/nginx/nginx.conf` pointing to `/etc/letsencrypt/live/paymetshare.dynu.net/fullchain.pem` and `privkey.pem`, and reload Nginx:
```bash
docker compose restart nginx
```

## 5. Automated Daily Backups
```bash
chmod +x infra/scripts/backup.sh infra/scripts/restore.sh
# Add daily 2:00 AM cron job:
(crontab -l 2>/dev/null; echo "0 2 * * * cd /home/ubuntu/PaymetShareApp && ./infra/scripts/backup.sh >> /var/log/pymet_backup.log 2>&1") | crontab -
```

## 6. Installing as a Mobile App (Android & iOS) + Desktop Web
- **Desktop**: Open `https://paymetshare.dynu.net` in any browser.
- **Android**: Open in Chrome → tap **⋮ Menu** → **Install App** (creates a full-screen app icon with offline draft support).
- **iOS (iPhone/iPad)**: Open in Safari → tap **Share** → **Add to Home Screen**.
