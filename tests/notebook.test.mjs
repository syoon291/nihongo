import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { lessonAnswer, tutorPrompt, applyReplies } from "../notebook.js";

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
