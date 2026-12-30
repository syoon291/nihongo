import {test} from "node:test";
import assert from "node:assert/strict";
import {report, validatePack, validTrial, startTrial, recordChoice, needsReview} from "../practice/trial.js";

const pack = () => ({ version: 1, voices: ["course", "trial"],
  samples: Array.from({length: 6}, (_, n) => ({
    id: String(n), text: "Ocha", gloss: "Tea",
    clips: ["AAAA".repeat(26), "BBBB".repeat(26)], seconds: 2, elapsed: .75
  })) });

test("voice order is balanced, note text and progress have bounded storage", () => {
  const value = validatePack(pack());
  const trial = startTrial(value, () => .33);
  assert.equal(trial.order.filter(Boolean).length, 3);
  assert.ok(validTrial(trial, 6));
  assert.ok(!validTrial({...trial, index: 6}, 6));
  trial.notes[1] = "a".repeat(601);
  assert.ok(!validTrial(trial, 6));
});

test("results stay blind until every pair has a choice and exclude clips", () => {
  const input = pack();
  const trial = startTrial(input);
  assert.throws(() => report(input, trial), /Listen/);
  trial.order = [0,1,1,0,1,0];
  trial.picks = [0,1,1,1,"tie","review"];
  const result = report(input, trial);
  assert.deepEqual(result.totals, [3,1]);
  assert.equal(result.ties, 1);
  assert.equal(result.flagged, 1);
  assert.equal(result.candidateAudioSeconds, 12);
  assert.equal(result.candidateInferenceSeconds, 4.5);
  assert.equal(result.generationSpeed, 2.667);
  assert.equal(result.candidateBytes, 6 * 78);
  assert.ok(!JSON.stringify(result).includes("AAAA"));
});

test("supplied recordings do not invent timing measurements", () => {
  const value = pack();
  value.samples[0].elapsed = null;
  assert.throws(() => validatePack(value), /timing/);
  for (const row of value.samples) row.elapsed = null;
  const trial = startTrial(validatePack(value));
  trial.picks.fill("tie");
  const result = report(value, trial);
  assert.equal(result.candidateInferenceSeconds, null);
  assert.equal(result.generationSpeed, null);
  assert.equal(result.modelLoadSeconds, null);
  assert.equal(result.candidateAudioSeconds, 12);
});

test("a preference and a pronunciation flag survive both entry orders and round trips", () => {
  const value = pack();
  const trial = startTrial(value, () => 0);
  trial.picks.fill("tie");
  trial.picks[0] = null;
  recordChoice(trial, "review");
  assert.equal(trial.picks[0], "review");
  recordChoice(trial, 1);
  trial.index = 1;
  recordChoice(trial, 0);
  recordChoice(trial, "review");
  const saved = JSON.parse(JSON.stringify(trial));
  const data = report(value, saved);
  assert.equal(data.flagged, 2);
  assert.equal(data.ties, 4);
  assert.equal(data.totals[0] + data.totals[1], 2);
  assert.ok(data.rows[0].review && data.rows[1].review);
  recordChoice(saved, "review");
  assert.equal(saved.picks[1], 0);
  assert.equal(report(value, saved).flagged, 1);
  assert.equal(validTrial({...trial, flags: ["true"]}, 6), false);
});

test("an old review-only round can choose a take without losing the flag", () => {
  const trial = startTrial(pack());
  delete trial.flags;
  trial.picks[0] = "review";
  assert.ok(validTrial(trial, 6));
  recordChoice(trial, 1);
  assert.ok(needsReview(trial, 0));
  trial.index = 1;
  recordChoice(trial, "review");
  recordChoice(trial, "review");
  assert.equal(trial.picks[1], null);
  assert.equal(needsReview(trial, 1), false);
});

test("repeated, broken, oversized or remote audio packs fail before replacing work", () => {
  for (const change of [{id:"1"}, {clips:["http://example.org/audio", "1"]}, {elapsed:Infinity},
      {seconds:-1}, {text:null}, {gloss:"x".repeat(501)}, {clips:["AAAA","BBB"]}]) {
    const value = pack();
    Object.assign(value.samples[0], change);
    assert.throws(() => validatePack(value), /malformed/);
  }
  assert.throws(() => validatePack({}), /two named/);
  const value = pack();
  value.voices[1] = value.voices[0];
  assert.throws(() => validatePack(value), /two named/);
});
