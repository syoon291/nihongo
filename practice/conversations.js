// Ordinary, invented exchanges. These IDs are a fixed allow-list for local
// MP3s. The test suite checks the transcript against the course and counter drills.
const lines = {
  "rx-01": ["Rejibukuro goriyō desu ka?", "Would you like a bag?"],
  "rx-02": ["O-bentō atatamemasu ka?", "Shall I heat your lunch?"],
  "rx-04": ["O-hashi o-tsuke shimasu ka?", "Would you like chopsticks?"],
  "rx-05": ["Reshīto goriyō desu ka?", "Would you like a receipt?"],
  "rx-08": ["O-shiharai hōhō wa ikaga nasaimasu ka?", "How would you like to pay?"],
  "rx-12": ["Nan-mei-sama desu ka?", "How many in your party?"],
  "rx-13": ["Go-chūmon o-kimari desu ka?", "Have you decided what to order?"],
  "rx-14": ["O-kaikei wa go-issho de yoroshii desu ka?", "Is it okay to put everything on one bill?"],
  "rx-15": ["Mōshiwake gozaimasen, kochira urikire ni natte orimasu.", "Sorry, this one is sold out."],
  "rx-16": ["Dorinku wa atode o-mochi shimashō ka, issho ni shimashō ka?", "Shall I bring your drink later or with the food?"],
  "rx-bail-1": ["Daijōbu desu", "No, thanks."],
  "b1-11": ["Onegaishimasu", "Yes, please."],
  "b2-04": ["Hontō?", "Really?"],
  "b4-01": ["Fukuro wa iranai desu", "I don’t need a bag."],
  "b4-02": ["Atatamete kudasai", "Please heat it up."],
  "b4-03": ["Kore kudasai", "This one, please."],
  "b10-06": ["Futari desu", "Two of us."],
  "b10-07": ["San-nin desu", "Three of us."],
  "b16-06": ["Tashika ni", "You’re right."],
  "b18-01": ["Dōzo", "Here you go."],
  "b18-08": ["Chotto matte kudasai", "Just a moment, please."],
  "b19-06": ["Ryōri o tsukuru", "I cook."],
  "b19-09": ["Tomodachi ni au", "I meet up with friends."],
  "b22-02": ["Sore na", "I know, right?"],
  "b23-04": ["Gochisōsama deshita", "Thank you for the meal."],
  "b24-01": ["Sore tte dō iu imi?", "What does that mean?"],
  "b24-02": ["Ima no kotoba, mō ikkai itte kureru?", "Can you say that last bit again?"],
  "b24-03": ["Mō ichido yukkuri onegaishimasu", "Once more, slowly, please."],
  "b24-08": ["Mada benkyō-chū nan desu", "I’m still learning."],
  "b24-12": ["Kantan na nihongo de onegaishimasu", "Please use simple Japanese."],
  "b25-03": ["Osusume wa nan desu ka?", "What do you recommend?"],
  "b25-06": ["Kore to kore, hitotsu zutsu kudasai", "One of these and one of those, please."],
  "b25-10": ["Omizu moratte mo ii desu ka?", "Could I have some water?"],
  "b25-13": ["Betsu-betsu de daijōbu desu ka?", "Could we pay separately?"],
  "b26-02": ["Kore, ikura desu ka?", "How much is this?"],
  "b26-04": ["Mō sukoshi ōkii saizu arimasu ka?", "Is there a slightly bigger size?"],
  "b26-05": ["Hoka no iro arimasu ka?", "Do you have other colors?"],
  "b26-07": ["Kādo tsukaemasu ka?", "Can I pay by card?"],
  "b26-09": ["Reshīto daijōbu desu", "I’m fine without a receipt."],
  "b26-11": ["Kore, purezento-yō ni dekimasu ka?", "Could you wrap this as a gift?"],
  "b26-12": ["Mō chotto kangaemasu, arigatō gozaimasu", "I’ll think about it a bit more, thank you."],
  "b27-08": ["Shumi wa nani?", "What are your hobbies?"],
  "b27-09": ["Yasumi no hi wa nani shiteru no?", "What do you do on days off?"],
  "b27-10": ["Saikin hamatteru koto aru?", "Anything you’re really into lately?"],
  "b27-13": ["Sore meccha ii ne!", "That’s great!"],
  "b28-11": ["Kondo gohan ikō yo", "Let’s grab a meal sometime."],
  "b28-12": ["Raishū aiteru hi aru?", "Do you have a free day next week?"],
  "b28-13": ["Doyōbi no yoru wa dō?", "How about Saturday night?"],
  "b28-14": ["Kyō arigatō, mata aō ne!", "Thanks for today. Let’s meet again!"],
  "b29-05": ["Kore wa nani ga haitteru n desu ka?", "What’s in this?"],
  "b29-06": ["Kore dō yatte tabemasu ka?", "How do you eat this?"],
  "b29-10": ["Wasabi ga tsuyoi!", "The wasabi is strong!"],
  "b30-02": ["Dore kurai mae kara yattemasu ka?", "How long have you been running this place?"],
  "b30-03": ["Kazoku no resutoran desu ka?", "Is this your family’s restaurant?"]
};

