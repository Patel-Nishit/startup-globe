# Deploying Startup Globe (beta)

One small server runs everything: Caddy (HTTPS) in front of Next.js on port 3000, which passes `/api` to FastAPI on port 8000. Neither app port is open to the internet.

## 1. Make the server

- AWS Lightsail: Ubuntu 24.04, the 2 GB plan (about $12 a month). Or EC2 `t3.small` with a 30 GB disk.
- Give it a static IP. In the firewall (Lightsail networking tab or the EC2 security group), allow only ports 22, 80 and 443.
- Backups to S3 are optional. Without `BACKUP_S3`, the server keeps 14 daily copies in `backend/data/backups`, and you copy them to your computer now and then (see Checking). For S3: make a private bucket, then give the server access to it (an IAM role on EC2, or `aws configure` with a key limited to that bucket on Lightsail).

## 2. Put the code on it

```bash
ssh ubuntu@SERVER_IP
git clone https://github.com/Patel-Nishit/startUp-globe.git startup-globe
```

## 3. Copy the data from your computer

The imported data and the readers' database are not in git. From this computer, in the project folder:

```bash
rsync -az --info=progress2 backend/data/ ubuntu@SERVER_IP:startup-globe/backend/data/
```

## 4. Set up and start

```bash
cd ~/startup-globe
bash deploy/setup.sh your-domain.com            # add your G-XXXXXXXXXX as a second word to turn on Analytics
nano backend/.env                               # set ADMIN_TOKEN, SEC_CONTACT_EMAIL, BACKUP_S3
sudo systemctl restart startup-globe-backend
```

Then point the domain's DNS `A` record at the server's IP. Caddy gets the HTTPS certificate on its own once DNS reaches the server.

## Updating

```bash
cd ~/startup-globe && git pull && bash deploy/setup.sh your-domain.com
```

## Checking

- Logs: `journalctl -u startup-globe-backend -f` and `journalctl -u startup-globe-frontend -f`
- Backups: `systemctl list-timers startup-globe-backup` and `ls backend/data/backups`
- Copy the backups to your computer (do this weekly when there is no S3): `rsync -az ubuntu@SERVER_IP:startup-globe/backend/data/backups/ ./server-backups/`
- Restore a backup: stop the backend, copy the backup over `backend/data/app.db`, start it again.
- Ideas and submissions: open `https://your-domain.com/admin` with the ADMIN_TOKEN.

The data imports refresh themselves inside the backend every 6 hours. Set `REFRESH=off` in `backend/.env` to stop that.
