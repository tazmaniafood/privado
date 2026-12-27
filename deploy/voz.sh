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
"$D/venv/bin/pip" install --quiet --no-cache-dir --only-binary :all: piper-tts==1.9.2 onnxruntime==1.32.0 onnx==1.24.0
if ! echo "$SHA  $D/voz.onnx" | sha256sum -c --status 2>/dev/null; then
  curl -fSL --retry 3 "$U" -o "$D/voz.tmp"
  echo "$SHA  $D/voz.tmp" | sha256sum -c --status || { rm -f "$D/voz.tmp"; echo "La voz descargada no coincide con la oficial. No la instalé."; exit 1; }
  mv "$D/voz.tmp" "$D/voz.onnx"
fi
curl -fsSL --retry 3 "$U.json" -o "$D/voz.json.tmp"
python3 -c 'import json,sys; c=json.load(open(sys.argv[1])); assert c["num_symbols"] and c["audio"]["sample_rate"]' "$D/voz.json.tmp"
mv "$D/voz.json.tmp" "$D/voz.onnx.json"
# La voz se parte en dos para poder entregar el audio en vivo.
if [ ! -s "$D/enc.onnx" ] || [ ! -s "$D/dec.onnx" ]; then
  "$D/venv/bin/python" - "$D" <<'P'
import os, sys, onnx
from piper_tts.split_voice_for_streaming import split_model
d = sys.argv[1]
for n, m in zip(("enc", "dec"), split_model(onnx.load(d + "/voz.onnx"))):
    onnx.save(m, f"{d}/{n}.tmp"); os.replace(f"{d}/{n}.tmp", f"{d}/{n}.onnx")
P
fi
chmod -R a+rX "$D"
echo "Prueba en este servidor:"
cd / && sudo -u hoytetoca "$D/venv/bin/python" -B - "$D" /opt/hoytetoca/server/voz.py <<'P'
import json, resource, struct, subprocess, sys, time
a = time.time()
k = subprocess.Popen([sys.executable, "-B", sys.argv[2], sys.argv[1]], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
def ask(t):
    k.stdin.write((json.dumps({"t": t, "s": 1}) + "\n").encode()); k.stdin.flush()
    b, first, n = time.time(), None, 0
    while True:
        z = struct.unpack(">I", k.stdout.read(4))[0]
        if z == 0xFFFFFFFF: sys.exit("La voz falló.")
        if not z: return first, n / 44100, time.time() - b
        k.stdout.read(z); n += z; first = first or time.time() - b
ask(""); print(f"- Abrir la voz: {time.time()-a:.1f} s")
ask("Hola.")
f, s, t = ask("Buenas noches. Mañana tienes gimnasio a las seis, y te quedan ocho repasos por hacer antes de dormir.")
k.stdin.close(); k.wait()
print(f"- Primer sonido: {f:.2f} s\n- {s:.1f} s de audio en {t:.1f} s\n- Memoria: {resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss//1024} MB")
print("- Resultado:", "bien" if t < s*.8 else "justo" if t < s else "lento para este servidor")
P
echo "Voz instalada."
