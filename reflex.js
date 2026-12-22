// Real-time Japanese ear & reflex drills: panic-proof bailout phrases,
// fast konbini/cafe/restaurant clerk prompts (no multiple choice), and
// Blind Ear queue builder. Pure module (no DOM): tested in tests/reflex.test.mjs.
import { shuffle } from "./daily.js";

// Match remembered fragments across the phrase, translation and gloss, in any order.
export function wordSearchText(text) {
  return text.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "");
}

export function phraseMatcher(query) {
  const terms = wordSearchText(query).trim().split(/\s+/).filter(Boolean);
  return searchable => terms.every(term => searchable.includes(term));
}

// 7 muscle-memory survival lines to get out of any off-script moment smoothly.
// Kana lives in `ja` for audio only; visible Japanese stays romaji.
export const BAILOUT_PHRASES = [
  {
    id: "rx-bail-1",
    audio: "audio/rx-bail-1.mp3",
    romaji: "Daijōbu desu",
    english: "I'm good / no thanks",
    when: "Bag, warming, point card, receipt, chopsticks — works ~80% of the time.",
    ja: "だいじょうぶ です。",
  },
  {
    id: "rx-bail-2",
    audio: "audio/rx-bail-2.mp3",
    romaji: "Onegaishimasu",
    english: "Yes, please",
    when: "Whenever you DO want the bag, warming, or utensils.",
    ja: "おねがいします。",
  },
  {
    id: "rx-bail-3",
    audio: "audio/rx-bail-3.mp3",
    romaji: "Sumimasen, mō ikkai onegaishimasu",
    english: "Excuse me, one more time please",
    when: "Buys you 3 seconds politely when it sounded like a blur.",
    ja: "すみません、もう いっかい おねがいします。",
  },
  {
    id: "rx-bail-4",
    audio: "audio/rx-bail-4.mp3",
    romaji: "Mō sukoshi yukkuri onegaishimasu",
    english: "A little slower please",
    when: "Immediately slows fast clerk keigo down.",
    ja: "もう すこし ゆっくり おねがいします。",
  },
  {
    id: "rx-bail-5",
    audio: "audio/rx-bail-5.mp3",
    romaji: "Chotto matte kudasai",
    english: "Just a second please",
    when: "Calm pause so you can think or grab your phone without freezing.",
    ja: "ちょっと まって ください。",
  },
  {
    id: "rx-bail-6",
    audio: "audio/rx-bail-6.mp3",
    romaji: "Nihongo ga mada wakarimasen",
    english: "I don't understand Japanese yet",
    when: "Instant reset — clerks switch to pointing and simple gestures.",
    ja: "にほんご が まだ わかりません。",
  },
  {
    id: "rx-bail-7",
    audio: "audio/rx-bail-7.mp3",
    romaji: "Hon'yaku tsukatte mo ii desu ka?",
    english: "Can I use a translator?",
    when: "Graceful, polite exit when something goes way off-script.",
    ja: "ほんやく つかっても いい ですか？",
  },
];

