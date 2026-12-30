#!/usr/bin/env python3
"""Generate natural conversational Japanese MP3s for every phrase in content.json
using Microsoft's free Neural Japanese voice (ja-JP-NanamiNeural via edge-tts),
with expressive rate/pitch tuning on slang & mannerisms to match natural everyday speech.

Usage:
  uvx --with edge-tts python scripts/generate-audio.py
  uvx --with edge-tts python scripts/generate-audio.py --only b22 b23
"""

from __future__ import annotations

import argparse
import asyncio
import json
import subprocess
import time
from pathlib import Path
import edge_tts

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content.json"
AUDIO_DIR = ROOT / "audio"

DEFAULT_VOICE = "ja-JP-NanamiNeural"
MALE_VOICE = "ja-JP-KeitaNeural"

EXPRESSIVE = {
    "b2-01": ("うん。ええ。", "+0%", "+0Hz"),
    "b2-02": ("ううん。", "-5%", "-2Hz"),
    "b2-06": ("やばい！", "+4%", "+3Hz"),
    "b6-01": ("わ。", "-5%", "+0Hz"),
    "b6-03": ("を。", "-5%", "+0Hz"),
    "b6-09": ("え。", "-5%", "+0Hz"),
    "b6-13": ("ね？", "-5%", "+3Hz"),
    "b8-01": ("えっ？！", "+5%", "+5Hz"),
    "b8-03": ("あのう…", "-10%", "-1Hz"),
    "b8-04": ("ええと…", "-10%", "-2Hz"),
    "b8-08": ("まじで？", "+4%", "+4Hz"),
    # Batch 22: Casual slang & reactions (modeled on the two Reels)
    "b22-01": ("えぐ！……えぐい！", "+6%", "+4Hz"),
    "b22-02": ("それな！", "+5%", "+4Hz"),
    "b22-03": ("とりま。", "+4%", "+2Hz"),
    "b22-04": ("がち？……がちで。", "+4%", "+3Hz"),
    "b22-05": ("しんど…しんどい…", "-8%", "-4Hz"),
    "b22-06": ("おつ〜。おつかれ！", "+2%", "+2Hz"),
    "b22-07": ("あざす。あざっす！", "+8%", "+1Hz"),
    # Batch 23: Everyday Japanese manners
    "b23-01": ("おつかれさまです。", "-2%", "+0Hz"),
    "b23-02": ("とりあえず。", "+0%", "+0Hz"),
    "b23-03": ("ちょっと…", "-12%", "-3Hz"),
    "b23-04": ("ごちそうさまでした。", "-2%", "+1Hz"),
    "b23-05": ("しつれいします。", "-2%", "+0Hz"),
    "b23-06": ("よかったー！", "+0%", "+4Hz"),
}


async def gen_one(sem: asyncio.Semaphore, item: dict, overwrite: bool) -> tuple[str, int]:
    iid = item["id"]
    out_mp3 = AUDIO_DIR / f"{iid}.mp3"
    # These lesson masters use a different voice. Never replace them with the batch synthesizer.
    if out_mp3.exists() and (not overwrite or item["id"] in {"b1-04", "b30-02", "rx-01", "rx-02"}):
        return iid, out_mp3.stat().st_size

    voice = MALE_VOICE if item.get("voice") == "keita" else DEFAULT_VOICE
    default_rate = "+4%" if iid.startswith("rx-0") or iid.startswith("rx-1") else "-2%"
    text, rate, pitch = EXPRESSIVE.get(iid, (item["ja"], default_rate, "+0Hz"))
    async with sem:
        for attempt in range(4):
            try:
                comm = edge_tts.Communicate(text, voice=voice, rate=rate, pitch=pitch)
                await comm.save(str(out_mp3))
                return iid, out_mp3.stat().st_size
            except Exception:
                if attempt == 3:
                    raise
                await asyncio.sleep(0.8 * (attempt + 1))
    return iid, 0


def load_reflex_items() -> list[dict]:
    code = (
        "import { BAILOUT_PHRASES, REFLEX_SCENARIOS } from './reflex.js';"
        "console.log(JSON.stringify([...BAILOUT_PHRASES, ...REFLEX_SCENARIOS]));"
    )
    out = subprocess.check_output(["node", "--input-type=module", "-e", code], cwd=ROOT, text=True)
    return json.loads(out)


async def run(only_batches: set[str] | None, overwrite: bool, include_reflex: bool) -> None:
    t0 = time.time()
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    data = json.loads(CONTENT.read_text(encoding="utf-8"))
    todo = []
    for b in data["batches"]:
        if only_batches and b["id"] not in only_batches:
            continue
        todo.extend(b["items"])
    if include_reflex or (only_batches and "reflex" in only_batches):
        todo.extend(load_reflex_items())

    sem = asyncio.Semaphore(8)
    results = await asyncio.gather(*(gen_one(sem, it, overwrite) for it in todo))
    total_kb = sum(sz for _, sz in results) / 1024.0
    print(f"Generated {len(results)} MP3 files in {AUDIO_DIR} ({total_kb:.1f} KB total) in {time.time()-t0:.1f}s!", flush=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="*", help="Only generate specific batch ids (e.g. b24 b25 reflex)")
    ap.add_argument("--overwrite", action="store_true", help="Regenerate existing MP3 files")
    ap.add_argument("--reflex", action="store_true", help="Also generate reflex/bailout MP3s")
    args = ap.parse_args()
    asyncio.run(run(set(args.only) if args.only else None, args.overwrite, args.reflex or not args.only))


if __name__ == "__main__":
    main()
