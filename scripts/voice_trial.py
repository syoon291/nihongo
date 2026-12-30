"""Export a blind Japanese listening pack. Never modifies the shipping voices.

Use a cached Qwen3-TTS CustomVoice snapshot with its built-in Japanese speaker
or a directory of permitted MP3/WAV recordings named by lesson ID. No network.
"""
from __future__ import annotations

import argparse
from array import array
import base64
import io
import json
import os
from pathlib import Path
import re
import statistics
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_IDS = ("b22-02", "b23-03", "b1-04", "b24-01", "b24-06", "b25-01",
               "b26-02", "b27-03", "b30-02", "rx-01", "rx-02", "rx-15")


# Fixed pilot seeds keep a phrase identical when the list is reordered.
PILOT_SEEDS = dict(zip(DEFAULT_IDS, (61, 62, 63, 64, 64, 66, 61, 62, 69, 63, 71, 72)))


def phrases(keys=DEFAULT_IDS):
    # Read the live course instead of keeping duplicate translations in a script.
    batches = json.loads((ROOT / "content.json").read_text())["batches"]
    rows = [item for batch in batches for item in batch["items"]]
    reflex = subprocess.check_output([
        "node", "--input-type=module", "-e",
        'import {REFLEX_SCENARIOS, BAILOUT_PHRASES} from "./reflex.js"; console.log(JSON.stringify([...REFLEX_SCENARIOS, ...BAILOUT_PHRASES]))'
    ], cwd=ROOT)
    rows += json.loads(reflex)
    index = {row["id"]: row for row in rows}
    if not 1 <= len(keys) <= 60:
        raise ValueError("Select 1 to 60 samples.")
    if len(index) != len(rows) or len(set(keys)) != len(keys):
        raise ValueError("Expected unique lesson and sample IDs.")
    for key in keys:
        if not re.fullmatch(r"[a-z0-9-]+", key) or key not in index:
            raise ValueError(f"Unknown lesson ID: {key}")
        path = ROOT / "audio" / f"{key}.mp3"
        if path.is_symlink() or not path.is_file():
            raise ValueError(f"Missing lesson or recording for {key}")
    return [index[key] for key in keys]


def recording(path: Path):
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 8_000_000:
        raise ValueError(f"Expected a short local file: {path.name}")
    # Force an audio demuxer, limit decoding and forbid external references.
    pcm = subprocess.run([
        "ffmpeg", "-v", "error", "-nostdin", "-xerror", "-protocol_whitelist", "pipe",
        "-f", path.suffix[1:], "-i", "pipe:0", "-t", "10", "-vn",
        "-ar", "24000", "-ac", "1", "-f", "s16le", "pipe:1",
    ], input=path.read_bytes(), stdout=subprocess.PIPE, check=True, timeout=15).stdout
    seconds = len(pcm) / 48000
    if not 0.25 <= seconds <= 9.5 or max(map(abs, array("h", pcm))) < 164:
        raise ValueError(f"Check duration or levels for {path.name} ({seconds:.2f}s)")
    return encode(pcm, raw=True), round(seconds, 3)


def encode(source: bytes, raw=False) -> str:
    # Apply identical settings to both choices so levels and codecs give fewer cues.
    fmt = ["-f", "s16le", "-ac", "1", "-ar", "24000"] if raw else ["-f", "wav"]
    out = subprocess.run([
        "ffmpeg", "-v", "error", "-nostdin", *fmt, "-i", "pipe:0", "-vn",
        "-af", "loudnorm=I=-19:TP=-2:LRA=7", "-ac", "1", "-ar", "24000",
        "-c:a", "libmp3lame", "-b:a", "80k", "-map_metadata", "-1", "-f", "mp3", "pipe:1",
    ], input=source, stdout=subprocess.PIPE, check=True, timeout=15).stdout
    if len(out) < 1000:
        raise ValueError("No usable speech encoded")
    return base64.b64encode(out).decode("ascii")


def sample(row, candidate, seconds, elapsed):
    original, _ = recording(ROOT / "audio" / (row["id"] + ".mp3"))
    return dict(id=row["id"], text=row["romaji"], gloss=row["english"],
                clips=[original, candidate], seconds=seconds, elapsed=elapsed)


