#!/usr/bin/env python3
"""10-phrase Japanese TTS voice bake-off for Nihongo Ears.

Generates side-by-side MP3/WAV samples + an offline HTML listening sheet so you
can A/B test natural conversational Japanese voices on AirPods/iPhone before
regenerating the full nihongo/audio/ catalog.

Supported engines:
  - edge-nanami  (Microsoft Neural female, $0, always works)
  - edge-keita   (Microsoft Neural male, $0, always works)
  - gemini       (gemini-3.8-flash-tts via GEMINI_API_KEY, $0 free tier)
  - voicevox     (local VOICEVOX engine at http://127.0.0.1:50021, $0 offline)

Usage:
  uvx --with edge-tts python scripts/tts-bakeoff.py --out /tmp/nihongo-bakeoff
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import html
import json
import os
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

BAKEOFF_PHRASES = [
    ("b22-01", "Egui!", "Insane / wild (casual)", "えぐ！……えぐい！"),
    ("b22-02", "Sore na!", "So true / right?!", "それな！"),
    ("b22-03", "Torima", "For now / anyway", "とりま。"),
    ("b23-03", "Chotto…", "Umm / soft no", "ちょっと…"),
    ("b24-01", "Sumimasen, mō ikkai onegaishimasu", "One more time please", "すみません、もう いっかい おねがいします。"),
    ("b24-06", "Kore tte dō iu imi desu ka?", "What does this mean?", "これ って どう いう いみ ですか？"),
    ("b25-01", "Osusume wa nan desu ka?", "What do you recommend?", "おすすめ は なん ですか？"),
    ("rx-01", "Rejibukuro goriyō desu ka?", "Konbini: Need a bag?", "れじぶくろ ごりよう ですか？"),
    ("rx-02", "O-bentō atatamemasu ka?", "Konbini: Warm it up?", "おべんとう あたためますか？"),
    ("rx-15", "Mōshiwake gozaimasen, urikire desu", "Off-script: Sold out", "もうしわけ ございません、こちら うりきれ に なって おります。"),
]


async def run_edge(out_dir: Path, voice_name: str, slug: str) -> dict[str, str]:
    import edge_tts

    eng_dir = out_dir / slug
    eng_dir.mkdir(parents=True, exist_ok=True)
    files: dict[str, str] = {}
    for pid, _romaji, _en, ja in BAKEOFF_PHRASES:
        dst = eng_dir / f"{pid}.mp3"
        rate = "+4%" if pid.startswith("rx-") else "-2%"
        comm = edge_tts.Communicate(ja, voice=voice_name, rate=rate)
        await comm.save(str(dst))
        files[pid] = f"{slug}/{pid}.mp3"
    return files


def run_gemini(out_dir: Path) -> dict[str, str] | None:
    key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    if not key:
        print("skip gemini: set GEMINI_API_KEY to include gemini-3.8-flash-tts")
        return None
    eng_dir = out_dir / "gemini"
    eng_dir.mkdir(parents=True, exist_ok=True)
    files: dict[str, str] = {}
    url = "https://generativelanguage.googleapis.com/v1/interactions"
    for pid, _romaji, _en, ja in BAKEOFF_PHRASES:
        style = (
            "Brisk, polite Japanese convenience store clerk in Tokyo."
            if pid.startswith("rx-")
            else "Natural casual Tokyo Japanese speaker in their 20s talking warmly to a friend, not an announcer."
        )
        body = json.dumps({
            "model": "gemini-3.8-flash-tts",
            "input": ja,
            "response_modalities": ["audio"],
            "generation_config": {
                "speech_config": {
                    "voice_config": {"prebuilt_voice_config": {"voice_name": "Kore"}},
                },
            },
            "system_instruction": style,
            "store": False,
        }).encode("utf-8")
        req = urllib.request.Request(
            url, data=body, headers={"Content-Type": "application/json", "x-goog-api-key": key}
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            print(f"gemini failed on {pid}: {exc}")
            continue
        audio_b64 = ""
        for o in payload.get("outputs", []):
            if isinstance(o, dict) and o.get("type") == "audio" and o.get("data"):
                audio_b64 = o["data"]
                break
        if audio_b64:
            dst = eng_dir / f"{pid}.wav"
            dst.write_bytes(base64.b64decode(audio_b64))
            files[pid] = f"gemini/{pid}.wav"
    return files or None


def run_voicevox(out_dir: Path, speaker: int = 13) -> dict[str, str] | None:
    base = "http://127.0.0.1:50021"
    try:
        urllib.request.urlopen(f"{base}/version", timeout=2).read()
    except Exception:
        print("skip voicevox: local VOICEVOX engine not running on 127.0.0.1:50021")
        return None
    eng_dir = out_dir / "voicevox"
    eng_dir.mkdir(parents=True, exist_ok=True)
    files: dict[str, str] = {}
    for pid, _romaji, _en, ja in BAKEOFF_PHRASES:
        q = urllib.parse.urlencode({"text": ja, "speaker": speaker})
        req1 = urllib.request.Request(f"{base}/audio_query?{q}", method="POST")
        with urllib.request.urlopen(req1, timeout=15) as r1:
            query_bytes = r1.read()
        req2 = urllib.request.Request(
            f"{base}/synthesis?speaker={speaker}",
            data=query_bytes,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req2, timeout=30) as r2:
            dst = eng_dir / f"{pid}.wav"
            dst.write_bytes(r2.read())
            files[pid] = f"voicevox/{pid}.wav"
    return files


def write_html(out_dir: Path, results: dict[str, dict[str, str]]) -> Path:
    engines = list(results.keys())
    rows = []
    for pid, romaji, en, _ja in BAKEOFF_PHRASES:
        cells = []
        for eng in engines:
            rel = results[eng].get(pid)
            cells.append(
                f"<td><audio controls preload='none' src='{html.escape(rel)}'></audio></td>"
                if rel else "<td>—</td>"
            )
        rows.append(
            f"<tr><td><b>{html.escape(romaji)}</b><br><small>{html.escape(en)} ({pid})</small></td>"
            + "".join(cells) + "</tr>"
        )
    doc = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Nihongo Ears — TTS Voice Bake-Off</title>
<style>
body{{font:15px/1.45 -apple-system,sans-serif;max-width:960px;margin:24px auto;padding:0 16px;background:#f7f3ec;color:#1f1a14}}
table{{width:100%;border-collapse:collapse;background:#fffdf9;border-radius:14px;overflow:hidden}}
th,td{{padding:10px 12px;border-bottom:1px solid #e6ddd0;text-align:left;vertical-align:middle}}
th{{background:#efe8dc}} audio{{width:190px;max-width:100%}}
</style></head><body>
<h1>Nihongo Ears — 10-Phrase Voice Bake-Off</h1>
<p>Listen on AirPods/phone speaker and pick the smoothest, most natural voice.</p>
<table><thead><tr><th>Phrase</th>{"".join(f"<th>{html.escape(e)}</th>" for e in engines)}</tr></thead>
<tbody>{"".join(rows)}</tbody></table></body></html>"""
    index = out_dir / "index.html"
    index.write_text(doc, encoding="utf-8")
    return index


async def main_async(out_dir: Path, engines: list[str]) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    results: dict[str, dict[str, str]] = {}
    if "edge-nanami" in engines:
        results["edge-nanami"] = await run_edge(out_dir, "ja-JP-NanamiNeural", "edge-nanami")
    if "edge-keita" in engines:
        results["edge-keita"] = await run_edge(out_dir, "ja-JP-KeitaNeural", "edge-keita")
    if "gemini" in engines:
        g = run_gemini(out_dir)
        if g:
            results["gemini"] = g
    if "voicevox" in engines:
        v = run_voicevox(out_dir)
        if v:
            results["voicevox"] = v
    page = write_html(out_dir, results)
    print(f"Bake-off ready ({', '.join(results.keys())}): {page}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="/tmp/nihongo-tts-bakeoff", help="output directory for audio + HTML")
    ap.add_argument("--engines", nargs="+", default=["edge-nanami", "edge-keita", "gemini", "voicevox"])
    args = ap.parse_args()
    asyncio.run(main_async(Path(args.out).expanduser(), args.engines))


if __name__ == "__main__":
    main()
