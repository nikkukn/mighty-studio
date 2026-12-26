# AI4Bharat Indic Parler-TTS helper for Mighty Studio (offline after setup, Apache-2.0 model).
#   python tts_parler.py job.json        job: {"speaker": "Divya", "speed": 1.0, "items": [{"text", "out"}]}
#   python tts_parler.py --warmup        downloads the model (first time) and writes a short test file
# Writes <out> (wav) and <out>.json (same metadata format as tts_kokoro_v3.py). Speed is applied exactly with
# ffmpeg's atempo (pitch kept), so every voice speeds up or slows down the same way.
import json, os, subprocess, sys, tempfile, warnings
warnings.filterwarnings("ignore")
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
REPO = os.environ.get("MM_PARLER_REPO", "ai4bharat/indic-parler-tts")
HERE = os.path.dirname(os.path.abspath(__file__))
FAKE = os.environ.get("MM_PARLER_FAKE") == "1"  # test mode: a tone instead of speech (no model)

def describe(speaker):
    return (f"{speaker}'s voice is clear, warm and expressive, speaking naturally at a moderate pace, "
            f"in a very close recording with almost no background noise.")

class Engine:
    def __init__(self):
        if FAKE:
            self.sr = 44100; return
        import torch
        # PyTorch 2.16 removed torch.jit.script; the DAC audio codec inside Parler-TTS still decorates a function with it.
        # Running that function normally (without TorchScript) gives the same audio.
        if not hasattr(torch.jit, "script"):
            torch.jit.script = lambda fn=None, *a, **k: fn if fn is not None else (lambda f: f)
        from parler_tts import ParlerTTSForConditionalGeneration
        from transformers import AutoTokenizer
        self.torch = torch
        tries = []
        if torch.backends.mps.is_available():
            tries += [("mps", torch.bfloat16), ("mps", torch.float32)]
        tries += [("cpu", torch.float32)]
        last = None
        for dev, dt in tries:
            try:
                m = ParlerTTSForConditionalGeneration.from_pretrained(REPO, torch_dtype=dt, attn_implementation="eager").to(dev)
                self.model, self.dev, self.dtype = m, dev, dt
                break
            except Exception as e:  # unsupported dtype/device: try the next one
                last = e
        else:
            raise last
        self.tok = AutoTokenizer.from_pretrained(REPO)
        self.dtok = AutoTokenizer.from_pretrained(self.model.config.text_encoder._name_or_path)
        self.sr = self.model.config.sampling_rate
        sys.stderr.write(f"parler: {self.dev} {self.dtype}\n")

    def say(self, text, speaker):
        import numpy as np
        if FAKE:
            n = int(self.sr * max(0.6, 0.07 * len(text)))
            return (0.2 * np.sin(2 * np.pi * 220 * np.arange(n) / self.sr)).astype("float32")
        t = self.torch
        d = self.dtok(describe(speaker), return_tensors="pt").to(self.dev)
        # The model sometimes stops at once and returns (almost) no audio for a sentence. Try again with
        # another seed, then with the sentence closed by a full stop, before giving up with a clear message.
        tries = [(1234, text), (7, text), (42, text.rstrip(" ,;:-—") + "।"), (99, "। " + text.rstrip(" ,;:-—") + "।")]
        for seed, txt in tries:
            t.manual_seed(seed)  # the same first seed every sentence keeps the voice steady
            p = self.tok(txt, return_tensors="pt").to(self.dev)
            with t.inference_mode():
                g = self.model.generate(input_ids=d.input_ids, attention_mask=d.attention_mask,
                                        prompt_input_ids=p.input_ids, prompt_attention_mask=p.attention_mask)
            a = np.atleast_1d(g.to(t.float32).cpu().numpy().squeeze()).astype("float32")
            if a.ndim > 1: a = a.reshape(-1)
            if not np.isfinite(a).all():
                raise RuntimeError("the voice model produced invalid audio on this device")
            if a.size >= int(self.sr * 0.25):
                return a
            sys.stderr.write(f"parler: empty audio for one sentence, trying again ({seed})\n")
        raise RuntimeError(f"AI4Bharat made no audio for this sentence even after 4 tries: \"{text[:80]}\". Rewrite or split that sentence, or pick another voice for this speaker.")

def write(path, audio, sr, speed):
    # The speed change is done afterwards by Studio (speech.mjs), not here: starting ffmpeg from this process
    # while the AI model is loaded crashes on macOS ("Python quit unexpectedly").
    import soundfile as sf
    if abs(speed - 1.0) < 0.01:
        sf.write(path, audio, sr)
    else:
        sf.write(path + ".raw.wav", audio, sr)

def main():
    if len(sys.argv) > 1 and sys.argv[1] == "--warmup":
        e = Engine()
        out = os.path.join(tempfile.gettempdir(), "mm-parler-warmup.wav")
        write(out, e.say("नमस्ते! यह आवाज़ का एक छोटा सा परीक्षण है।", "Divya"), e.sr, 1.0)
        open(os.path.join(HERE, ".venv-parler", "READY"), "w").write("ok\n") if os.path.isdir(os.path.join(HERE, ".venv-parler")) else None
        print(json.dumps({"ok": True, "device": getattr(e, "dev", "fake"), "sample": out})); return
    job = json.load(open(sys.argv[1], encoding="utf-8"))
    eng = None; report = {"synthesised": 0, "cached": 0, "model_loaded": False, "engine": "parler"}
    for it in job["items"]:
        out = it["out"]
        if os.path.exists(out) and os.path.exists(out + ".json"):
            report["cached"] += 1; continue
        if eng is None:
            eng = Engine(); report["model_loaded"] = True; report["device"] = getattr(eng, "dev", "fake")
        write(out, eng.say(it["text"], job.get("speaker", "Divya")), eng.sr, float(job.get("speed", 1.0)))
        words = it["text"].split()
        with open(out + ".json", "w", encoding="utf-8") as f:
            json.dump({"text": it["text"], "words": words, "phonemes": [max(1, len(w)) for w in words], "timings": None, "sampleRate": eng.sr}, f, ensure_ascii=False)
        report["synthesised"] += 1
        sys.stderr.write(f"parler: {report['synthesised']}/{len(job['items'])}\n"); sys.stderr.flush()
    print(json.dumps(report))

if __name__ == "__main__":
    main()