def supplied(directory: Path, rows):
    samples = []
    for row in rows:
        paths = [directory / (row["id"] + ext) for ext in (".mp3", ".wav")]
        matches = [path for path in paths if path.exists()]
        if len(matches) != 1:
            raise ValueError(f"Expected exactly one .mp3 or .wav for {row['id']}")
        candidate, seconds = recording(matches[0])
        samples.append(sample(row, candidate, seconds, None))
    return dict(version=1, voices=["Course recording", "Supplied recording"],
                loadSeconds=None, samples=samples)


def generate(model_dir: Path, rows):
    os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")
    if not (model_dir / "model.safetensors").is_file():
        raise ValueError("Pass a local Japanese-capable Qwen3 CustomVoice snapshot directory")
    config = json.loads((model_dir / "config.json").read_text())
    if config.get("tts_model_type") != "custom_voice" or config.get("tts_model_size") != "0b6":
        raise ValueError("Expected a Qwen3-TTS 0.6B CustomVoice snapshot")
    import mlx.core as mx
    import numpy as np
    import soundfile as sf
    from mlx_audio.tts.utils import load_model

    start = time.monotonic()
    model = load_model(str(model_dir.resolve()))
    load_seconds = time.monotonic() - start
    samples = []
    for row in rows:
        mx.random.seed(PILOT_SEEDS.get(row["id"], 61))
        spoken = row["ja"].replace(" ", "").replace("…", "。")
        if spoken[-1] not in "。？！!?":
            spoken += "。"
        start = time.monotonic()
        pieces = [np.asarray(r.audio, dtype=np.float32).reshape(-1) for r in model.generate(
            text=spoken, voice="ono_anna", lang_code="japanese", max_tokens=116,
            temperature=0.65, verbose=False)]
        elapsed = time.monotonic() - start
        if not pieces or not any(piece.size for piece in pieces):
            raise ValueError(f"No generated audio for {row['id']}")
        audio = np.concatenate(pieces)
        if not np.isfinite(audio).all():
            raise ValueError(f"Invalid audio for {row['id']}")
        # Very short prompts can lead to a long, silent tail. Preserve both
        # onsets and all internal pauses, including paired expressions.
        active = np.flatnonzero(np.abs(audio) > 0.008)
        if len(active):
            pad = int(0.1 * model.sample_rate)
            audio = audio[max(0, active[0] - pad):active[-1] + pad + 1]
        seconds = len(audio) / model.sample_rate
        if np.abs(audio).max() < 0.005 or not 0.25 <= seconds <= 9.5:
            raise ValueError(f"Review candidate duration or levels for {row['id']} ({seconds:.2f}s)")
        f = io.BytesIO()
        sf.write(f, audio, model.sample_rate, format="WAV", subtype="PCM_16")
        samples.append(sample(row, encode(f.getvalue()), round(seconds, 3), round(elapsed, 6)))
        print(f"{row['id']}  {seconds:.2f}s speech in {elapsed:.2f}s", flush=True)

    return dict(version=1, voices=["Course recording", "Qwen3 0.6B · Ono Anna"],
                loadSeconds=round(load_seconds, 3), samples=samples)


def write_pack(out, pack):
    # Publish only a complete file, without replacing a concurrent export.
    with tempfile.NamedTemporaryFile(dir=out.parent, mode="w", encoding="utf-8") as tmp:
        json.dump(pack, tmp, ensure_ascii=False, allow_nan=False)
        tmp.flush()
        os.link(tmp.name, out)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--model", type=Path)
    source.add_argument("--recordings", type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--ids", nargs="+", default=DEFAULT_IDS)
    args = parser.parse_args()
    if args.out.exists() or args.out.is_symlink():
        parser.error("Use a new file so an earlier listening trial stays intact")
    try:
        rows = phrases(args.ids)
        pack = supplied(args.recordings, rows) if args.recordings else generate(args.model, rows)
        write_pack(args.out, pack)
    except (ValueError, OSError, subprocess.SubprocessError) as exc:
        parser.error(str(exc))
    if args.recordings:
        print(f"Matched by filename ({len(rows)} samples). Verify spoken content by ear. No inference measured.")
        return
    elapsed = [s["elapsed"] for s in pack["samples"]]
    if not sum(elapsed):
        print("Inference below timer resolution.")
        return
    duration = sum(s["seconds"] for s in pack["samples"])
    print(f"Loaded in {pack['loadSeconds']} s. Median inference {statistics.median(elapsed):.2f} s. "
          f"{duration:.2f} s total audio / {sum(elapsed):.2f} s inference = {duration/sum(elapsed):.2f}× realtime.")


if __name__ == "__main__":
    main()
