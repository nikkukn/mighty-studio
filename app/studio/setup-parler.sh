#!/bin/bash
# Installs AI4Bharat Indic Parler-TTS into studio/.venv-parler (kept apart from Kokoro and Piper) and downloads the model.
# Needs: internet, a free Hugging Face account that has accepted the model's terms, and a read token (HF_TOKEN).
set -e
cd "$(dirname "$0")/.."
PY=""
for c in python3.12 python3.11 python3.13 python3.10 python3; do if command -v "$c" >/dev/null 2>&1; then PY="$c"; break; fi; done
[ -n "$PY" ] || { echo "Error: python3 not found"; exit 1; }
echo "STEP Creating a separate Python environment ($($PY --version 2>&1))"
"$PY" -m venv studio/.venv-parler
V=studio/.venv-parler/bin
echo "STEP Installing the voice engine (torch, parler-tts). This can take 5-15 minutes"
"$V/python" -m pip install --upgrade pip wheel >/dev/null
# PyTorch 2.16 (Dec 2026) removed torch.jit.script, which Parler-TTS's audio codec uses: stay on 2.15 or older.
"$V/python" -m pip install "torch<2.16" soundfile numpy "git+https://github.com/huggingface/parler-tts.git"
# Version pins that work together (checked Dec 2026): newer sentencepiece needs protobuf 7, but Parler's audiotools needs protobuf < 5.
"$V/python" -m pip install "torch<2.16" "sentencepiece==0.2.1" "protobuf>=4.21,<5"
echo "STEP Checking the installed parts"
"$V/python" -c "import sentencepiece; from sentencepiece import sentencepiece_model_pb2 as m; m.ModelProto(); import torch; print('torch', torch.__version__, 'sentencepiece', sentencepiece.__version__)"
echo "STEP Signing in to Hugging Face"
if [ -z "$HF_TOKEN" ]; then echo "Using the Hugging Face sign-in saved earlier"; fi
if [ -n "$HF_TOKEN" ]; then "$V/python" -c "import os; from huggingface_hub import login; login(token=os.environ['HF_TOKEN'], add_to_git_credential=False)"; fi
echo "STEP Downloading the AI4Bharat model (about 3.5 GB) and testing it"
"$V/python" studio/tts_parler.py --warmup
echo "DONE"
