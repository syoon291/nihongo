// Placement / level-check test: pure curriculum mapping, question set, scoring,
// and shareable report formatter (no DOM; unit-tested in tests/placement.test.mjs).
import { choicesFor, shuffle } from "./daily.js";

export const TEST_VERSION = 1;

export const TIERS = [
  { tier: 1, name: "Survival & Daily", batches: ["b1", "b2", "b3", "b4"], startBatch: "b1" },
  { tier: 2, name: "Core Building Blocks", batches: ["b5", "b6", "b7", "b8", "b9"], startBatch: "b5" },
  { tier: 3, name: "Everyday Talk", batches: ["b10", "b11", "b12", "b13", "b14", "b15"], startBatch: "b10" },
  { tier: 4, name: "Natural Flow & Nuance", batches: ["b16", "b17", "b18", "b19"], startBatch: "b16" },
  { tier: 5, name: "Fast Casual & Manners", batches: ["b20", "b21", "b22", "b23"], startBatch: "b20" },
  { tier: 6, name: "Real-Conversation Stretch", batches: ["stretch"], startBatch: "beyond" },
];

export const EAR_COMFORT = [
  { id: "blur", label: "Mostly a blur" },
  { id: "keywords", label: "Catch key words" },
  { id: "slow", label: "Follow slow talk" },
  { id: "casual", label: "Follow casual chat" },
];

// 23 questions spanning b1-b23 + 2 beyond-curriculum stretch prompts.
// Item ids match content.json; audio clips live in audio/<id>.mp3.
export const PLACEMENT_QUESTIONS = [
  // Part 1 — Ear Check (15 audio-first questions, 3 per tier across b1-b23)
  { q: "pt-01", part: "ear", kind: "ear", tier: 1, batch: "b1", itemId: "b1-03" },
  { q: "pt-02", part: "ear", kind: "ear", tier: 1, batch: "b2", itemId: "b2-06" },
  { q: "pt-03", part: "ear", kind: "ear", tier: 1, batch: "b4", itemId: "b4-02" },
  { q: "pt-04", part: "ear", kind: "ear", tier: 2, batch: "b5", itemId: "b5-04" },
  { q: "pt-05", part: "ear", kind: "ear", tier: 2, batch: "b9", itemId: "b9-02" },
  { q: "pt-06", part: "ear", kind: "ear", tier: 2, batch: "b9", itemId: "b9-05" },
  { q: "pt-07", part: "ear", kind: "ear", tier: 3, batch: "b11", itemId: "b11-02" },
  { q: "pt-08", part: "ear", kind: "ear", tier: 3, batch: "b13", itemId: "b13-04" },
  { q: "pt-09", part: "ear", kind: "ear", tier: 3, batch: "b15", itemId: "b15-02" },
  { q: "pt-10", part: "ear", kind: "ear", tier: 4, batch: "b16", itemId: "b16-05" },
  { q: "pt-11", part: "ear", kind: "ear", tier: 4, batch: "b17", itemId: "b17-02" },
  { q: "pt-12", part: "ear", kind: "ear", tier: 4, batch: "b18", itemId: "b18-06" },
  { q: "pt-13", part: "ear", kind: "ear", tier: 5, batch: "b20", itemId: "b20-05" },
  { q: "pt-14", part: "ear", kind: "ear", tier: 5, batch: "b21", itemId: "b21-04" },
  { q: "pt-15", part: "ear", kind: "ear", tier: 5, batch: "b22", itemId: "b22-04" },

  // Part 2 — Speaking / Active Recall (6 prompts across tiers 1-5)
  { q: "pt-16", part: "speak", kind: "speak", tier: 1, batch: "b1", itemId: "b1-04" },
  { q: "pt-17", part: "speak", kind: "speak", tier: 1, batch: "b4", itemId: "b4-06" },
  { q: "pt-18", part: "speak", kind: "speak", tier: 3, batch: "b13", itemId: "b13-01" },
  { q: "pt-19", part: "speak", kind: "speak", tier: 3, batch: "b12", itemId: "b12-06" },
  { q: "pt-20", part: "speak", kind: "speak", tier: 4, batch: "b19", itemId: "b19-01" },
  { q: "pt-21", part: "speak", kind: "speak", tier: 5, batch: "b23", itemId: "b23-03" },

  // Part 3 — Real-Conversation Stretch (beyond current b1-b23)
  {
    q: "pt-22",
    part: "stretch",
    kind: "stretch-ear",
    tier: 6,
    batch: "stretch",
    itemId: "pt-conv-1",
    audio: "audio/pt-conv-1.mp3",
    ja: "ごめん、でんしゃ おくれてるから、じゅうごふん ぐらい ちこく するかも。さきに たべてて いいよ！",
    romaji: "Gomen, densha okureteru kara, jū-go fun gurai chikoku suru kamo. Saki ni tabetete ii yo!",
    english: "Sorry, the train's delayed so I might be ~15 min late. Go ahead and eat without me!",
    choices: [
      { id: "ok", text: "Sorry, the train's delayed so I might be ~15 min late. Go ahead and eat without me!", ok: true },
      { id: "d1", text: "Sorry, I missed the train by 15 minutes. Can you wait to eat until I get there?", ok: false },
      { id: "d2", text: "The train leaves in 15 minutes, so let's eat quickly before we go!", ok: false },
      { id: "d3", text: "Sorry, I ate 15 minutes ago because the train was delayed.", ok: false },
    ],
  },
  {
    q: "pt-23",
    part: "stretch",
    kind: "stretch-build",
    tier: 6,
    batch: "stretch",
    itemId: "pt-conv-2",
    prompt: "If you're free tomorrow, want to grab ramen together?",
    sample: "Ashita hima dattara, issho ni rāmen tabe ni ikanai?",
  },
];

