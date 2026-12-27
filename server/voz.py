# Voz de Sofía con Piper. Lee una línea JSON por frase y devuelve 4 bytes de tamaño y el WAV. Tamaño 0: falló.
import io
import json
import struct
import sys
import wave

from piper_tts import PiperVoice, SynthesisConfig

voice = PiperVoice.load(sys.argv[1])
out = sys.stdout.buffer


def send(data):
    out.write(struct.pack(">I", len(data)) + data)
    out.flush()


for line in sys.stdin:
    try:
        q = json.loads(line)
        if not q.get("t"):
            send(b"ok")
            continue
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            voice.synthesize_wav(q["t"], w, SynthesisConfig(
                length_scale=voice.config.length_scale / q["s"], sentence_silence=0.12))
        send(buf.getvalue())
    except Exception as e:  # una frase mala no debe apagar la voz
        print("voz:", repr(e), file=sys.stderr, flush=True)
        send(b"")
