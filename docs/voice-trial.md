---
owns:
  - scripts/voice_trial.py
  - scripts/tts-bakeoff.py
  - tests/test_voice_trial.py
status: current
---

# Local voice comparison

Run [the exporter](../scripts/voice_trial.py) from the repository root with Python 3, Node and FFmpeg with libmp3lame. Keep inputs and packs in a private directory outside the public checkout. Use a new output filename on a local filesystem supporting hard links. The exporter refuses to replace earlier files.

For recordings you have permission to use, supply one lowercase `<id>.wav` or `<id>.mp3` per selected lesson. The script matches filenames only. Listen to confirm the words match the course prompt. Files must be at most 8 MB and contain 0.25–9.5 seconds of audible material including pauses.

For local synthesis, use an MLX Audio environment on Apple silicon with a complete cached Qwen3-TTS 0.6B CustomVoice snapshot. The built-in Ono Anna speaker reads the course kana with fixed per-phrase seeds. Model and runtime versions can affect reproducibility.

Choose exactly one input and supply an output path. Use `--help` for the full invocation.

| Option | Example value | Purpose |
| --- | --- | --- |
| `--recordings` | `"$HOME/voice-input"` | Read permitted clips from a folder. |
| `--model` | `"$SNAPSHOT"` | Use a local model directory instead of supplied recordings. |
| `--ids` | `b22-02 rx-01` | Compare these two prompts in order. |
| `--out` | `"$HOME/trial-supplied.json"` | Create a new listening pack. |

Both modes default to 12 prompts. Choose 1–60 unique IDs from the lesson batches, reflex scenarios or bailout phrases. Both clips use the same loudness filter and mono MP3 settings. The v1 JSON stores the course clip first. The listening client handles blind presentation.

- `seconds` measures candidate audio before MP3 encoding, after trimming generated tails or decoding supplied material.
- `loadSeconds` measures model loading. Each `elapsed` measures generation through conversion to arrays, excluding trimming and encoding. Both timing fields are null for supplied recordings.
- The [offline tests](../tests/test_voice_trial.py) use Python’s standard unittest runner. FFmpeg tests skip when the executable is unavailable.

Open **Practice → Listening room** and select the exported JSON to [compare takes](frontend.md#conversation-and-listening) on the device. Keep downloaded reports with the private inputs.

The separate `scripts/tts-bakeoff.py` writes a labelled HTML sheet and audio into its output directory. Use a fresh private directory. Only this script accepts `--engines`. Omitting it selects all four engines (`edge-nanami`, `edge-keita`, `gemini`, `voicevox`). Edge and Gemini send text to external services and may incur charges. For local comparison alone, use `--engines voicevox` with VOICEVOX running on loopback port 50021. The offline exporter never invokes these services.