// Fast real-world counter & off-script lines clerks actually say in Japan.
export const REFLEX_SCENARIOS = [
  {
    id: "rx-01",
    scene: "konbini",
    sceneLabel: "Konbini",
    voice: "keita",
    audio: "audio/rx-01.mp3",
    ja: "れじぶくろ ごりよう ですか？",
    romaji: "Rejibukuro goriyō desu ka?",
    english: "Would you like a plastic bag?",
    words: "rejibukuro = plastic bag · goriyō = use (polite)",
    cue: "Listen for 'fukuro' (bag).",
    replies: [
      { label: "No thanks", romaji: "Daijōbu desu" },
      { label: "Yes please", romaji: "Onegaishimasu" },
    ],
  },
  {
    id: "rx-02",
    scene: "konbini",
    sceneLabel: "Konbini",
    voice: "nanami",
    audio: "audio/rx-02.mp3",
    ja: "おべんとう あたためますか？",
    romaji: "O-bentō atatamemasu ka?",
    english: "Would you like your bento warmed up?",
    words: "o-bentō = boxed meal · atatamemasu = heat up",
    cue: "Listen for 'atatame' (warm up).",
    replies: [
      { label: "Yes, warm it", romaji: "Hai, onegaishimasu" },
      { label: "No thanks", romaji: "Daijōbu desu" },
    ],
  },
  {
    id: "rx-03",
    scene: "konbini",
    sceneLabel: "Konbini",
    voice: "keita",
    audio: "audio/rx-03.mp3",
    ja: "ぽいんと かーど おもち ですか？",
    romaji: "Pointo kādo o-mochi desu ka?",
    english: "Do you have a point card?",
    words: "pointo kādo = point card · o-mochi = have (polite)",
    cue: "Listen for 'pointo kādo'.",
    replies: [
      { label: "Don't have one", romaji: "Nai desu" },
      { label: "Simple no", romaji: "Daijōbu desu" },
    ],
  },
  {
    id: "rx-04",
    scene: "konbini",
    sceneLabel: "Konbini",
    voice: "nanami",
    audio: "audio/rx-04.mp3",
    ja: "おはし おつけ しますか？",
    romaji: "O-hashi o-tsuke shimasu ka?",
    english: "Would you like chopsticks?",
    words: "o-hashi = chopsticks · o-tsuke shimasu = include (polite)",
    cue: "Listen for 'hashi' (chopsticks) or 'supūn' (spoon).",
    replies: [
      { label: "Yes please", romaji: "Onegaishimasu" },
      { label: "No thanks", romaji: "Daijōbu desu" },
    ],
  },
  {
    id: "rx-05",
    scene: "konbini",
    sceneLabel: "Konbini",
    voice: "keita",
    audio: "audio/rx-05.mp3",
    ja: "れしーと ごりよう ですか？",
    romaji: "Reshīto goriyō desu ka?",
    english: "Would you like a receipt?",
    words: "reshīto = receipt · goriyō = use (polite)",
    cue: "Listen for 'reshīto' (receipt).",
    replies: [
      { label: "No thanks", romaji: "Daijōbu desu" },
      { label: "Yes please", romaji: "Onegaishimasu" },
    ],
  },
  {
    id: "rx-06",
    scene: "konbini",
    sceneLabel: "Konbini",
    voice: "nanami",
    audio: "audio/rx-06.mp3",
    ja: "このまま で よろしい ですか？",
    romaji: "Kono mama de yoroshii desu ka?",
    english: "Is it okay just like this (no bag / sticker only)?",
    words: "kono mama = as it is · yoroshii = okay (polite)",
    cue: "Listen for 'kono mama' (as-is).",
    replies: [
      { label: "Yes, that's fine", romaji: "Hai, daijōbu desu" },
      { label: "Actually, a bag", romaji: "Fukuro onegaishimasu" },
    ],
  },
  {
    id: "rx-07",
    scene: "konbini",
    sceneLabel: "Konbini",
    voice: "keita",
    audio: "audio/rx-07.mp3",
    ja: "がめん の ねんれい かくにん を おして ください。",
    romaji: "Gamen no nenrei kakunin o oshite kudasai.",
    english: "Please tap the age-confirmation button on the screen.",
    words: "gamen = screen · nenrei kakunin = age check · oshite = press",
    cue: "Buying alcohol/tobacco: listen for 'gamen' (screen) or 'oshite' (press).",
    replies: [
      { label: "Tap 20+ on screen", romaji: "Hai!" },
      { label: "If you missed it", romaji: "Sumimasen, mō ikkai onegaishimasu" },
    ],
  },
  {
    id: "rx-08",
    scene: "konbini",
    sceneLabel: "Konbini",
    voice: "nanami",
    audio: "audio/rx-08.mp3",
    ja: "おしはらい ほうほう は いかが なさいますか？",
    romaji: "O-shiharai hōhō wa ikaga nasaimasu ka?",
    english: "How would you like to pay?",
    words: "o-shiharai = payment · hōhō = method",
    cue: "Listen for 'shiharai' (payment).",
    replies: [
      { label: "By card", romaji: "Kādo de onegaishimasu" },
      { label: "With IC / Suica", romaji: "Suika de" },
      { label: "Cash", romaji: "Genkin de" },
    ],
  },
  {
    id: "rx-09",
    scene: "cafe",
    sceneLabel: "Cafe",
    voice: "nanami",
    audio: "audio/rx-09.mp3",
    ja: "てんない で おめしあがり ですか？ おもちかえり ですか？",
    romaji: "Ten'nai de o-meshiagari desu ka? O-mochi-kaeri desu ka?",
    english: "For here or to go?",
    words: "ten'nai = inside shop · mochi-kaeri = takeout",
    cue: "Listen for 'ten'nai' (here) vs 'mochi-kaeri' (takeout).",
    replies: [
      { label: "For here", romaji: "Koko de onegaishimasu" },
      { label: "To go", romaji: "Mochi-kaeri de" },
    ],
  },
  {
    id: "rx-10",
    scene: "cafe",
    sceneLabel: "Cafe",
    voice: "keita",
    audio: "audio/rx-10.mp3",
    ja: "ほっと と あいす、どちら に なさいますか？",
    romaji: "Hotto to aisu, dochira ni nasaimasu ka?",
    english: "Hot or iced — which would you like?",
    words: "hotto = hot · aisu = iced · dochira = which",
    cue: "Listen for 'hotto' and 'aisu'.",
    replies: [
      { label: "Iced please", romaji: "Aisu de onegaishimasu" },
      { label: "Hot please", romaji: "Hotto de onegaishimasu" },
    ],
  },
  {
    id: "rx-11",
    scene: "cafe",
    sceneLabel: "Cafe",
    voice: "nanami",
    audio: "audio/rx-11.mp3",
    ja: "さいず は いかが なさいますか？",
    romaji: "Saizu wa ikaga nasaimasu ka?",
    english: "What size would you like?",
    words: "saizu = size · ikaga = how (polite)",
    cue: "Listen for 'saizu' (size).",
    replies: [
      { label: "Medium", romaji: "Emu saizu de onegaishimasu" },
      { label: "Large", romaji: "Eru saizu de onegaishimasu" },
    ],
  },
  {
    id: "rx-12",
    scene: "restaurant",
    sceneLabel: "Restaurant",
    voice: "keita",
    audio: "audio/rx-12.mp3",
    ja: "なんめいさま ですか？",
    romaji: "Nan-mei-sama desu ka?",
    english: "How many people in your party?",
    words: "nan-mei = how many people (polite)",
    cue: "Right when you walk in: listen for 'nan-mei'.",
    replies: [
      { label: "Just one", romaji: "Hitori desu" },
      { label: "Two people", romaji: "Futari desu" },
    ],
  },
  {
    id: "rx-13",
    scene: "restaurant",
    sceneLabel: "Restaurant",
    voice: "nanami",
    audio: "audio/rx-13.mp3",
    ja: "ごちゅうもん おきまり ですか？",
    romaji: "Go-chūmon o-kimari desu ka?",
    english: "Have you decided on your order?",
    words: "chūmon = order · kimari = decided",
    cue: "Listen for 'chūmon' (order).",
    replies: [
      { label: "Ready (point)", romaji: "Hai, kore onegaishimasu" },
      { label: "Need a minute", romaji: "Mō sukoshi matte kudasai" },
    ],
  },
  {
    id: "rx-14",
    scene: "restaurant",
    sceneLabel: "Restaurant",
    voice: "keita",
    audio: "audio/rx-14.mp3",
    ja: "おかいけい は ごいっしょ で よろしい ですか？",
    romaji: "O-kaikei wa go-issho de yoroshii desu ka?",
    english: "Would you like to pay all together?",
    words: "o-kaikei = check/bill · issho = together",
    cue: "At the register: listen for 'kaikei' (bill) + 'issho' (together).",
    replies: [
      { label: "All together", romaji: "Hai, issho de" },
      { label: "Separate bills", romaji: "Betsubetsu de onegaishimasu" },
    ],
  },
  {
    id: "rx-15",
    scene: "offscript",
    sceneLabel: "Off-script",
    voice: "nanami",
    audio: "audio/rx-15.mp3",
    ja: "もうしわけ ございません、こちら うりきれ に なって おります。",
    romaji: "Mōshiwake gozaimasen, kochira urikire ni natte orimasu.",
    english: "So sorry, this item is sold out.",
    words: "mōshiwake gozaimasen = very sorry · urikire = sold out",
    cue: "Long apology + 'urikire' = sold out. Don't panic!",
    replies: [
      { label: "Ask recommendation", romaji: "Daijōbu desu! Osusume wa nan desu ka?" },
      { label: "Pause to pick another", romaji: "Chotto matte kudasai" },
    ],
  },
  {
    id: "rx-16",
    scene: "offscript",
    sceneLabel: "Off-script",
    voice: "keita",
    audio: "audio/rx-16.mp3",
    ja: "どりんく は あとで おもち しましょうか、いっしょ に しましょうか？",
    romaji: "Dorinku wa atode o-mochi shimashō ka, issho ni shimashō ka?",
    english: "Should I bring your drink later, or together with the food?",
    words: "dorinku = drink · atode = later · issho ni = together",
    cue: "Curveball question: listen for 'atode' (later) vs 'issho' (together) — or use your bailout!",
    replies: [
      { label: "Together", romaji: "Issho ni onegaishimasu" },
      { label: "Later", romaji: "Atode onegaishimasu" },
      { label: "Lost? Slow them down", romaji: "Sumimasen, mō sukoshi yukkuri onegaishimasu" },
    ],
  },
];