export function buildPlacementChoices(question, allItems) {
  if (question.kind === "stretch-ear") return shuffle(question.choices.map((c) => ({ ...c })));
  if (question.kind !== "ear") return [];
  const byId = new Map(allItems.map((it) => [it.id, it]));
  const target = byId.get(question.itemId);
  if (!target) return [];
  return choicesFor(target, allItems).map((cid) => ({
    id: cid,
    text: byId.get(cid).english,
    ok: cid === target.id,
  }));
}

function pointsOf(a) {
  if (!a) return null;
  if (a.kind === "ear" || a.kind === "stretch-ear") return a.result === "right" ? 1 : 0;
  if (a.kind === "speak") return a.result === "nailed" ? 1 : a.result === "close" ? 0.5 : 0;
  return null; // free-text stretch-build is kept qualitatively for review
}

export function scorePlacement({ answers = [], earComfort = "", goalNote = "", day = "", at = Date.now(), id = at }) {
  const ear = { right: 0, wrong: 0, skipped: 0, total: 0, pct: 0, hintsUsed: 0 };
  const speak = { nailed: 0, close: 0, miss: 0, total: 0 };
  let earned = 0, graded = 0;

  for (const a of answers) {
    const pts = pointsOf(a);
    if (pts !== null) { earned += pts; graded++; }
    if (a.kind === "ear" || a.kind === "stretch-ear") {
      ear.total++;
      if (a.result === "right") ear.right++;
      else if (a.result === "skip") ear.skipped++;
      else ear.wrong++;
      if (a.usedHint) ear.hintsUsed++;
    } else if (a.kind === "speak") {
      speak.total++;
      if (a.result === "nailed") speak.nailed++;
      else if (a.result === "close") speak.close++;
      else speak.miss++;
    }
  }

  ear.pct = ear.total ? Math.round((ear.right / ear.total) * 100) : 0;
  const overall = {
    right: Math.round(earned * 10) / 10,
    total: graded,
    pct: graded ? Math.round((earned / graded) * 100) : 0,
  };

  const byTier = TIERS.map((t) => {
    const rows = answers.filter((a) => a.tier === t.tier && pointsOf(a) !== null);
    const tEarned = rows.reduce((sum, a) => sum + pointsOf(a), 0);
    const tTotal = rows.length;
    return {
      tier: t.tier,
      name: t.name,
      batches: t.batches,
      right: Math.round(tEarned * 10) / 10,
      total: tTotal,
      pct: tTotal ? Math.round((tEarned / tTotal) * 100) : 0,
    };
  });

  // Placement rule: the first curriculum tier (1-5) below 75% is the sweet-spot focus.
  const coreTiers = byTier.filter((t) => t.tier <= 5 && t.total > 0);
  const weak = coreTiers.find((t) => t.pct < 75);
  const stretch = byTier.find((t) => t.tier === 6);
  let level;
  if (!weak) {
    level = stretch && stretch.pct >= 75
      ? { tier: 6, label: "Beyond current lessons", startBatch: "beyond", summary: "Strong across all 23 batches and conversational stretch — ready for multi-clause listening and natural conversation drills." }
      : { tier: 5, label: "Tier 5 · Fast Casual & Manners", startBatch: "b20", summary: "Solid across core lessons — best value now is fast casual listening, connectors, and real-conversation stretches." };
  } else {
    const def = TIERS.find((t) => t.tier === weak.tier);
    level = {
      tier: weak.tier,
      label: `Tier ${weak.tier} · ${weak.name}`,
      startBatch: def.startBatch,
      summary: weak.tier === 1
        ? "Great starting point — focus on survival phrases, daily situations, and ear training first."
        : `Solid up through Tier ${weak.tier - 1} — best focus next is Tier ${weak.tier} (${weak.name}, starting around ${def.startBatch}).`,
    };
  }

  return {
    id: Number(id) || Date.now(),
    version: TEST_VERSION,
    day: String(day || ""),
    at: Number(at) || Date.now(),
    earComfort: String(earComfort || ""),
    goalNote: String(goalNote || "").trim(),
    level,
    scores: { overall, ear, speak, byTier },
    answers: answers.map((a) => ({ ...a })),
  };
}

