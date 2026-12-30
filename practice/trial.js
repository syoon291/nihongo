// Keep lesson recordings outside localStorage. Only decisions and their
// randomized order need to survive a reload.
const label = (s) => typeof s === "string" && s.trim() && s.length <= 500;
const time = (n) => typeof n === "number" && n > 0 && n <= 3600;
const clip = (s) => typeof s === "string" && s.length >= 100 && s.length <= 2_000_000 &&
  s.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(s);

export function validatePack(value) {
  if (value?.version !== 1 || !Array.isArray(value.voices) || value.voices.length !== 2 ||
      !value.voices.every(label) || value.voices[0] === value.voices[1] ||
      !Array.isArray(value.samples) || !value.samples.length || value.samples.length > 60) {
    throw Error("Choose a voice trial with two named voices and 1–60 phrases.");
  }
  const ids = new Set();
  for (const row of value.samples) {
    if (!label(row?.id) || !label(row.text) || !label(row.gloss) || ids.has(row.id) ||
        !Array.isArray(row.clips) || row.clips.length !== 2 || !row.clips.every(clip) ||
        !time(row.seconds) || (row.elapsed !== null && !time(row.elapsed))) {
      throw Error("This pack has missing, repeated or malformed recordings. Check the export.");
    }
    ids.add(row.id);
  }
  if (value.samples.some(row => row.elapsed === null) && value.samples.some(row => row.elapsed !== null)) {
    throw Error("Use one set of recordings with consistent timing data.");
  }
  return value;
}

export function startTrial(pack, rng = Math.random) {
  // Balance which voice plays first. For an odd batch randomize the extra slot.
  const first = rng() < .5 ? 0 : 1;
  const order = pack.samples.map((_, n) => (n + first) % 2);
  for (let j = order.length - 1; j > 0; j--) {
    const i = Math.floor(rng() * (j + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { order, picks: order.map(() => null), flags: order.map(() => false), notes: order.map(() => ""), index: 0 };
}

export function validTrial(value, size) {
  const each = (values, check) => Array.isArray(values) && values.length === size && values.every(check);
  return Number.isInteger(value?.index) && value.index >= 0 && value.index < size &&
    each(value.order, n => n === 0 || n === 1) &&
    each(value.picks, n => [null, 0, 1, "tie", "review"].includes(n)) &&
    (value.flags === undefined || each(value.flags, n => typeof n === "boolean")) &&
    each(value.notes, n => typeof n === "string" && n.length <= 600);
}

// Original rounds used "review" as their only answer. Preserve it if
// someone picks a favourite afterwards, until they clear the flag.
export function needsReview(trial, i) {
  return trial.picks[i] === "review" || Boolean(trial.flags?.[i]);
}

export function recordChoice(trial, choice) {
  const i = trial.index;
  trial.flags ??= trial.picks.map(p => p === "review");
  if (choice === "review") {
    trial.flags[i] = !needsReview(trial, i);
    if (trial.picks[i] === "review") trial.picks[i] = null;
    else if (trial.picks[i] === null && trial.flags[i]) trial.picks[i] = "review";
  } else {
    if (![0, 1, "tie"].includes(choice)) throw Error("Choose A, B or no preference.");
    trial.flags[i] = needsReview(trial, i);
    trial.picks[i] = choice;
  }
}

// Blind playback and named review must resolve the exact same clip.
export function voiceIndex(trial, index, take) {
  return take === 0 ? trial.order[index] : 1 - trial.order[index];
}

export function report(pack, trial) {
  if (!validTrial(trial, pack.samples.length) || trial.picks.includes(null)) {
    throw Error("Listen to both versions of every phrase before revealing the voices.");
  }
  const totals = [0, 0];
  let ties = 0, flagged = 0, audio = 0, compute = 0;
  const rows = pack.samples.map(({ id, text, gloss, seconds, elapsed }, i) => {
    const pick = trial.picks[i];
    const a = voiceIndex(trial, i, 0);
    let result;
    const review = needsReview(trial, i);
    if (review) flagged++;
    if (pick === "review") {
      result = "Check pronunciation";
    } else if (pick === "tie") {
      ties++;
      result = "No preference";
    } else {
      const voice = voiceIndex(trial, i, pick);
      totals[voice]++;
      result = pack.voices[voice];
    }
    audio += seconds;
    compute += elapsed;
    return { id, text, gloss, A: pack.voices[a], B: pack.voices[1 - a], result, review, note: trial.notes[i] };
  });
  const timed = pack.samples.every(row => time(row.elapsed));
  const size = pack.samples.reduce((sum, row) => {
    const clip = row.clips[1];
    return sum + clip.length * .75 - (clip.endsWith("==") ? 2 : clip.endsWith("=") ? 1 : 0);
  }, 0);
  return { voices: pack.voices, totals, ties, flagged, candidateBytes: size,
    candidateAudioSeconds: +audio.toFixed(2), candidateInferenceSeconds: timed ? +compute.toFixed(3) : null,
    generationSpeed: timed ? +(audio / compute).toFixed(3) : null,
    modelLoadSeconds: timed && time(pack.loadSeconds) ? pack.loadSeconds : null, rows };
}
