import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makePractice } from "../practice/conversations.js";
import { goalsFor, results, restore, startScene } from "../practice/rehearsal.js";

import { REFLEX_SCENARIOS, BAILOUT_PHRASES } from "../reflex.js";

const scenes = makePractice();
const goals = goalsFor(scenes);
const lines = scenes => scenes.flatMap(scene => [scene.extra,
  ...scene.turns.flatMap(turn => [turn.prompt, ...turn.replies])]);

test("each scene has two distinct, reversible paths and a follow-up", () => {
  assert.equal(scenes.length, 6);
  assert.equal(goals.length, 36);
  assert.equal(new Set(goals.map(goal => goal.key)).size, goals.length);
  for (const scene of scenes) {
    const first = startScene(goals, scene);
    const second = startScene(goals, scene, 0);
    assert.equal(first.length, 3);
    assert.ok(scene.extra.goal);
    for (const [i, goal] of first.entries()) {
      assert.ok(goal.turn.actor && goal.turn.cue && goal.turn.tip && goal.turn.prompt.english);
      assert.notEqual(goal.model.goal, goal.answer.goal);
      assert.notEqual(goal.model.id, goal.answer.id);
      assert.equal(goal.answer, second[i].model);
      assert.equal(goal.model, second[i].answer);
      assert.equal(goal.turn, second[i].turn);
    }
  }
});

test("every scene matches a course or counter transcript and its local MP3", () => {
  const { batches } = JSON.parse(readFileSync(new URL("../content.json", import.meta.url)));
  const course = new Map([...batches.flatMap(b => b.items), ...REFLEX_SCENARIOS, ...BAILOUT_PHRASES].map(it => [it.id, it]));
  const all = lines(scenes);
  assert.equal(new Set(all.map(item => item.id)).size, 53);
  for (const item of all) {
    assert.equal(item.romaji, course.get(item.id).romaji);
    assert.equal(item.src, "../audio/" + item.id + ".mp3");
    assert.ok(readFileSync(new URL(item.src, import.meta.url)).length > 1000);
  }
});

test("review uses the exact missed goal, including its direction, and does not inflate progress", () => {
  const marks = {};
  const first = startScene(goals, scenes[0]);
  const reverse = startScene(goals, scenes[0], 0);
  const other = startScene(goals, scenes[3]);
  marks[first[0].key] = true;
  marks[reverse[0].key] = false;
  marks[other[2].key] = false;
  const snapshot = results(goals, marks);
  assert.equal(snapshot.checked, 3);
  assert.deepEqual(snapshot.review, [reverse[0], other[2]]);
  marks[reverse[0].key] = true;
  const now = results(goals, marks);
  assert.equal(now.checked, 3);
  assert.equal(now.ready.length, 2);
  assert.deepEqual(now.review, [other[2]]);
  assert.equal(snapshot.review.length, 2);
});

test("restore keeps only bounded preferences, progress and marks, without skipping a missing answer", () => {
  const scene = scenes.at(-1);
  const queue = startScene(goals, scene, 0);
  const marks = Object.fromEntries(queue.map((g, index) => [g.key, index === 1]));
  const state = {scene: scene.id, side: 0, step: 3, marks, speed: .75, direct: true};
  assert.deepEqual(restore(goals, JSON.parse(JSON.stringify(state))), state);
  const malformed = {...state, raw: "extra", marks: {...marks, [queue[1].key]: "yes", invalid: true}};
  const restored = restore(goals, malformed);
  assert.deepEqual(restored.marks, {[queue[0].key]: false, [queue[2].key]: false});
  assert.equal(restored.step, 0);
  assert.ok(!Object.hasOwn(restored, "raw"));
  for (const step of [-1, 4, 1.25, "2"]) assert.equal(restore(goals, {...state, step}).step, 0);
  assert.deepEqual(restore(goals, {scene: "missing", side: 2, speed: 100, direct: "yes"}), restore(goals));
});

test("practice entry works under local-only CSP and its controls match the module", () => {
  const read = file => readFileSync(new URL("../practice/" + file, import.meta.url), "utf8");
  const page = read("speak.html");
  assert.match(read("listen.html"), /href="speak.html"/);
  assert.match(page, /href="listen.html"/);
  assert.match(page, /href="\.\.\/#practice"/);
  assert.match(page, /default-src 'none'; script-src 'self'; style-src 'self'; media-src 'self'/);
  assert.doesNotMatch(page, /https?:|unsafe-|\son[a-z]+=|<style\b/i);
  assert.doesNotMatch(read("speak.js"), /innerHTML|fetch\(|getUserMedia|speechSynthesis/);
  const ids = [...page.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const [, id] of read("speak.js").matchAll(/\bel\("([^"]+)"\)/g)) assert.ok(ids.includes(id), id);
  assert.match(read("speak.css"), /@media print/);
});
