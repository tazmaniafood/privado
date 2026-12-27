#!/bin/bash
# Lo ejecuta Omar: conecta su cuenta de Claude. El permiso dura un año.
set -euo pipefail
F=/etc/hoytetoca/.env
[ -t 0 ] && [ -e "$F" ] || { echo "Ejecútalo con ssh -t, después de instalar la app."; exit 1; }
echo "Abre el enlace que aparece, entra con tu cuenta y pega aquí el código que te dé."
env -u ANTHROPIC_API_KEY claude setup-token
echo
echo "Copia el permiso de arriba (empieza por sk-ant-oat) y pégalo aquí. No se verá."
IFS= read -rsp "Permiso: " T; echo
T=$(printf %s "$T" | tr -d '[:space:]')
[[ "$T" =~ ^sk-ant-oat[A-Za-z0-9_-]{40,}$ ]] || { echo "Eso no parece el permiso completo. No cambié nada."; exit 1; }
N=$(mktemp /etc/hoytetoca/.nuevo.XXXX)
{ grep -vE '^(CLAUDE_CODE_OAUTH_TOKEN|IA)=' "$F" || true; echo "IA=cuenta"; echo "CLAUDE_CODE_OAUTH_TOKEN=$T"; } > "$N"
chown root:hoytetoca "$N"; chmod 640 "$N"; mv "$N" "$F"
clear
systemctl restart hoytetoca
echo "Listo. La app ya usa tu cuenta de Claude."
