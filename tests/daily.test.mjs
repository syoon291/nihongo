// Unit tests for the daily session rules (daily.js). Run: node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addDays, schedule, newCard, bestReps, streakInfo, newAllowance, buildSession, choicesFor, milestones, missionFor, GOAL, MAX_REVIEWS } from "../daily.js";

const T = "2026-04-20";
const { batches } = JSON.parse(readFileSync("content.json", "utf8"));
const items = batches.flatMap((b) => b.items.map((it) => ({ ...it, batch: b.id, list: b.list })));
const cardsFor = (n, over = {}) => Object.fromEntries(items.slice(0, n).map((it) => [it.id, { ...newCard(addDays(T, -9), 1), reps: 2, interval: 4, due: T, ...over }]));
const streak = (...offsets) => { const on = new Set(offsets.map((n) => addDays(T, -n))); return streakInfo((d) => on.has(d), T); };

test("addDays crosses months, years and a clock change", () => {
  assert.equal(addDays("2026-01-01", -1), "2025-12-31");
  assert.equal(addDays("2026-03-07", 2), "2026-03-09");
});

test("schedule: passes grow the interval, a miss resets reps but never best", () => {
  let c = newCard(T, 1);
  c = schedule(c, 4, T, 2); assert.deepEqual([c.reps, c.interval, c.due], [1, 1, "2026-04-21"]);
  c = schedule(c, 4, T, 3); assert.deepEqual([c.reps, c.interval], [2, 4]);
  c = schedule(c, 4, T, 4); assert.equal(c.interval, 10);
  c = schedule(c, 1, T, 5); assert.deepEqual([c.reps, c.due, c.lapses, bestReps(c)], [0, T, 1, 3]);
});

test("a card from before `best` keeps its reps as best after a miss", () => {
  assert.equal(bestReps(schedule({ ...newCard(T, 1), reps: 5, interval: 30 }, 1, T, 2)), 5);
});

test("streak: today pending does not break it, one missed day is a rest day", () => {
  assert.equal(streak().days, 0);
  assert.deepEqual(streak(0), { days: 1, doneToday: true, rests: [] });
  assert.equal(streak(1, 2, 3).days, 3);
  assert.deepEqual(streak(0, 1, 3, 4), { days: 4, doneToday: true, rests: [addDays(T, -2)] });
  assert.equal(streak(2, 3).days, 2); // yesterday missed, today still open
});

test("streak: two missed days in a row end it, and so does a second miss within the week", () => {
  assert.equal(streak(0, 3, 4).days, 1);
  assert.equal(streak(3, 4).days, 0);
  assert.equal(streak(0, 2, 4, 5).days, 2);
  assert.equal(streak(0, 2, 3, 4, 5, 6, 7, 9).days, 8); // misses seven days apart
});

test("first session: new phrases, each recalled later, adding up to a full day", () => {
  const s = buildSession({ cards: {}, items, newLeft: 20, today: T });
  assert.equal(s.length, GOAL);
  for (const id of new Set(s.map((x) => x.id))) {
    const at = s.flatMap((x, i) => (x.id === id ? [i] : []));
    assert.deepEqual(at.map((i) => s[i].kind), ["new", "hear"]);
    assert.ok(at[1] > at[0]);
  }
});

test("after a break the session is capped, oldest due first, with no new cards", () => {
  const cards = cardsFor(40);
  for (const it of items.slice(0, 5)) cards[it.id].due = "2026-01-01";
  const s = buildSession({ cards, items, newLeft: 20, today: T });
  assert.equal(s.length, MAX_REVIEWS);
  assert.ok(s.every((x) => x.kind !== "new" && !x.extra));
  for (const it of items.slice(0, 5)) assert.ok(s.some((x) => x.id === it.id));
});

test("new cards respect what is left of the daily limit and slow down with reviews waiting", () => {
  assert.equal(newAllowance(0, 20), 4);
  assert.equal(newAllowance(11, 20), 2);
  assert.equal(newAllowance(21, 20), 0);
  assert.equal(newAllowance(0, 1), 1);
  assert.equal(newAllowance(0, -3), 0);
});

test("a light day is filled with extras that are not due", () => {
  const cards = Object.fromEntries(items.map((it) => [it.id, { ...newCard(T, 1), reps: 3, due: "2026-06-01" }]));
  const s = buildSession({ cards, items, newLeft: 20, today: T });
  assert.equal(s.length, GOAL);
  assert.ok(s.every((x) => x.extra));
});

test("caught words: no audio is said from its meaning, no meaning is left out", () => {
  const own = [{ id: "c-1", romaji: "shoganai", english: "no helping it", ja: "", batch: "catch", list: "listen" }, { id: "c-2", romaji: "hen", english: "", ja: "", batch: "catch", list: "listen" }];
  const cards = { "c-1": newCard(T, 1), "c-2": newCard(T, 1) };
  const s = buildSession({ cards, items: own, newLeft: 20, today: T });
  assert.deepEqual(s, [{ id: "c-1", kind: "say" }]);
});

test("every phrase gets four different meanings including its own", () => {
  for (const it of items) {
    const ids = choicesFor(it, items);
    assert.equal(ids.length, 4, it.id);
    assert.ok(ids.includes(it.id));
    assert.equal(new Set(ids.map((id) => items.find((x) => x.id === id).english)).size, 4, it.id);
  }
});

test("a milestone needs every card solid, and a later miss does not take it away", () => {
  const b = batches[0], cards = cardsFor(b.items.length);
  assert.equal(milestones(batches, cards)[0].done, true);
  cards[b.items[0].id] = schedule(cards[b.items[0].id], 1, T);
  assert.equal(milestones(batches, cards)[0].done, true);
  delete cards[b.items[0].id];
  assert.equal(milestones(batches, cards)[0].done, false);
});

test("mission: a speak phrase, the same all day even once used, least used first", () => {
  const cards = cardsFor(5);
  assert.equal(missionFor({ cards: {}, items, used: [], today: T }), null);
  const a = missionFor({ cards, items, used: [], today: T });
  assert.equal(a.done, false);
  const b = missionFor({ cards, items, used: [{ id: a.item.id, day: T }], today: T });
  assert.deepEqual([b.item.id, b.done], [a.item.id, true]);
  const c = missionFor({ cards, items, used: [{ id: a.item.id, day: addDays(T, -1) }], today: T });
  assert.notEqual(c.item.id, a.item.id);
});

test("content: what the voice reads is kana only, and a words note reads as word = meaning", () => {
  for (const it of items) {
    assert.ok(!/[\u4e00-\u9fff]/.test(it.ja), `${it.id} has kanji`);
    assert.ok(!/[\u3040-\u30ff\u4e00-\u9fff]/.test(it.romaji + it.english + (it.words || "")), `${it.id} shows Japanese script`);
    if (it.words !== undefined) for (const w of it.words.split(" · ")) assert.match(w, /^\S.* = \S/, it.id);
  }
});
