"""JSON-lines TTS worker for local Romanian Piper models."""
import base64
import json
from pathlib import Path
import sys
import unicodedata

import numpy as np
from piper_tts import PiperVoice, SynthesisConfig


MODELS = {
    "Romanian Liana (Neural)": "ro_RO-liana-medium.onnx",
    "Romanian Mihai (Neural)": "ro_RO-mihai-medium.onnx",
}
directory = Path(sys.argv[1])
available = {
    name: directory / filename for name, filename in MODELS.items()
    if (directory / filename).is_file() and (directory / f"{filename}.json").is_file()
}
voices = {}


def send(value):
    print(json.dumps(value, ensure_ascii=True), flush=True)


def synthesize(request):
    name = request["voice"]
    if name not in available:
        raise ValueError("Romanian voice is unavailable.")
    if name not in voices:
        dictionary = directory / "espeak-ng-data"
        if dictionary.is_dir():
            voices[name] = PiperVoice.load(available[name], espeak_data_dir=dictionary)
        else:
            voices[name] = PiperVoice.load(available[name])
    voice = voices[name]
    text = unicodedata.normalize("NFC", request["text"]).translate(str.maketrans("şţŞŢ", "șțȘȚ"))
    text = text.replace(" says ", " spune: ", 1)
    rate = min(10, max(-10, int(request.get("rate", 1))))
    volume = min(100, max(0, int(request.get("volume", 70)))) / 100
    scale = voice.config.length_scale / (1 + rate * 0.06)
    config = SynthesisConfig(length_scale=scale,
                             noise_scale=voice.config.noise_scale,
                             noise_w_scale=voice.config.noise_w_scale,
                             volume=volume)
    chunks = []
    for chunk in voice.synthesize(text, syn_config=config):
        if chunks:
            chunks.append(np.zeros(int(chunk.sample_rate * 0.12), dtype=np.float32))
        chunks.append(chunk.audio_float_array.astype(np.float32))
    if not chunks:
        raise ValueError("No speech generated.")
    mono = np.concatenate(chunks)
    # Discord expects 48 kHz, signed 16-bit, interleaved stereo PCM.
    count = round(len(mono) * 48000 / voice.config.sample_rate)
    resampled = np.interp(np.arange(count) * voice.config.sample_rate / 48000,
                          np.arange(len(mono)), mono)
    pcm = np.repeat((np.clip(resampled, -1, 1) * 32767).astype("<i2"), 2)
    return base64.b64encode(pcm.tobytes()).decode("ascii")


send({"voices": [{"name": name, "culture": "ro-RO"} for name in available]})
for line in sys.stdin:
    request = {}
    try:
        request = json.loads(line)
        send({"id": request["id"], "audio": synthesize(request)})
    except Exception as exc:
        send({"id": request.get("id"), "error": str(exc)})
