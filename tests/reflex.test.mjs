// Unit tests for Blind Ear & Konbini Reflex drills (reflex.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BAILOUT_PHRASES, REFLEX_SCENARIOS, REFLEX_SETS, buildReflexQueue, buildBlindQueue } from "../reflex.js";

const { batches } = JSON.parse(readFileSync("content.json", "utf8"));
const items = batches.flatMap((b) => b.items.map((it) => ({ ...it, batch: b.id, list: b.list })));

test("word list finds mixed fragments in any order without requiring macrons", async () => {
  const { phraseMatcher, wordSearchText } = await import("../reflex.js");
  const row = wordSearchText("Dō yatte How do you");
  assert.ok(phraseMatcher("HOW   do")(row));
  assert.ok(phraseMatcher("you   DŌ")(row));
  assert.ok(phraseMatcher("  ")(row));
  assert.ok(!phraseMatcher("how never")(row));
});

test("BAILOUT_PHRASES and REFLEX_SCENARIOS obey kana-only audio and romaji-only display rules", () => {
  const seen = new Set();
  for (const p of BAILOUT_PHRASES) {
    assert.ok(p.id && p.romaji && p.english && p.ja && p.audio, `missing field on ${p.id}`);
    assert.ok(!seen.has(p.id), `duplicate id ${p.id}`);
    seen.add(p.id);
    assert.ok(!/[\u4e00-\u9fff]/.test(p.ja), `${p.id} has kanji in ja`);
    assert.ok(!/[\u3040-\u30ff\u4e00-\u9fff]/.test(p.romaji + p.english + p.when), `${p.id} shows Japanese script`);
  }
  for (const s of REFLEX_SCENARIOS) {
    assert.ok(s.id && s.scene && s.sceneLabel && s.romaji && s.english && s.ja && s.audio && s.cue, `missing field on ${s.id}`);
    assert.ok(Array.isArray(s.replies) && s.replies.length >= 2, `${s.id} needs >=2 replies`);
    assert.ok(!seen.has(s.id), `duplicate id ${s.id}`);
    seen.add(s.id);
    assert.ok(!/[\u4e00-\u9fff]/.test(s.ja), `${s.id} has kanji in ja`);
    const visible = s.romaji + s.english + s.words + s.cue + s.replies.map((r) => r.label + r.romaji).join("");
    assert.ok(!/[\u3040-\u30ff\u4e00-\u9fff]/.test(visible), `${s.id} shows Japanese script`);
    for (const w of s.words.split(" · ")) assert.match(w, /^\S.* = \S/, s.id);
  }
});

test("buildReflexQueue filters every configured set cleanly", () => {
  for (const set of REFLEX_SETS) {
    const q = buildReflexQueue(set.id, () => 0.5);
    assert.ok(q.length > 0, `empty reflex queue for ${set.id}`);
  }
  assert.equal(buildReflexQueue("all").length, REFLEX_SCENARIOS.length);
  assert.ok(buildReflexQueue("konbini").every((s) => s.scene === "konbini"));
});

test("buildBlindQueue supports learned, real-life, batch, and all pools without catch items", () => {
  const withCatch = [...items, { id: "c-1", romaji: "test", english: "test", ja: "", batch: "catch", list: "listen" }];
  const cards = { "b1-01": { reps: 1 }, "b24-01": { reps: 1 }, "c-1": { reps: 1 } };
  const learned = buildBlindQueue(withCatch, cards, "learned");
  assert.equal(learned.length, 2);
  assert.ok(learned.includes("b1-01") && learned.includes("b24-01"));

  const realLife = buildBlindQueue(withCatch, {}, "reallife", { limit: 10 });
  assert.equal(realLife.length, 10);

  const singleBatch = buildBlindQueue(withCatch, {}, "b24", { limit: 20 });
  assert.equal(singleBatch.length, 14);
  assert.ok(singleBatch.every((id) => id.startsWith("b24-")));
});

test("restaurant exchange uses playable phrases across batches without adding cards", async () => {
  const { RESTAURANT_STEPS } = await import("../reflex.js");
  assert.deepEqual(RESTAURANT_STEPS.map(step => step.id), ["b25-03", "b29-05", "b25-09", "b29-06"]);
  for (const { id, cue } of RESTAURANT_STEPS) {
    assert.ok(cue && items.find(it => it.id === id)?.romaji);
    assert.ok(readFileSync("audio/" + id + ".mp3").length > 1000);
  }
});
