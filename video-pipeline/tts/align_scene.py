"""Align local narration WAVs with their authored captions using Qwen on MLX."""
import hashlib
import json
import re
import sys
from pathlib import Path

MODEL = "mlx-community/Qwen3-ForcedAligner-0.6B-4bit"


def main():
    from mlx_audio.stt.utils import load_model

    manifest, destination, cache = map(Path, sys.argv[1:])
    cache.mkdir(parents=True, exist_ok=True)
    model = None
    result = []
    for scene in json.loads(manifest.read_text()):
        audio = Path(scene["audio"])
        text = scene["text"]
        spoken = re.sub(r"\bkeyevus\b", "Keyeevus" if scene["qwen"] else "key-ee-vus", text, flags=re.I)
        digest = hashlib.sha256(audio.read_bytes() + b"\0" + (MODEL + "\0" + spoken + "\0v1").encode()).hexdigest()
        state = cache / f"{digest}.json"
        try:
            if state.is_file():
                result.append(json.loads(state.read_text()))
                continue
            if model is None:
                model = load_model(MODEL)
            aligned = model.generate(str(audio), spoken, language="English")
            positions = [i for i, word in enumerate(text.split()) if any(char.isalnum() for char in word)]
            if len(positions) != len(aligned.items):
                raise ValueError("word count differs from script")
            timings = [{"index": index, "start": word.start_time, "end": word.end_time}
                       for index, word in zip(positions, aligned.items)]
            previous = 0
            for word in timings:
                if not previous <= word["start"] <= word["end"] <= scene["duration"] + 0.1:
                    raise ValueError("timestamps exceed audio or overlap")
                previous = word["end"]
            if not timings or sum(word["end"] > word["start"] for word in timings) < 0.8 * len(timings):
                raise ValueError("too many missing word spans")
            state.write_text(json.dumps(timings))
            result.append(timings)
        except Exception as error:
            print(f'Word alignment unavailable for {scene["id"]}: {error}', file=sys.stderr)
            result.append(None)
    destination.write_text(json.dumps(result))


if __name__ == "__main__":
    main()
