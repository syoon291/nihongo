import test from "node:test";
import assert from "node:assert/strict";
import { clearPractice, listeningPrefix, openPractice, sceneKey } from "../practice/storage.js";

const pack = listeningPrefix + "a".repeat(64);
function memory() {
  const data = new Map();
  return {
    get length() { return data.size; },
    key: i => [...data.keys()][i],
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key)
  };
}

test("an older tab cannot replace newer marks or undo a new listening round", () => {
  for (const key of [sceneKey, pack]) {
    const db = memory();
    const warnings = [];
    const fresh = openPractice(key, assert.fail, () => db);
    fresh.save({ step: 1 });
    const stale = openPractice(key, message => warnings.push(message), () => db);
    assert.deepEqual(stale.saved, { step: 1 });
    fresh.save({ step: 2 });
    stale.save({ step: 3 });
    assert.match(warnings[0], /reload/);
    assert.deepEqual(JSON.parse(db.getItem(key)), { step: 2 });
  }
});

test("clear removes all practice packs and scene marks without touching other storage", () => {
  const db = memory();
  const keep = ["nihongo.v1", "nihongo.notebook", listeningPrefix + "other", sceneKey + ".other"];
  for (const key of [...keep, sceneKey, pack, listeningPrefix + "b".repeat(64)]) db.setItem(key, "{}");
  let warning;
  const stale = openPractice(pack, message => { warning = message; }, () => db);
  clearPractice(db);
  stale.save({ notes: ["example"] });
  assert.match(warning, /reload/);
  assert.equal(db.length, keep.length);
  for (const key of keep) assert.equal(db.getItem(key), "{}");
});

test("a failed initial read never authorizes overwriting stored practice", () => {
  const db = memory();
  db.setItem(sceneKey, "{}");
  let blocked = true, warnings = 0;
  const session = openPractice(sceneKey, () => warnings++, () => {
    if (blocked) throw Error("storage blocked");
    return db;
  });
  blocked = false;
  session.save({ step: 1 });
  assert.equal(warnings, 2);
  assert.equal(db.getItem(sceneKey), "{}");
});

test("a malformed record survives the initial save and every edit", () => {
  const db = memory();
  db.setItem(pack, "{broken");
  let warnings = 0;
  const state = openPractice(pack, () => warnings++, () => db);
  state.save({ notes: [] });
  state.save({ notes: ["test"] });
  assert.equal(warnings, 3);
  assert.equal(db.getItem(pack), "{broken");
});

test("a cleared round expires across tabs and on return from browser history", () => {
  const db = memory();
  const state = openPractice(pack, assert.fail, () => db);
  state.save({ notes: ["test"] });
  const deletion = { type: "storage", storageArea: db, key: pack, newValue: null };
  assert.equal(state.expired({ ...deletion, storageArea: memory() }), false);
  assert.equal(state.expired({ ...deletion, key: "unrelated" }), false);
  assert.equal(state.expired({ ...deletion, newValue: "{}" }), false);
  assert.equal(state.expired({ persisted: true }), false);
  clearPractice(db);
  assert.equal(state.expired(deletion), true);
  assert.equal(state.expired({ ...deletion, key: null }), true);
  assert.equal(state.expired(), true);
  db.setItem(pack, "{}");
  assert.equal(state.expired({ persisted: true }), true);
});
