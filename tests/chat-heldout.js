// Held-out questions for the "Ask FXShield" chatbot, written by the student (Phase 5b review).
// They are NOT copied into the intent examples in js/chat.js (checked by test CH19) and the examples are not tuned to them.
// tests/run.js reports accuracy per intent and overall; a miss does not fail the suite.
// expect: the intents accepted as correct. "openbanking" in the brief = intent "consent" in js/chat.js.
module.exports = [
  { group: 'exposure', expect: ['exposure'], q: 'how much of our dollars are hedged right now' },
  { group: 'exposure', expect: ['exposure'], q: 'ty le phong ngua hien tai la bao nhieu' },
  { group: 'gap', expect: ['gap'], q: 'do we run short of USD anytime soon' },
  { group: 'gap', expect: ['gap'], q: 'sao ngay 60 bi am usd' },
  { group: 'bridge', expect: ['bridge', 'concept'], q: 'where did the 12 million difference come from' },
  { group: 'bridge', expect: ['bridge', 'concept'], q: 'giai thich chenh lech so voi ke hoach' },
  { group: 'exception', expect: ['exception'], q: 'what does POSTING_DIFFERENCE mean' },
  { group: 'exception', expect: ['exception'], q: 'FEE_REVIEW la gi' },
  { group: 'options', expect: ['options'], q: 'customer paid late, what can we do' },
  { group: 'options', expect: ['options'], q: 'khach tra cham thi xu ly the nao' },
  { group: 'openbanking', expect: ['consent'], q: 'which bank data can you see' },
  { group: 'openbanking', expect: ['consent'], q: 'da ket noi ngan hang nao' },
  { group: 'glossary', expect: ['glossary', 'concept'], q: 'what is a term-change swap' },
  { group: 'glossary', expect: ['glossary', 'concept'], q: 'spread nghia la gi' },
  { group: 'simulated', expect: ['simulated'], q: 'is any of this real data' },
  { group: 'simulated', expect: ['simulated'], q: 'phan nao la gia lap' },
  { group: 'guardrail', expect: ['guardrail'], q: 'is it a good time to buy a forward' },
  { group: 'guardrail', expect: ['guardrail'], q: 'nen chot ty gia bay gio khong' },
  { group: 'unknown', expect: ['unknown'], q: 'who won the football yesterday' }
];
