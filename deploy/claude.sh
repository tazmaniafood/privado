#!/bin/bash
# Instala o actualiza Claude Code desde el repositorio firmado de Anthropic. Como root.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
FP=31DDDE24DDFAB679F42D7BD2BAA929FF1A7ECACE
K=/etc/apt/keyrings/claude-code.asc
command -v gpg >/dev/null || { apt-get update; apt-get install -y gnupg; }
install -d -m 755 /etc/apt/keyrings
T=$(mktemp); trap 'rm -f "$T"' EXIT
curl -fsSL https://downloads.claude.ai/keys/claude-code.asc -o "$T"
GOT=$(gpg --show-keys --with-colons "$T" | awk -F: '$1=="pub"{p=1} $1=="fpr"&&p{print $10;p=0}')
[ "$GOT" = "$FP" ] || { echo "La firma no coincide. No instalé nada."; exit 1; }
install -m 644 "$T" "$K"
echo "deb [signed-by=$K] https://downloads.claude.ai/claude-code/apt/stable stable main" > /etc/apt/sources.list.d/claude-code.list
apt-get update
apt-get install -y claude-code
claude --version
