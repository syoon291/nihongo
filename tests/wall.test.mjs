import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWall, selectedPairs, wallHTML, wallPaper, wallStep, isWallLink, wallLink } from "../wall.js";

const { batches } = JSON.parse(readFileSync("content.json", "utf8"));
const library = new Map(batches.flatMap(b => b.items.map(it => [it.id, it])));
const visibleScript = /[\u3040-\u30ff\u4e00-\u9fff]/;
const screen = wall => wallHTML(wall, String, "").split('<article class="wall-paper"')[0];

test("bookmarks open one situation with a fresh selection and never consume unrelated fragments", () => {
  assert.ok(isWallLink("#wall"));
  for (const scene of createWall(library).scenes) {
    scene.pairs[0].included = false;
    const url = wallLink(scene);
    assert.ok(isWallLink(url));
    const opened = createWall(library, url);
    assert.equal(opened.scene.title, scene.title);
    assert.equal(selectedPairs(opened).length, 4);
    assert.equal(opened.queue, null);
  }
  assert.equal(createWall(library, "#wall/retired").scene.title, "At the konbini");
  for (const fragment of ["", "#other", "#wall?name=sample", "#wall/../../other", "#error=sample"]) {
    assert.equal(isWallLink(fragment), false);
  }
});

test("wall situations teach a playable reply to each prompt with the original recordings", () => {
  const wall = createWall(library);
  assert.deepEqual(wall.scenes.map(scene => scene.pairs.map(p => [p.cue.id, p.reply.id])), [
    [["rx-01", "b4-01"], ["rx-02", "b4-02"], ["rx-04", "rx-bail-2"], ["rx-05", "b26-09"]],
    [["rx-12", "b10-06"], ["rx-13", "b25-03"], ["rx-15", "b4-03"], ["rx-14", "b25-13"]],
    [["b14-01", "rx-bail-3"], ["rx-08", "b24-03"], ["rx-15", "b24-12"], ["b24-10", "b24-02"]],
    [["b28-11", "b2-08"], ["b28-12", "b28-13"], ["b12-06", "b11-06"], ["b28-14", "b11-05"]],
  ]);
  for (const scene of wall.scenes) {
    wall.scene = scene;
    const html = wallHTML(wall, String, "");
    assert.doesNotMatch(html, visibleScript);
    for (const pair of scene.pairs) {
      for (const phrase of [pair.cue, pair.reply]) {
        assert.ok(phrase.ja && html.includes(phrase.romaji) && html.includes(phrase.english));
        assert.ok(readFileSync(phrase.audio || `audio/${phrase.id}.mp3`).length > 1000, phrase.id);
      }
    }
  }
});

test("each visible recording gets its own recovery message, only on screen", () => {
  const wall = createWall(library);
  const feedback = () => Array.from(screen(wall).matchAll(/data-wall-audio="([^"]+)"/g), match => match[1]);
  for (const scene of wall.scenes) {
    wall.scene = scene;
    const ids = scene.pairs.flatMap(({ cue, reply }) => [cue.id, reply.id]);
    assert.equal(new Set(ids).size, ids.length);
    assert.deepEqual(feedback(), ids);
    assert.doesNotMatch(wallPaper(wall, String), /data-wall-audio/);

    wallStep(wall, "start");
    assert.deepEqual(feedback(), [ids[0]]);
    wallStep(wall, "reveal");
    assert.deepEqual(feedback(), ids.slice(0, 2));
    wallStep(wall, "next");
    assert.deepEqual(feedback(), [ids[2]]);
    wallStep(wall, "exit");
  }
});

test("a stale lesson skips incomplete exchanges and empty situations", () => {
  const sparse = createWall(new Map([["b10-06", library.get("b10-06")]]));
  assert.deepEqual(sparse.scenes.map(s => s.title), ["At the konbini", "Ordering dinner"]);
  assert.deepEqual(sparse.scenes.map(s => s.pairs.length), [1, 1]);
  assert.doesNotMatch(wallHTML(sparse, String, ""), /undefined|null/);
});

test("paper includes only selected turns in conversational order with space for follow-ups", () => {
  const wall = createWall(library);
  for (const scene of wall.scenes) {
    wall.scene = scene;
    const [first, second, third, last] = scene.pairs;
    third.included = first.included = false;
    assert.deepEqual(selectedPairs(wall), [second, last]);
    for (const recall of [false, true]) {
      wall.recall = recall;
      const page = wallPaper(wall, String);
      assert.ok(page.includes(scene.title));
      assert.match(page, /What could you say next/);
      assert.doesNotMatch(page, /<button|<select|<input|<audio/);
      assert.ok(page.indexOf(second.goal) < page.indexOf(last.goal));
      for (const { included, goal, cue, reply } of scene.pairs) {
        for (const text of [goal, cue.romaji, cue.english, reply.english]) assert.equal(page.includes(text), included, text);
        assert.equal(page.includes(reply.romaji), included && !recall, reply.romaji);
      }
      assert.equal(page.match(/class="write-reply"/g)?.length ?? 0, recall ? 2 : 0);
    }
  }
});

test("recall sheets never include the answers, even after a reveal", () => {
  const wall = createWall(library);
  wall.recall = true;
  for (const scene of wall.scenes) {
    wall.scene = scene;
    wallStep(wall, "start");
    wallStep(wall, "reveal");
    for (const { reply } of scene.pairs) assert.ok(!wallPaper(wall, String).includes(reply.romaji), reply.romaji);
    wallStep(wall, "exit");
  }
});

test("by-ear practice plays the selected questions, gives a separate hint, then plays the model reply", () => {
  const wall = createWall(library);
  const [first, skipped, third, last] = wall.scene.pairs;
  skipped.included = last.included = false;
  assert.equal(wallStep(wall, "start"), first.cue);
  assert.ok(!screen(wall).includes(first.cue.romaji));
  assert.ok(!screen(wall).includes(first.reply.romaji));
  assert.ok(screen(wall).includes(first.reply.english));
  assert.equal(wallStep(wall, "hint"), undefined);
  assert.ok(screen(wall).includes(first.cue.romaji));
  assert.ok(!screen(wall).includes(first.reply.romaji));
  assert.equal(wallStep(wall, "reveal"), first.reply);
  assert.ok(screen(wall).includes(first.reply.romaji));
  assert.equal(wallStep(wall, "next"), third.cue);
  assert.ok(!screen(wall).includes(third.cue.romaji));
  assert.ok(!screen(wall).includes(third.reply.romaji));
  assert.equal(wallStep(wall, "reveal"), third.reply);
  assert.equal(wallStep(wall, "next"), undefined);
  assert.equal(wall.queue, null);
  assert.deepEqual(selectedPairs(wall), [first, third]);
  wallStep(wall, "start");
  wallStep(wall, "exit");
  assert.equal(wall.queue, null);
  assert.equal(selectedPairs(createWall(library)).length, 4);
});

test("an empty selection has a recovery message and no playable or printable list", () => {
  const wall = createWall(library);
  for (const pair of wall.scene.pairs) pair.included = false;
  assert.equal(wallPaper(wall, String), "");
  assert.match(screen(wall), /Select an exchange/);
  assert.match(screen(wall), /data-wall-step="start" disabled/);
  assert.match(screen(wall), /data-wall-print disabled/);
  assert.equal(wallStep(wall, "start"), undefined);
  assert.equal(wall.queue, null);
});
