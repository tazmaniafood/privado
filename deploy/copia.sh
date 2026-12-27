#!/bin/bash
# Copia de la base de datos. Conserva las últimas 14. No incluye los archivos subidos.
set -euo pipefail
D=/var/lib/hoytetoca/backups
F="$D/db-$(date +%F-%H%M%S).dump"
pg_dump -Fc -d hoytetoca -f "$F.tmp"
pg_restore -l "$F.tmp" >/dev/null
mv "$F.tmp" "$F"
ls -1t "$D"/db-*.dump | tail -n +15 | xargs -r rm --