export const REFLEX_SETS = [
  { id: "all", label: "All real-life counters", filter: () => true },
  { id: "konbini", label: "Konbini rapid-fire", filter: (s) => s.scene === "konbini" },
  { id: "dining", label: "Cafe & restaurant", filter: (s) => s.scene === "cafe" || s.scene === "restaurant" },
  { id: "offscript", label: "Off-script curveballs + mix", filter: (s) => s.scene === "offscript" || s.id === "rx-06" || s.id === "rx-07" || s.id === "rx-08" || s.id === "rx-09" },
];

export function buildReflexQueue(setId = "all", rnd = Math.random) {
  const def = REFLEX_SETS.find((s) => s.id === setId) || REFLEX_SETS[0];
  return shuffle(REFLEX_SCENARIOS.filter(def.filter), rnd);
}

// Blind Ear (no multiple choice): builds a listening queue from learned items
// or real-life survival batches so you decode audio without 4-choice crutches.
const REAL_LIFE_BATCHES = new Set(["b1", "b2", "b3", "b4", "b24", "b25", "b26", "b27", "b28", "b29", "b30"]);

export function buildBlindQueue(items, cards = {}, source = "learned", { limit = 12, rnd = Math.random } = {}) {
  const withAudio = (items || []).filter((it) => it && it.ja && it.batch !== "catch");
  let pool;
  if (source === "learned") {
    pool = withAudio.filter((it) => Boolean(cards[it.id]));
  } else if (source === "reallife") {
    pool = withAudio.filter((it) => REAL_LIFE_BATCHES.has(it.batch));
  } else if (source === "all") {
    pool = withAudio;
  } else {
    pool = withAudio.filter((it) => it.batch === source);
  }
  return shuffle(pool, rnd).slice(0, limit).map((it) => it.id);
}

// Practice an exchange, not another batch. Reuse the original progress and audio IDs.
export const RESTAURANT_STEPS = [
  { id: "b25-03", cue: "Start with a recommendation" },
  { id: "b29-05", cue: "Point to the dish they suggest" },
  { id: "b25-09", cue: "If there’s something you’d rather skip, point to it" },
  { id: "b29-06", cue: "When the dish arrives" },
];
