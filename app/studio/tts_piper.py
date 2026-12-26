# Piper voice helper for Mighty Studio (offline). Usage: python3 studio/tts_piper.py job.json
#   job.json: {"model": ".../hi_IN-rohan-medium.onnx", "length_scale": 1.0, "items": [{"text", "out"}]}
# Writes <out> (wav) and <out>.json (same metadata format as tts_kokoro_v3.py).
import json, os, sys, wave, warnings
warnings.filterwarnings("ignore")
try:
    from piper_tts import PiperVoice, SynthesisConfig
except ImportError:
    from piper import PiperVoice, SynthesisConfig

job = json.load(open(sys.argv[1], encoding="utf-8"))
voice = None
report = {"synthesised": 0, "cached": 0, "model_loaded": False, "engine": "piper"}
for it in job["items"]:
    out = it["out"]
    if os.path.exists(out) and os.path.exists(out + ".json"):
        report["cached"] += 1
        continue
    if voice is None:
        voice = PiperVoice.load(job["model"])
        report["model_loaded"] = True
    cfg = SynthesisConfig(length_scale=float(job.get("length_scale", 1.0)), noise_scale=0.667, noise_w_scale=0.8)
    with wave.open(out, "wb") as w:
        voice.synthesize_wav(it["text"], w, syn_config=cfg)
    words = it["text"].split()
    phon = []
    for wd in words:
        try:
            p = voice.phonemize(wd)
            phon.append(max(1, sum(len([c for c in s if c.strip() and c not in "ˈˌ.,!?;:"]) for s in p)))
        except Exception:
            phon.append(max(1, len(wd)))
    with open(out + ".json", "w", encoding="utf-8") as f:
        json.dump({"text": it["text"], "words": words, "phonemes": phon, "timings": None, "sampleRate": voice.config.sample_rate}, f, ensure_ascii=False)
    report["synthesised"] += 1
print(json.dumps(report))
