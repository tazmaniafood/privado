#!/bin/bash
# Instala o actualiza la app. Se ejecuta como root en el servidor: bash /opt/hoytetoca/deploy/actualizar.sh
set -euo pipefail
cd /opt/hoytetoca
git pull --ff-only
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
install -d -o hoytetoca -g hoytetoca -m 700 /var/lib/hoytetoca /var/lib/hoytetoca/uploads /var/lib/hoytetoca/backups
install -d -o root -g hoytetoca -m 750 /etc/hoytetoca
[ -e /etc/hoytetoca/.env ] || install -o root -g hoytetoca -m 640 deploy/env.ejemplo /etc/hoytetoca/.env
install -m 644 deploy/hoytetoca.service deploy/hoytetoca-copia.service deploy/hoytetoca-copia.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable hoytetoca hoytetoca-copia.timer
systemctl start hoytetoca-copia.timer
systemctl restart hoytetoca
for i in $(seq 1 20); do
  if curl -fsS http://127.0.0.1:3000/api/health >/dev/null 2>&1; then echo "Hoy te toca está funcionando ($(git rev-parse --short HEAD))"; exit 0; fi
  sleep 1
done
echo "No arrancó. Últimas líneas:"; journalctl -u hoytetoca -n 40 --no-pager; exit 1
