import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { validatePack } from "../practice/trial.js";
import { makePractice } from "../practice/conversations.js";
import { REFLEX_SCENARIOS, BAILOUT_PHRASES } from "../reflex.js";
import { createWall } from "../wall.js";

const { batches } = JSON.parse(readFileSync("content.json"));
const library = new Map([...batches.flatMap(b => b.items), ...REFLEX_SCENARIOS,
  ...BAILOUT_PHRASES].map(item => [item.id, item]));
const pack = JSON.parse(readFileSync("practice/recordings.json"));

test("the public listening pack contains course recordings without listener data", () => {
  validatePack(pack);
  assert.deepEqual(Object.keys(pack).sort(), ["samples", "version", "voices"]);
  assert.equal(pack.samples.length, 12);
  for (const row of pack.samples) {
    assert.deepEqual(Object.keys(row).sort(), ["clips", "elapsed", "gloss", "id", "seconds", "text"]);
    assert.equal(row.elapsed, null);
    assert.equal(row.text, library.get(row.id).romaji);
    assert.notEqual(row.clips[0], row.clips[1]);
    for (const clip of row.clips) {
      assert.equal(Buffer.from(clip, "base64").subarray(0, 3).toString(), "ID3");
    }
  }
});

test("offline practice covers every conversation, exchange, comparison and sheet", () => {
  const sw = readFileSync("sw.js", "utf8");
  const shell = JSON.parse(sw.match(/const SHELL = (\[[^\]]*\])/)[1]);
  const media = JSON.parse(sw.match(/const MEDIA = (\[[^\]]*\])/)[1]);
  const lines = [...pack.samples];
  for (const scene of makePractice()) {
    lines.push(scene.extra);
    for (const turn of scene.turns) lines.push(turn.prompt, ...turn.replies);
  }
  for (const scene of createWall(library).scenes) {
    for (const pair of scene.pairs) lines.push(pair.cue, pair.reply);
  }
  for (const line of lines) assert.ok(media.includes(`audio/${line.id}.mp3`), line.id);
  for (const file of readdirSync("print").filter(name => name.endsWith(".pdf"))) {
    assert.ok(media.includes(`print/${file}`), file);
  }
  for (const file of ["listen.html", "speak.html", "recordings.json", "common.css", "speak.css", "voice.css"]) {
    assert.ok(shell.includes(`practice/${file}`), file);
  }
});
