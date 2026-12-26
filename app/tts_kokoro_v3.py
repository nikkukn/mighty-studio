# Kokoro TTS helper for render-v3 (tts_kokoro.py is left unchanged for render-v2).
# Loads the model at most once per call, and only when a sentence is not already cached.
# Usage: python3 tts_kokoro_v3.py job.json
#   job.json: {"voice","speed","lang","model","voices","items":[{"text","out"}]}
# For each item writes <out> (wav) and <out>.json with per-word phoneme counts and, when the
# model reports durations, per-word timings.
import json
import os
import re
import sys

import soundfile as sf
from kokoro_onnx.tokenizer import Tokenizer

job = json.load(open(sys.argv[1], encoding="utf-8"))
lang = job.get("lang", "en-us")
tok = Tokenizer()
_model = None


def model():
    global _model
    if _model is None:
        from kokoro_onnx import Kokoro
        _model = Kokoro(job["model"], job["voices"])
    return _model


def phoneme_count(word):
    p = tok.phonemize(word, lang) or ""
    return max(1, len(re.sub(r"[ˈˌ.,!?;:\s'\"-]", "", p)))


def word_timings(timings, n_words):
    # Group phoneme timings into words at spaces; only trusted when the word count matches.
    words, cur = [], []
    for t in timings:
        if t.phoneme.strip() == "":
            if cur:
                words.append((cur[0].start, cur[-1].end)); cur = []
            continue
        if re.fullmatch(r"[.,!?;:]", t.phoneme):
            continue
        cur.append(t)
    if cur:
        words.append((cur[0].start, cur[-1].end))
    return [list(w) for w in words] if len(words) == n_words else None


report = {"synthesised": 0, "cached": 0, "model_loaded": False, "timed": 0}
for it in job["items"]:
    out = it["out"]
    meta_path = out + ".json"
    if os.path.exists(out) and os.path.exists(meta_path):
        report["cached"] += 1
        continue
    words = it["text"].split()
    m = model()
    report["model_loaded"] = True
    timings = None
    if hasattr(m, "create_timed"):
        samples, sr, tim = m.create_timed(it["text"], voice=job["voice"], speed=job["speed"], lang=lang)
        if tim:
            timings = word_timings(tim, len(words))
    else:
        samples, sr = m.create(it["text"], voice=job["voice"], speed=job["speed"], lang=lang)
    if timings:
        report["timed"] += 1
    sf.write(out, samples, sr)
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump({"text": it["text"], "words": words, "phonemes": [phoneme_count(w) for w in words],
                   "timings": timings, "sampleRate": sr}, f)
    report["synthesised"] += 1
print(json.dumps(report))
