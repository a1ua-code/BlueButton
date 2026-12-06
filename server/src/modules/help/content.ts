// Help center content (SRS FR-147, FR-148). OWNER: D
// Edit the text here - no other code needs to change. Keep answers short and plain.

export const TOUR_STEPS = [
  {
    title: "1. Find or create a party",
    body: "Browse the party list, search by game or date, or press “Create party” to host your own game night.",
  },
  {
    title: "2. Join",
    body: "Open a party and press Join. If it has a password, ask the host for it. You'll be asked to confirm that you can make it.",
  },
  {
    title: "3. Chat and meet",
    body: "Every party has its own chat room. Agree on the details, share photos, and get a reminder 2 hours before the start.",
  },
  {
    title: "4. Settle costs",
    body: "Paid for the cafe or snacks? Create a settlement in the chat. B&B splits it, shows your bank account, and tracks who has paid.",
  },
];

export const FAQ = [
  {
    category: "Parties",
    items: [
      {
        q: "Do I need an account to look around?",
        a: "No. You can browse parties as a guest. You need an account to join, create, bookmark or chat.",
      },
      {
        q: "What does “Full” or “Closed” mean?",
        a: "Full: every seat is taken. Closed: the host stopped accepting new members. A party opens again automatically if someone leaves a full party.",
      },
      {
        q: "What happens if I don't show up?",
        a: "The host can record a no-show (1 penalty point); leaving less than 12 hours before the game is a late cancellation (0.5 points). At 3 points within 30 days you can't join new parties for 7 days, and each further restriction lasts 3 days longer. Your penalties are private: only you see them, in My profile → Penalties, and My profile → Restriction shows how many days are left.",
      },
      {
        q: "I was marked as a no-show but I was there. What can I do?",
        a: "Open My profile → Penalties and press “I was there — appeal” next to the penalty. An admin checks it; if they accept, the penalty is removed (and any restriction it caused is lifted).",
      },
    ],
  },
  {
    category: "Chat",
    items: [
      {
        q: "Who can read the party chat?",
        a: "Only current members. If you leave or are removed, you lose access right away. Earlier messages stay visible to the people still in the party.",
      },
      {
        q: "Does the chat close after the party?",
        a: "No. The chat stays open, even after the party or if it is cancelled. You can leave it whenever you like.",
      },
      {
        q: "Can I delete a message?",
        a: "Yes, your own messages, within 5 minutes of sending them. Everyone will see “This message was deleted”.",
      },
      {
        q: "How do I stop notifications from one party?",
        a: "Open the chat and press the bell icon to mute it. You will still be notified when someone @mentions you.",
      },
    ],
  },
  {
    category: "Settlements",
    items: [
      {
        q: "Does B&B handle the money?",
        a: "No. B&B only keeps a record. The requester writes their bank account, you transfer the money yourself, then press “I paid”. The requester confirms when the money arrives.",
      },
      {
        q: "How is the amount split?",
        a: "Equally by default, rounded down to whole won. The person who requested it covers the leftover won. The requester can also enter custom amounts.",
      },
      {
        q: "Someone left without paying. What can I do?",
        a: "The settlement stays visible. Open it and choose “Ask an admin for help” next to that person. An admin will contact them and settle it.",
      },
      {
        q: "I left the party but still owe money.",
        a: "Go to “My settlements” on the Help page. You can still see the bank account and mark your share as paid.",
      },
    ],
  },
  {
    category: "Account and safety",
    items: [
      {
        q: "How do I report someone?",
        a: "Use the Report option on the party, the profile or the message. An admin reviews every report.",
      },
      {
        q: "I forgot my password.",
        a: "Use “Forgot password” on the login page. We'll email you a link that works for 1 hour.",
      },
    ],
  },
];

export const RULES = [
  "Be on time. If you can't come, leave the party early so someone else can take the seat.",
  "Be kind in the chat. Harassment leads to a suspension.",
  "Pay your share soon after the party and press “I paid”.",
  "Meet in public places such as board game cafes.",
];
