import test from "node:test";
import assert from "node:assert/strict";
import { createPlayer } from "../practice/playback.js";
import { startTrial, voiceIndex, report } from "../practice/trial.js";

function harness() {
  const players = [], changes = [], completed = [], errors = [];
  const player = createPlayer({
    changed: clip => changes.push(clip?.src || null),
    heard: (clip, last) => completed.push([clip.src, last]),
    failed: clip => errors.push(clip.src),
    createAudio() {
      const audio = {
        play() { return new Promise((_, reject) => { this.reject = reject; }); },
        pause() { this.paused = true; },
        removeAttribute() { this.src = ""; },
        load() { this.released = true; }
      };
      players.push(audio);
      return audio;
    }
  });
  return { player, players, changes, completed, errors };
}

test("the prompt and model share one player, keep the new speed and stop after the second line", () => {
  const {player, players, changes, completed, errors} = harness();
  player.rate = .75;
  player.play({src: "prompt"}, {src: "reply"});
  const audio = players[0];
  assert.equal(audio.playbackRate, .75);
  player.rate = .9;
  assert.equal(audio.playbackRate, .9);
  audio.onended();
  assert.equal(players.length, 1);
  assert.deepEqual(completed, [["prompt", false]]);
  assert.equal(audio.playbackRate, .9);
  assert.equal(audio.src, "reply");
  audio.onended();
  assert.deepEqual(completed, [["prompt", false], ["reply", true]]);
  assert.deepEqual(changes, ["prompt", "reply", null]);
  assert.ok(audio.paused && audio.released);
  assert.equal(player.current, null);
  assert.deepEqual(errors, []);
});

test("stop or a new prompt cancels pending playback and stale events cannot reveal the model", async () => {
  const {player, players, changes, completed, errors} = harness();
  player.play({src: "A"}, {src: "B"});
  const old = players[0], ended = old.onended, failed = old.onerror;
  player.play({src: "new"});
  ended();
  failed();
  old.reject();
  await Promise.resolve();
  assert.deepEqual(changes, ["A", null, "new"]);
  assert.equal(player.current.src, "new");
  assert.deepEqual(errors, []);
  player.stop();
  player.stop();
  assert.equal(player.current, null);
  assert.deepEqual(completed, []);
});

test("a blocked second clip counts only the first, and media and promise errors report once", async () => {
  const {player, players, completed, errors} = harness();
  player.play({src: "A"}, {src: "B"});
  const audio = players[0];
  const stale = audio.reject;
  audio.onended();
  stale();
  await Promise.resolve();
  assert.equal(player.current.src, "B");
  audio.onerror();
  audio.reject();
  await Promise.resolve();
  assert.deepEqual(completed, [["A", false]]);
  assert.deepEqual(errors, ["B"]);
  assert.equal(player.current, null);
  player.play({src: "C"});
  players[1].reject();
  await Promise.resolve();
  assert.deepEqual(errors, ["B", "C"]);
});

test("unavailable media support offers a fallback without crediting a clip", () => {
  let failed;
  const player = createPlayer({
    createAudio() { throw Error("Media unavailable"); },
    heard: assert.fail, changed: assert.fail, failed: clip => { failed = clip.src; }
  });
  player.play({src: "A"});
  assert.equal(failed, "A");
  assert.equal(player.current, null);
});

test("named replay and the blind round agree on both voices even on a flagged phrase", () => {
  const pack = {
    voices: ["First", "Second"],
    samples: Array.from({length: 4}, (_, id) => ({id, text: "test", gloss: "test",
      seconds: 1, elapsed: null, clips: ["abcd", "efgh"]}))
  };
  const trial = startTrial(pack);
  trial.order = [1, 0, 0, 1];
  trial.picks = [0, "tie", "review", 1];
  const summary = report(pack, trial);
  assert.deepEqual(summary.totals, [1, 1]);
  for (const [index, row] of summary.rows.entries()) {
    const a = voiceIndex(trial, index, 0);
    const b = voiceIndex(trial, index, 1);
    assert.notEqual(a, b);
    assert.equal(row.A, pack.voices[a]);
    assert.equal(row.B, pack.voices[b]);
  }
});