export function formatPlacementReport(res) {
  const comfort = EAR_COMFORT.find((c) => c.id === res.earComfort)?.label || res.earComfort || "not set";
  const lines = [
    `Nihongo Ears — Level Test (${res.day || "today"})`,
    `Rank: ${res.level.label} (start around ${res.level.startBatch})`,
    `Overall: ${res.scores.overall.right}/${res.scores.overall.total} (${res.scores.overall.pct}%)`,
    `Ear: ${res.scores.ear.right}/${res.scores.ear.total} (${res.scores.ear.pct}%, ${res.scores.ear.hintsUsed} romaji hints, ${res.scores.ear.skipped} skipped)`,
    `Speaking: ${res.scores.speak.nailed} smooth, ${res.scores.speak.close} close, ${res.scores.speak.miss} missed`,
    `Normal-speed ear comfort: ${comfort}`,
  ];
  if (res.goalNote) lines.push(`Focus note: ${res.goalNote}`);
  lines.push("", "By tier:");
  for (const t of res.scores.byTier) {
    lines.push(`- T${t.tier} ${t.name} (${t.batches.join(",")}): ${t.right}/${t.total} (${t.pct}%)`);
  }
  const missed = res.answers.filter((a) => (a.kind === "ear" || a.kind === "stretch-ear") && a.result !== "right");
  if (missed.length) {
    lines.push("", `Ear misses/skips: ${missed.map((a) => `${a.itemId}(${a.result}${a.usedHint ? "+hint" : ""})`).join(", ")}`);
  }
  const hinted = res.answers.filter((a) => a.result === "right" && a.usedHint);
  if (hinted.length) {
    lines.push(`Ear right with romaji hint: ${hinted.map((a) => a.itemId).join(", ")}`);
  }
  const speakRows = res.answers.filter((a) => a.kind === "speak");
  if (speakRows.length) {
    lines.push(`Speaking breakdown: ${speakRows.map((a) => `${a.itemId}=${a.result}`).join(", ")}`);
  }
  const build = res.answers.find((a) => a.kind === "stretch-build");
  if (build) {
    lines.push(`Stretch sentence: ${build.response ? `"${build.response}"` : "(skipped)"}`);
  }
  return lines.join("\n");
}
