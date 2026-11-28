#!/usr/bin/env python3
"""Generate one narration WAV through the local MLX Audio CLI, with a content cache."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path


QWEN_MODEL = "mlx-community/Qwen3-TTS-12Hz-1.7B-Base-4bit"
QWEN_REFERENCE = Path(__file__).resolve().parents[1] / ".local" / "qwen-keyevus.wav"
QWEN_TRANSCRIPT = (
    "Spain votes Sunday, and the far right could enter government. Prime Minister Pedro Sánchez "
    "called an early election after his housing package was blocked. Watch whether the conservative "
    "People’s Party needs Vox to form a government. In Australia, Victoria has voted out Labor after "
    "twelve years in power. Liberal leader Jess Wilson is set to become premier. The immediate question "
    "in Spain is which parties can command a majority. This is key-ee-vus."
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--text", required=True)
    parser.add_argument("--voice", default="bf_emma", choices=("bm_george", "bm_daniel", "bf_alice", "bf_emma", "qwen_keyevus"))
    parser.add_argument("--language", default="b", choices=("b",))
    parser.add_argument("--speed", type=float, default=1.05)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--cache", required=True, type=Path)
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    if not 0.75 <= args.speed <= 1.25:
        raise SystemExit("speed must be between 0.75 and 1.25")
    use_qwen = args.voice == "qwen_keyevus"
    reference_key = None
    if use_qwen:
        if args.speed != 1:
            raise SystemExit("qwen_keyevus requires speed 1.0")
        if not QWEN_REFERENCE.is_file():
            raise SystemExit(f"Missing approved Qwen reference WAV: {QWEN_REFERENCE}")
        model = QWEN_MODEL
        voice_args = ["--lang_code", "English", "--ref_audio", str(QWEN_REFERENCE),
                      "--ref_text", QWEN_TRANSCRIPT]
        reference_key = hashlib.sha256(QWEN_REFERENCE.read_bytes()).hexdigest()
    else:
        model = os.environ.get("VIDEO_TTS_MODEL", "mlx-community/Kokoro-82M-bf16")
        voice_args = ["--voice", args.voice, "--lang_code", args.language, "--speed", str(args.speed)]
    spoken_name = "Keyeevus" if use_qwen else "key-ee-vus"
    spoken_text = re.sub(r"\bkeyevus\b", spoken_name, args.text, flags=re.IGNORECASE)
    key = hashlib.sha256(json.dumps({
        "text": spoken_text,
        "voice": args.voice,
        "language": args.language,
        "speed": args.speed,
        "model": model,
        **({"reference": reference_key, "transcript": QWEN_TRANSCRIPT} if use_qwen else {}),
    }, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()
    cached = args.cache / f"{key}.wav"
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.cache.mkdir(parents=True, exist_ok=True)
    if cached.is_file() and cached.stat().st_size > 44:
        shutil.copy2(cached, args.output)
        print(json.dumps({"cached": True, "wav": str(args.output)}))
        return 0

    with tempfile.TemporaryDirectory(prefix="sitrep-tts-") as temp_dir:
        generated_dir = Path(temp_dir) / "audio"
        generated_dir.mkdir()
        command = [
            sys.executable, "-m", "mlx_audio.tts.generate",
            "--model", model,
            "--text", spoken_text,
            *voice_args,
            "--output_path", str(generated_dir),
        ]
        completed = subprocess.run(command, check=False, text=True, capture_output=True)
        if completed.returncode != 0:
            sys.stderr.write(completed.stdout)
            sys.stderr.write(completed.stderr)
            return completed.returncode
        generated = sorted(generated_dir.glob("*.wav"), key=lambda path: path.stat().st_mtime, reverse=True)
        if len(generated) != 1 or generated[0].stat().st_size <= 44:
            raise SystemExit(f"Expected exactly one non-empty WAV in {generated_dir}; found {len(generated)}")
        shutil.copy2(generated[0], args.output)
        shutil.copy2(generated[0], cached)
        print(json.dumps({"cached": False, "wav": str(args.output), "model": model}))
        print(completed.stdout, end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
