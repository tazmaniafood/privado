# Voz de Sofía con Piper, en vivo: calcula la frase y entrega el audio por trozos, sin esperar al final.
# Entrada: una línea JSON por frase. Salida: 4 bytes de tamaño y audio PCM de 16 bits. Tamaño 0: terminó. FFFFFFFF: falló.
# SIGUSR1 corta la frase actual.
import json
import os
import signal
import struct
import sys

import numpy as np
import onnxruntime as ort
from piper_tts import PiperVoice
from piper_tts.config import PiperConfig

D = sys.argv[1]
# Margen a cada lado de un trozo: con él, el resultado es igual al de la frase entera y no se notan las uniones.
PAD, SIZES = 14, (28, 56, 110)
GAIN, NOISE, RHYTHM = 2.4, 0.7, 0.85

o = ort.SessionOptions()
o.intra_op_num_threads = max(1, (os.cpu_count() or 1) // 2)
o.inter_op_num_threads = 1
P = ["CPUExecutionProvider"]
enc = ort.InferenceSession(os.path.join(D, "enc.onnx"), o, providers=P)
dec = ort.InferenceSession(os.path.join(D, "dec.onnx"), o, providers=P)
with open(os.path.join(D, "voz.onnx.json"), encoding="utf-8") as f:
    voice = PiperVoice(session=enc, config=PiperConfig.from_dict(json.load(f)))
RATE = voice.config.sample_rate
out, stop = sys.stdout.buffer, False


def cut(*_):
    global stop
    stop = True


signal.signal(signal.SIGUSR1, cut)


def send(y):
    b = (np.clip(y, -1, 1) * 32767).astype("<i2").tobytes()
    out.write(struct.pack(">I", len(b)) + b)
    out.flush()


def say(text, speed):
    k = 0
    for n, ph in enumerate(voice.phonemize(text)):
        ids = voice.phonemes_to_ids(ph)
        if n:
            send(np.zeros(int(RATE * 0.14)))
        z = enc.run(None, {
            "input": np.array([ids], np.int64),
            "input_lengths": np.array([len(ids)], np.int64),
            "scales": np.array([NOISE, voice.config.length_scale / speed, RHYTHM], np.float32),
        })[0]
        i, end = 0, z.shape[2]
        while i < end:
            if stop:
                return
            j = min(end, i + SIZES[min(k, len(SIZES) - 1)])
            if end - j < 16:
                j = end
            a, b = max(0, i - PAD), min(end, j + PAD)
            y = dec.run(None, {"z": z[:, :, a:b]})[0].squeeze()
            hop = len(y) // (b - a)
            send(y[(i - a) * hop:(j - a) * hop] * GAIN)
            i, k = j, k + 1


for line in sys.stdin:
    stop = False
    end = b"\0\0\0\0"
    try:
        q = json.loads(line)
        if q.get("t"):
            say(q["t"], q["s"])
    except Exception as e:  # una frase mala no debe apagar la voz
        print("voz:", repr(e), file=sys.stderr, flush=True)
        end = b"\xff\xff\xff\xff"
    out.write(end)
    out.flush()
