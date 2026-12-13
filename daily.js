// The daily session and what keeps it going: dates, spaced repetition, the
// streak, what goes into today's short session, "you can" milestones and the
// real-life mission. Pure module (no DOM, no storage): progress is passed in.

// ---------- dates (local-time YYYY-MM-DD) ----------
const pad = (n) => String(n).padStart(2, "0");
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (key, n) => { const [y, m, d] = key.split("-").map(Number); return dayKey(new Date(y, m - 1, d + n)); };

export const shuffle = (a, rnd = Math.random) => { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };

// ---------- spaced repetition (SM-2 style) ----------
// grade: 1 again, 3 hard, 4 good, 5 easy
export function schedule(card, grade, today, now = Date.now()) {
  const c = { ...card };
  if (grade < 3) {
    c.reps = 0; c.interval = 0; c.lapses = (c.lapses || 0) + 1;
    c.due = today; // seen again this session
  } else {
    if (c.reps === 0) c.interval = grade === 5 ? 3 : 1;
    else if (c.reps === 1) c.interval = grade === 3 ? 2 : grade === 5 ? 6 : 4;
    else c.interval = Math.max(1, Math.round(c.interval * (grade === 3 ? 1.2 : grade === 5 ? c.ease * 1.3 : c.ease)));
    c.reps += 1;
    c.due = addDays(today, c.interval);
  }
  c.best = bestReps({ best: card.best, reps: Math.max(Number(card.reps) || 0, c.reps) });
  c.ease = Math.max(1.3, c.ease + (0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02)));
  c.at = now;
  return c;
}
export const newCard = (today, now = Date.now()) => ({ reps: 0, ease: 2.5, interval: 0, due: today, lapses: 0, learnedAt: today, at: now });

// The longest run of passes a card ever had. A miss resets reps but never this,
// so a milestone once reached is not taken away.
export const bestReps = (c) => Math.max(Number(c?.best) || 0, Number(c?.reps) || 0);

// ---------- streak ----------
// Any one phrase keeps the day. One missed day a week is a rest day: it does
// not add to the streak and does not end it. Worked out from the activity
// alone, so every device agrees and there is nothing to sync.
export const REST_EVERY = 7;
export function streakInfo(active, today) {
  const doneToday = active(today);
  let d = doneToday ? today : addDays(today, -1);
  let days = 0, sinceRest = REST_EVERY;
  const rests = [];
  for (;;) {
    if (active(d)) { days++; sinceRest++; }
    else if (sinceRest >= REST_EVERY && active(addDays(d, -1))) { rests.push(d); sinceRest = 1; }
    else break;
    d = addDays(d, -1);
  }
  return { days, doneToday, rests };
}

// ---------- today's session ----------
export const GOAL = 8;         // cards that make a full day (the streak needs only one)
export const MAX_REVIEWS = 10; // a break never turns into a pile
const NEW_CARDS = 4;

// New cards slow down while reviews are waiting, and stop when many are.
export const newAllowance = (due, leftToday) => Math.max(0, Math.min(due > 20 ? 0 : due > MAX_REVIEWS ? 2 : NEW_CARDS, leftToday));

// How a card is asked: words to recognize, and phrases not passed yet, by ear
// with four choices; after that a phrase is said out loud from its meaning.
// A caught word has no audio, so it is always said.
export const askKind = (item, card) => (!item.ja ? "say" : item.list === "listen" || !card?.reps ? "hear" : "say");

// Steps: { id, kind: "new" | "hear" | "say", extra? }. A new phrase comes back
// a few steps later to be recalled. `extra` steps fill a light day with cards
// that are not due; they never change the review schedule.
export function buildSession({ cards, items, newLeft, today, rnd = Math.random }) {
  const byId = new Map(items.map((it) => [it.id, it]));
  const askable = (id) => byId.get(id)?.english;
  const allDue = Object.entries(cards).filter(([id, c]) => c.due <= today && askable(id))
    .sort(([a, x], [b, y]) => (x.due < y.due ? -1 : x.due > y.due ? 1 : a < b ? -1 : 1)).map(([id]) => id);
  const due = shuffle(allDue.slice(0, MAX_REVIEWS), rnd);
  const fresh = items.filter((it) => it.batch !== "catch" && !cards[it.id]).slice(0, newAllowance(allDue.length, newLeft)).map((it) => it.id);

  const steps = due.map((id) => ({ id, kind: askKind(byId.get(id), cards[id]) }));
  // Start with something known when there is something, then a new phrase every third step.
  fresh.forEach((id, n) => steps.splice(Math.min(steps.length, 2 + n * 3), 0, { id, kind: "new" }));
  for (const id of fresh) {
    const at = steps.findIndex((s) => s.id === id);
    steps.splice(Math.min(steps.length, at + 4), 0, { id, kind: "hear" });
  }
  if (steps.length < GOAL) {
    const used = new Set(steps.map((s) => s.id));
    const rest = shuffle(Object.keys(cards).filter((id) => !used.has(id) && askable(id)), rnd);
    for (const id of rest.slice(0, GOAL - steps.length)) steps.push({ id, kind: askKind(byId.get(id), cards[id]), extra: true });
  }
  return steps;
}

// Four meanings for a phrase: the right one and three others, from the same
// batch first (similar words are the useful contrast), then the same kind of list.
export function choicesFor(item, items, rnd = Math.random) {
  const pool = (same) => shuffle(items.filter((x) => x.batch !== "catch" && x.id !== item.id && x.english && same(x)), rnd);
  const picks = [];
  for (const x of [...pool((x) => x.batch === item.batch), ...pool((x) => x.list === item.list)]) {
    if (picks.length === 3) break;
    if (x.english !== item.english && !picks.some((p) => p.english === x.english)) picks.push(x);
  }
  return shuffle([item, ...picks], rnd).map((x) => x.id);
}

// ---------- milestones ----------
// A batch is yours once every item in it was recalled twice in a row.
const SOLID = 2;
export const milestones = (batches, cards) => batches.map((b) => {
  const n = b.items.filter((it) => bestReps(cards[it.id]) >= SOLID).length;
  return { id: b.id, can: b.can, n, total: b.items.length, done: b.items.length > 0 && n === b.items.length };
});

// ---------- real-life mission ----------
// One learned phrase to use on a person today: the least used first, the same
// one all day (uses logged today do not count toward the pick).
export function missionFor({ cards, items, used, today }) {
  const learned = items.filter((it) => it.list === "speak" && cards[it.id]);
  const older = learned.filter((it) => cards[it.id].learnedAt < today);
  const pool = older.length ? older : learned;
  if (!pool.length) return null;
  const uses = (id) => used.filter((u) => u.id === id && u.day !== today).length;
  const hash = (s) => { let h = 7; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
  const ranked = pool.map((it) => ({ it, n: uses(it.id), h: hash(`${today}/${it.id}`) })).sort((a, b) => a.n - b.n || a.h - b.h || (a.it.id < b.it.id ? -1 : 1));
  const item = ranked[0].it;
  return { item, done: used.some((u) => u.id === item.id && u.day === today) };
}
