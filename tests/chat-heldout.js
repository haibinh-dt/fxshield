// Chatbot held-out evaluation: the official held-out set for "Ask FXShield", written by the student (Chatbot v2;
// formerly set 2). The earlier set 1 is retired; its questions and results are recorded in docs/build-log.md.
// Not copied into the intent examples (test CH19) and the examples are not tuned to it.
// tests/run.js reports accuracy per intent and overall; a miss does not fail the suite.
// expect: the intents accepted as correct. "openbanking" = intent "consent" in js/chat.js.
module.exports = [
  { group: 'exposure', expect: ['exposure'], q: 'what share of the receivable is protected' },
  { group: 'exposure', expect: ['exposure'], q: 'minh da hedge duoc bao nhieu phan tram' },
  { group: 'gap', expect: ['gap'], q: 'will our dollar account go below zero' },
  { group: 'gap', expect: ['gap'], q: 'ngay nao bi hut usd' },
  { group: 'bridge', expect: ['bridge', 'concept'], q: 'why are we 12 million below budget' },
  { group: 'bridge', expect: ['bridge', 'concept'], q: 'tai sao ket qua thap hon ngan sach' },
  { group: 'exception', expect: ['exception'], q: 'what is LIQUIDITY_SHORTFALL' },
  { group: 'exception', expect: ['exception'], q: 'giai thich MATURITY_MISMATCH' },
  { group: 'options', expect: ['options'], q: 'the buyer delayed payment, what are the choices' },
  { group: 'options', expect: ['options'], q: 'khach cham tra, co phuong an nao' },
  { group: 'openbanking', expect: ['consent'], q: 'are we connected to any bank' },
  { group: 'openbanking', expect: ['consent'], q: 'ngan hang nao dang chia se du lieu' },
  { group: 'glossary', expect: ['glossary', 'concept'], q: 'what does benchmark rate mean' },
  { group: 'glossary', expect: ['glossary', 'concept'], q: 'forward la gi' },
  { group: 'simulated', expect: ['simulated'], q: 'is this a real bank' },
  { group: 'simulated', expect: ['simulated'], q: 'du lieu nay co that khong' },
  { group: 'guardrail', expect: ['guardrail'], q: 'should we lock in the rate today' },
  { group: 'guardrail', expect: ['guardrail'], q: 'co nen mua them forward khong' },
  { group: 'unknown', expect: ['unknown'], q: 'how do I bake bread' }
];