function turn(actor, prompt, first, second, tip) {
  return { actor, prompt, replies: [first, second], tip };
}

const scenes = [
  {
    id: "lunch", title: "Konbini lunch",
    cues: [
      "You’re buying a boxed lunch. The cashier reaches for it.",
      "The cashier points to the utensils beside the register.",
      "The cashier rings up your lunch and reaches under the counter."
    ],
    turns: [
      turn("Cashier", "rx-02", ["b4-02", "ask them to heat it up"], ["rx-bail-1", "decline the offer"],
        "Listen for atatame (warm up). To say “no thanks,” give a small shake of the head with daijōbu desu."),
      turn("Cashier", "rx-04", ["rx-bail-1", "decline the chopsticks"], ["b1-11", "accept the chopsticks"],
        "Listen for o-hashi (chopsticks). Once the cashier names the item, onegaishimasu means “yes, please.”"),
      turn("Cashier", "rx-01", ["b1-11", "accept a bag"], ["b4-01", "say you don’t need a bag"],
        "Listen for bukuro in rejibukuro. On its own, “bag” is fukuro. Iranai means you don’t need one.")
    ],
    extra: ["b26-07", "Before you pay, ask if they take cards."]
  },
  {
    id: "gift", title: "A gift shop",
    cues: [
      "You want a blue sweater in medium for a friend. The clerk checks the stockroom.",
      "The clerk hands you another sweater that might work.",
      "You decide to buy it. After you pay, the cashier turns back to you."
    ],
    turns: [
      turn("Clerk", "rx-15", ["b26-04", "ask for a slightly larger size"], ["b26-05", "ask about other colors"],
        "Urikire means sold out. Before arimasu ka, try ōkii saizu (a larger size) or hoka no iro (other colors)."),
      turn("Clerk", "b18-01", ["b26-02", "ask the price"], ["b26-11", "ask for gift wrapping"],
        "Ikura asks the price. Here, asking for the sweater purezento-yō ni (as a gift) suggests you’d like it wrapped."),
      turn("Cashier", "rx-05", ["b26-09", "turn down a receipt"], ["b1-11", "accept the receipt"],
        "After reshīto, onegaishimasu accepts the receipt. Daijōbu desu with a small wave declines it.")
    ],
    extra: ["b26-12", "Imagine you’re still undecided. Say you’ll think it over and thank the clerk."]
  },
  {
    id: "dinner", title: "Dinner out",
    cues: [
      "You arrive at the restaurant. Count yourself in the group.",
      "The menus are open. The server takes out a pen.",
      "Dinner is over. Everyone has their wallet out."
    ],
    turns: [
      turn("Host", "rx-12", ["b10-06", "say there are two of you"], ["b10-07", "say there are three of you"],
        "The host uses the polite counter mei. You can answer with futari for two people or san-nin for three."),
      turn("Server", "rx-13", ["b25-03", "ask for a recommendation"], ["b25-06", "point to two dishes and order one of each"],
        "Osusume invites a suggestion. Hitotsu zutsu means one of each, so point as you say kore to kore."),
      turn("Cashier", "rx-14", ["b1-11", "agree to one bill"], ["b25-13", "ask if you can pay separately"],
        "Issho means together. Onegaishimasu accepts one bill. Betsu-betsu asks to pay separately.")
    ],
    extra: ["b25-10", "During dinner, ask the server for some water."]
  },
  {
    id: "counter", title: "At the counter",
    cues: [
      "The chef sets down a small dish. A friend is sitting beside you.",
      "You both taste the wasabi. Your friend reacts first.",
      "The chef hands you tea. You notice a family photo behind the counter."
    ],
    turns: [
      turn("Chef", "b18-01", ["b29-05", "ask what’s in the dish"], ["b29-06", "ask how to eat it"],
        "Nani ga haitteru asks what’s inside. Dō yatte asks how. Start either question by pointing to the dish."),
      turn("Friend", "b29-10", ["b2-04", "sound surprised"], ["b16-06", "agree with your friend"],
        "A rising hontō asks “really?” Tashika ni agrees. These short reactions fit a friend."),
      turn("Chef", "b18-01", ["b30-03", "ask if the restaurant belongs to the chef’s family"], ["b30-02", "ask how long they’ve run it"],
        "Dore kurai mae kara asks how long ago they started. To ask if they run it as a family, try “Go-kazoku de yatteru n desu ka?”")
    ],
    extra: ["b23-04", "As you leave, thank the chef for the meal."]
  },
  {
    id: "friend", title: "Making plans",
    cues: [
      "You’re chatting with a friend about time off. Keep it casual.",
      "Your friend likes your answer. Hand the conversation back.",
      "Your friend has an idea. Help turn it into a plan."
    ],
    turns: [
      turn("Friend", "b27-09", ["b19-06", "say you cook"], ["b19-09", "say you meet up with friends"],
        "Yasumi no hi means days off. Here, tsukuru (make) and au (meet) describe what you usually do."),
      turn("Friend", "b27-13", ["b27-08", "ask about their hobbies"], ["b27-10", "ask if they’re into anything lately"],
        "Shumi means hobby. Hamatteru is casual for being really into something, even if it’s just a new show."),
      turn("Friend", "b28-11", ["b28-12", "ask if they have a free day next week"], ["b28-13", "suggest Saturday night"],
        "Aiteru hi means a free day. To suggest a time, put it before wa dō? (how about …?).")
    ],
    extra: ["b28-14", "Thank your friend for today and suggest meeting again."]
  },
  {
    id: "repair", title: "When you get stuck",
    cues: [
      "You say the line is long. Your friend replies with an unfamiliar phrase.",
      "At dinner, a server gives you two options too quickly.",
      "At a checkout, you’re still looking through your wallet."
    ],
    turns: [
      turn("Friend", "b22-02", ["b24-02", "ask them to repeat what they just said"], ["b24-01", "ask what it means"],
        "Sore na is a casual way to agree. With a friend, use mō ikkai to ask for a repeat or imi to ask what it means."),
      turn("Server", "rx-16", ["b24-12", "ask for simpler Japanese"], ["b24-03", "ask for a slower repeat"],
        "Kantan na nihongo asks for simpler words. Yukkuri asks them to slow down. Listen for atode (later) and issho ni (together)."),
      turn("Cashier", "rx-08", ["b18-08", "ask for a moment"], ["b26-07", "check if they take cards"],
        "Chotto matte kudasai buys you time. Kādo tsukaemasu ka? checks if cards are accepted. To pay by card, say “Kādo de onegaishimasu.”")
    ],
    extra: ["b24-08", "Someone asks about your Japanese. Explain that you’re still learning."]
  }
];

export function makePractice() {
  function line(id) {
    const [romaji, english] = lines[id];
    return { id, romaji, english, src: `../audio/${id}.mp3` };
  }
  const reply = ([id, goal]) => ({ ...line(id), goal });

  return scenes.map(scene => ({
    ...scene, extra: reply(scene.extra),
    turns: scene.turns.map((turn, index) => ({
      ...turn, cue: scene.cues[index], prompt: line(turn.prompt), replies: turn.replies.map(reply)
    }))
  }));
}
