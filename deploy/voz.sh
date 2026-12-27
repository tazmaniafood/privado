#!/bin/bash
# Instala la voz propia de Sofía: Piper con Daniela (es_AR). Como root. Se puede repetir sin problema.
# Voz: Daniela, licencia CC BY-SA 4.0, https://huggingface.co/rhasspy/piper-voices
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
D=/opt/hoytetoca-voz
C=375a0fe641dea077c2a47b4e9a056d6da521eed3
U=https://huggingface.co/rhasspy/piper-voices/resolve/$C/es/es_AR/daniela/high/es_AR-daniela-high.onnx
SHA=7ceb1fc0dab349418c5b54a639ae9ee595212d7c9ea422220d8419163d5cc985
apt-get install -y python3-venv
install -d -m 755 "$D"
[ -x "$D/venv/bin/python" ] || python3 -m venv "$D/venv"
"$D/venv/bin/pip" install --quiet --no-cache-dir --only-binary :all: piper-tts==1.9.2 onnxruntime==1.32.0
if ! echo "$SHA  $D/voz.onnx" | sha256sum -c --status 2>/dev/null; then
  curl -fSL --retry 3 "$U" -o "$D/voz.tmp"
  echo "$SHA  $D/voz.tmp" | sha256sum -c --status || { rm -f "$D/voz.tmp"; echo "La voz descargada no coincide con la oficial. No la instalé."; exit 1; }
  mv "$D/voz.tmp" "$D/voz.onnx"
fi
curl -fsSL --retry 3 "$U.json" -o "$D/voz.json.tmp"
python3 -c 'import json,sys; c=json.load(open(sys.argv[1])); assert c["num_symbols"] and c["audio"]["sample_rate"]' "$D/voz.json.tmp"
mv "$D/voz.json.tmp" "$D/voz.onnx.json"
chmod -R a+rX "$D"
echo "Prueba en este servidor:"
cd / && sudo -u hoytetoca "$D/venv/bin/python" -B - "$D/voz.onnx" <<'P'
import io, resource, sys, time, wave
from piper_tts import PiperVoice
a = time.time(); v = PiperVoice.load(sys.argv[1]); b = time.time()
f = io.BytesIO()
with wave.open(f, "wb") as w: v.synthesize_wav("Buenas noches. Mañana tienes gimnasio a las seis, y te quedan ocho repasos.", w)
c = time.time(); f.seek(0); r = wave.open(f); s = r.getnframes() / r.getframerate()
print(f"- Abrir la voz: {b-a:.1f} s\n- Crear {s:.1f} s de audio: {c-b:.1f} s\n- Memoria: {resource.getrusage(resource.RUSAGE_SELF).ru_maxrss//1024} MB")
print("- Resultado:", "bien" if c-b < s*.8 else "justo, puede haber pausas entre frases" if c-b < s*1.2 else "lento para este servidor")
P
echo "Voz instalada."
