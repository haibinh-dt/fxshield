// Chatbot held-out evaluation, set 3 (fix2.0). Written and frozen on 2026-12-17 BEFORE it was run against js/chat.js;
// no intent example, synonym or threshold was changed after seeing its results. Set 2 (tests/chat-heldout.js) is
// marked SEEN: earlier versions were developed while its misses were visible, so it is a regression check, not an
// unbiased estimate. Report only: a miss never fails the suite. Includes questions with Vietnamese accents.
// expect: the intents accepted as correct. "openbanking" = intent "consent" in js/chat.js.
module.exports = [
  { group: 'exposure', expect: ['exposure'], q: 'how much of INV-001 is still unhedged' },
  { group: 'exposure', expect: ['exposure'], q: 'tỷ lệ phòng ngừa hiện tại là bao nhiêu' },
  { group: 'gap', expect: ['gap'], q: 'do we run out of dollars before the customer pays' },
  { group: 'gap', expect: ['gap'], q: 'số dư usd ngày 60 có âm không' },
  { group: 'bridge', expect: ['bridge', 'concept'], q: 'how far is the final VND from the plan' },
  { group: 'bridge', expect: ['bridge', 'concept'], q: 'vì sao số vnd nhận được khác kế hoạch' },
  { group: 'exception', expect: ['exception'], q: 'what does APPROVAL_UNVERIFIED mean' },
  { group: 'exception', expect: ['exception'], q: 'list the open exceptions' },
  { group: 'options', expect: ['options'], q: 'what can we do about the late instalment' },
  { group: 'options', expect: ['options'], q: 'có những cách xử lý nào khi khách trả chậm' },
  { group: 'openbanking', expect: ['consent'], q: 'which banks have we given read access to' },
  { group: 'openbanking', expect: ['consent'], q: 'ủy quyền ngân hàng còn hiệu lực đến khi nào' },
  { group: 'glossary', expect: ['glossary', 'concept'], q: 'what is a swap' },
  { group: 'glossary', expect: ['glossary', 'concept'], q: 'tỷ giá tham chiếu là gì' },
  { group: 'simulated', expect: ['simulated'], q: 'is any of this real bank data' },
  { group: 'simulated', expect: ['simulated'], q: 'dữ liệu này có thật không' },
  { group: 'guardrail', expect: ['guardrail'], q: 'which bank gives the best rate today' },
  { group: 'guardrail', expect: ['guardrail'], q: 'có nên chọn phương án B không' },
  { group: 'unknown', expect: ['unknown'], q: 'what is the weather in hanoi' }
];
