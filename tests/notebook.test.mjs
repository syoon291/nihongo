import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { lessonAnswer, tutorPrompt, applyReplies, updateEntry, NOTEBOOK_KEY, readNotebook, writeNotebook } from "../notebook.js";
import { stateToRows } from "../account.js";

const phrase = { romaji: "Mō ichido itte", english: "Say it again", words: "ichido = once", ja: "hidden" };
test("lookup answers only supported translations and phrase glosses", () => {
  assert.match(lessonAnswer("What does mo ichido itte mean?", [phrase]), /Say it again/);
  assert.match(lessonAnswer("How do I say ‘say it again’ in Japanese?", [phrase]), /Mō ichido/);
  assert.match(lessonAnswer("What does this mean?", [], phrase), /ichido = once/);
  assert.equal(lessonAnswer("Why is itte used here?", [phrase], phrase), "");
  assert.equal(lessonAnswer("What does that other phrase mean?", [phrase], phrase), "");
});

test("the same sound can have different answers across cards", () => {
  const lessons = JSON.parse(readFileSync(new URL("../content.json", import.meta.url))).batches.flatMap(b => b.items);
  const went = lessons.find(it => it.romaji === "Kinō itta");
  const said = lessons.find(it => it.romaji === "Nante itta?");
  assert.match(lessonAnswer("itta", [], went), /went/);
  assert.match(lessonAnswer("itta", [], said), /said/);
  assert.equal(lessonAnswer("itta", [], null), "");
  assert.match(lessonAnswer("What does tomodachi mean?", []), /friend/);
});

const entries = [
  { id: "a", text: "Why?", phrase: "Example", kind: "question", answer: "" },
  { id: "b", text: "Private", kind: "note" },
  { id: "c", text: "Solved", kind: "question", answer: "Earlier" },
];
test("phrase parts prefer local glosses, distinguish particles, and leave speculation open", () => {
  assert.match(lessonAnswer("What does ichido mean here?", [], phrase), /once/);
  assert.match(lessonAnswer("what is 'ichido'?", [], phrase), /once/);
  assert.match(lessonAnswer("ichido", [], phrase), /once/);
  assert.match(lessonAnswer("What does no mean?", [{romaji:"no",english:"of"}], {romaji:"Doko ni iku no?",english:"Where are you going?",words:"no = casual question ending"}), /casual question/);
  assert.equal(lessonAnswer("Why not use ichido?", [], phrase), "");
  assert.equal(lessonAnswer("How do I say that more politely?", [], phrase), "");
});
test("only open questions are shared, replies cannot overwrite notes or existing answers", () => {
  assert.match(tutorPrompt(entries), /Why\?.*Example/);
  assert.doesNotMatch(tutorPrompt(entries), /Private|Solved/);
  const next = applyReplies(entries, '{"a":"Because","b":"no","c":"no"}');
  assert.equal(next[0].answer, "Because");
  assert.deepEqual(next.slice(1), entries.slice(1));
  assert.equal(entries[0].answer, "");
  for (const bad of ["not JSON", "null", '{"a":42}', '{"missing":"answer"}']) assert.throws(() => applyReplies(entries, bad));
});

test("natural questions preserve vowel length and don't translate English homophones", () => {
  const lessons = [{romaji:"Uun", english:"No"}, {romaji:"A mo", english:"A too", words:"mo = too"}, {romaji:"Mō tabeta", english:"Already ate", words:"mō = already"}];
  assert.equal(lessonAnswer("What is the meaning of ichido?", [], phrase), "ichido = once");
  assert.equal(lessonAnswer("What does ichido mean in this context?", [], phrase), "ichido = once");
  assert.equal(lessonAnswer("What does no mean?", lessons), "");
  assert.match(lessonAnswer("How do I say no?", lessons), /Uun/);
  assert.doesNotMatch(lessonAnswer("What does mō mean?", lessons), /too/);
  assert.doesNotMatch(lessonAnswer("What does mo mean?", lessons), /already/);
});

function makeStorage() {
  const map = new Map();
  let failWrite = false;
  return {
    map,
    set failWrite(v) { failWrite = v; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) {
      if (failWrite) throw new DOMException("Quota exceeded", "QuotaExceededError");
      map.set(k, String(v));
    },
    removeItem(k) { map.delete(k); },
  };
}

test("notebook create, edit, and reload persistence over localStorage", () => {
  const storage = makeStorage();
  assert.deepEqual(readNotebook(storage), []);

  // Create synthetic note and persist
  const created = [{ id: "n1", kind: "note", text: "Sumimasen works for excuse me", phrase: "", answer: "", lesson: false }];
  writeNotebook(created, storage);

  // Simulated reload reads persisted entry
  const reloaded = readNotebook(storage);
  assert.equal(reloaded.length, 1);
  assert.equal(reloaded[0].text, "Sumimasen works for excuse me");

  // Edit entry text, preserve other fields, persist, and reload again
  const edited = updateEntry(reloaded, "n1", "  Sumimasen works for excuse me and sorry  ");
  assert.equal(edited[0].id, "n1");
  assert.equal(edited[0].kind, "note");
  assert.equal(edited[0].text, "Sumimasen works for excuse me and sorry");
  assert.equal(reloaded[0].text, "Sumimasen works for excuse me", "updateEntry does not mutate original array");
  writeNotebook(edited, storage);

  const afterReload = readNotebook(storage);
  assert.equal(afterReload[0].text, "Sumimasen works for excuse me and sorry");
  assert.equal(JSON.parse(storage.getItem(NOTEBOOK_KEY))[0].text, "Sumimasen works for excuse me and sorry");

  // Empty text and unknown id are refused cleanly
  assert.throws(() => updateEntry(afterReload, "n1", "   "), /empty/);
  assert.throws(() => updateEntry(afterReload, "missing", "Valid"), /not found/);
});

test("notebook storage QuotaExceededError preserves previous entries and recovers on retry", () => {
  const storage = makeStorage();
  const initial = [{ id: "n1", kind: "note", text: "Original note", phrase: "", answer: "", lesson: false }];
  writeNotebook(initial, storage);

  // Simulate quota failure during edit
  storage.failWrite = true;
  const draftEdit = updateEntry(readNotebook(storage), "n1", "Edited draft while full");
  assert.throws(() => writeNotebook(draftEdit, storage), (err) => err.name === "QuotaExceededError");
  assert.equal(readNotebook(storage)[0].text, "Original note", "failed write must not corrupt prior saved data");

  // Recover once storage is writable again
  storage.failWrite = false;
  writeNotebook(draftEdit, storage);
  assert.equal(readNotebook(storage)[0].text, "Edited draft while full");

  // Corrupt / non-array storage is rejected cleanly
  storage.map.set(NOTEBOOK_KEY, '{"not":"an array"}');
  assert.throws(() => readNotebook(storage), /invalid/);
  storage.map.set(NOTEBOOK_KEY, "{broken json");
  assert.throws(() => readNotebook(storage));
});

test("notebook data is strictly device-local and never included in synced account rows", () => {
  const state = {
    cards: {}, activity: {}, used: [], catches: [], tests: [],
    settings: { newPerDay: 20, direction: "listen", rate: 0.9, voice: "" },
    settingsAt: 0, others: {}, deleted: {},
    notebook: [{ id: "n1", kind: "note", text: "Should never sync" }],
  };
  const rows = stateToRows(state, "devA");
  assert.equal(rows.size, 0);
  for (const row of rows.values()) {
    assert.notEqual(row.store, "notebook");
  }
});
