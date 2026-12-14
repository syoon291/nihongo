// Unit tests for placement.js: question integrity, audio presence, choices,
// tier scoring, placement level selection, and report formatting.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { PLACEMENT_QUESTIONS, TIERS, buildPlacementChoices, scorePlacement, formatPlacementReport } from "../placement.js";

const { batches } = JSON.parse(readFileSync("content.json", "utf8"));
const items = batches.flatMap((b) => b.items.map((it) => ({ ...it, batch: b.id, list: b.list })));
const itemById = new Map(items.map((it) => [it.id, it]));

test("every placement question references valid content or stretch audio with kana-only ja", () => {
  assert.equal(PLACEMENT_QUESTIONS.length, 23);
  const seenQ = new Set();
  for (const q of PLACEMENT_QUESTIONS) {
    assert.ok(!seenQ.has(q.q), `duplicate question id ${q.q}`);
    seenQ.add(q.q);
    if (q.kind === "ear" || q.kind === "speak") {
      const it = itemById.get(q.itemId);
      assert.ok(it, `missing content item ${q.itemId}`);
      assert.equal(it.batch, q.batch, `${q.q} batch mismatch`);
      assert.ok(existsSync(`audio/${q.itemId}.mp3`), `missing audio/${q.itemId}.mp3`);
    } else if (q.kind === "stretch-ear") {
      assert.ok(existsSync(q.audio), `missing ${q.audio}`);
      assert.ok(!/[\u4e00-\u9fff]/.test(q.ja), `${q.q} ja must be kana only`);
      assert.equal(q.choices.length, 4);
      assert.equal(q.choices.filter((c) => c.ok).length, 1);
    } else if (q.kind === "stretch-build") {
      assert.ok(q.prompt && q.sample);
    }
  }
});

test("buildPlacementChoices returns 4 distinct choices including exactly one right answer", () => {
  for (const q of PLACEMENT_QUESTIONS.filter((x) => x.kind === "ear" || x.kind === "stretch-ear")) {
    const choices = buildPlacementChoices(q, items);
    assert.equal(choices.length, 4, q.q);
    assert.equal(choices.filter((c) => c.ok).length, 1, q.q);
    assert.equal(new Set(choices.map((c) => c.text)).size, 4, q.q);
  }
});

test("scorePlacement places learner at the first curriculum tier below 75%", () => {
  const answers = PLACEMENT_QUESTIONS.map((q) => {
    if (q.kind === "stretch-build") return { q: q.q, kind: q.kind, tier: q.tier, batch: q.batch, itemId: q.itemId, result: "answered", response: "Ashita hima?" };
    const pass = q.tier <= 2; // pass T1 and T2, miss T3+
    if (q.kind === "speak") return { q: q.q, kind: q.kind, tier: q.tier, batch: q.batch, itemId: q.itemId, result: pass ? "nailed" : "miss" };
    return { q: q.q, kind: q.kind, tier: q.tier, batch: q.batch, itemId: q.itemId, result: pass ? "right" : "skip", picked: null, usedHint: q.q === "pt-04" };
  });
  const res = scorePlacement({ answers, earComfort: "keywords", goalNote: "casual talk", day: "2026-12-15", at: 1000, id: 1000 });
  assert.equal(res.level.tier, 3);
  assert.equal(res.level.startBatch, "b10");
  assert.equal(res.scores.byTier.length, TIERS.length);
  assert.equal(res.scores.byTier[0].pct, 100);
  assert.equal(res.scores.byTier[1].pct, 100);
  assert.equal(res.scores.byTier[2].pct, 0);
  assert.equal(res.scores.ear.hintsUsed, 1);

  const report = formatPlacementReport(res);
  assert.match(report, /Tier 3 · Everyday Talk/);
  assert.match(report, /Catch key words/);
  assert.match(report, /Ashita hima\?/);
  assert.match(report, /casual talk/);
});

test("scorePlacement recognizes learners ready beyond current lessons", () => {
  const answers = PLACEMENT_QUESTIONS.map((q) => {
    if (q.kind === "stretch-build") return { q: q.q, kind: q.kind, tier: q.tier, batch: q.batch, itemId: q.itemId, result: "answered", response: "Ashita hima dattara ramen ikou" };
    if (q.kind === "speak") return { q: q.q, kind: q.kind, tier: q.tier, batch: q.batch, itemId: q.itemId, result: "nailed" };
    return { q: q.q, kind: q.kind, tier: q.tier, batch: q.batch, itemId: q.itemId, result: "right", picked: "ok", usedHint: false };
  });
  const res = scorePlacement({ answers, earComfort: "casual", day: "2026-12-15", at: 2000, id: 2000 });
  assert.equal(res.level.tier, 6);
  assert.equal(res.level.startBatch, "beyond");
  assert.equal(res.scores.overall.pct, 100);
});
