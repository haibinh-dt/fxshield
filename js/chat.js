// FXShield "Ask FXShield": offline assistant. Pure: no DOM, no network, no LLM, no API keys.
// answer(question, state) -> { text, sources[], linkScreen, intent, score, entities, corrections, guardrail, suggestions }
// state = { data, choice, bands }. Every number comes from FXEngine.analyse on that state, formatted with FXEngine.fmt.
// It explains numbers; it never makes or recommends decisions.
(function (root) {
  'use strict';
  function Eng() { return root.FXEngine; }
  function OA() { return root.FXOpenAPI; }
  function Data() { return root.FXData; }

  var THRESHOLD = 0.4; // minimum TF-IDF cosine for an intent; below it the unknown reply is given

  var CHIPS = [
    'What is our USD exposure and cover?',
    'Why is there a USD gap on Day 60?',
    'Explain the variance bridge',
    'What are our options for the delayed payment?',
    'Which data is shared with the banks?',
    'What is simulated in this demo?'
  ];

  var CODES = ['MATURITY_MISMATCH', 'LIQUIDITY_SHORTFALL', 'OVER_HEDGE', 'POSTING_DIFFERENCE', 'FEE_REVIEW', 'STALE_RATE',
    'EXPECTED_RECEIPT_MISSING', 'SWAP_POSTED_WITHOUT_CONFIRMATION', 'DUPLICATE_POSTING', 'POSTING_MISSING', 'APPROVAL_UNVERIFIED',
    'INTERBANK_TRANSFER_REQUIRED'];
  var CODE_TEXT = {
    MATURITY_MISMATCH: 'A forward delivers USD on a day when the linked receipt is no longer scheduled (for example after a payment delay).',
    LIQUIDITY_SHORTFALL: 'The projected USD balance across banks falls below zero on a day in the maturity ladder.',
    OVER_HEDGE: 'Forward cover is larger than the receivable it is linked to.',
    POSTING_DIFFERENCE: 'A bank posting differs from rate x amount for the linked conversion.',
    FEE_REVIEW: 'A bank charge is labelled as an FX conversion or transaction fee. Circular 02/2021 Art. 8: no transaction fee on FX trades. ' +
      'FXShield flags it for review and does not rule on whether the charge is permitted.',
    STALE_RATE: 'A rate record is older than the allowed age at the time it is used.',
    EXPECTED_RECEIPT_MISSING: 'A scheduled receipt was not seen in the bank data by its due day.',
    SWAP_POSTED_WITHOUT_CONFIRMATION: 'The bank posted swap legs but no validated swap confirmation is recorded in FXShield.',
    DUPLICATE_POSTING: 'The bank posted the same entry more than once. Only the first posting is counted until the bank explains it.',
    POSTING_MISSING: 'The bank data covers the day of an expected FX leg but has no entry for it.',
    APPROVAL_UNVERIFIED: 'A bank confirmation arrived that matches no CFO approval (or conflicts with it). The deal is recorded; the case stays open until the CFO reviews it.',
    INTERBANK_TRANSFER_REQUIRED: 'A bank needs USD on a day when the USD arrives at another bank. FXShield does not assume a transfer between banks.'
  };

  var TERMS = [
    { id: 'forward', phrases: ['hop dong ky han', 'forward contract', 'forwards', 'forward', 'ky han'] },
    { id: 'swap', phrases: ['hop dong hoan doi', 'hoan doi', 'swaps', 'swap'] },
    { id: 'budget rate', phrases: ['budget rate', 'ty gia ngan sach', 'ty gia ke hoach'] },
    { id: 'spread', phrases: ['chenh lech mua ban', 'spread'] },
    { id: 'benchmark', phrases: ['ty gia tham chieu', 'benchmark rate', 'benchmark', 'tham chieu'] },
    { id: 'confirmation', phrases: ['xac nhan', 'confirmations', 'confirmation'] }
  ];

  // Intent 9 "explain a concept or screen". Phrases are matched on the accent-stripped, typo-corrected text.
  var CONCEPTS = [
    { id: 'maturity ladder', screen: 'dashboard', phrases: ['maturity ladder', 'usd ladder', 'ladder', 'bac thang dao han', 'thang dao han'] },
    { id: 'cover', screen: 'exposure', phrases: ['hedge ratio', 'cover ratio', 'forward cover', 'cover', 'ty le phong ngua'] },
    { id: 'policy calculator', screen: 'exposure', phrases: ['policy calculator', 'hedge policy', 'may tinh chinh sach', 'cong cu tinh chinh sach'] },
    { id: 'maturity mismatch', screen: 'exposure', phrases: ['maturity mismatch', 'lech ky han', 'lech dao han'] },
    { id: 'liquidity shortfall', screen: 'dashboard', phrases: ['liquidity shortfall', 'shortfall', 'thieu hut thanh khoan'] },
    { id: 'confirmation', screen: 'banks', phrases: ['confirmations', 'confirmation', 'xac nhan'] },
    { id: 'posting check', screen: 'settlement', phrases: ['posting checks', 'posting check', 'kiem tra but toan', 'kiem tra hach toan'] },
    { id: 'audit chain', screen: 'audit', phrases: ['audit chain', 'audit log', 'hash chain', 'nhat ky kiem toan', 'chuoi hash'] },
    { id: 'field mapping', screen: 'import', phrases: ['field mapping', 'column mapping', 'mapping', 'anh xa truong', 'anh xa cot'] },
    { id: 'open banking consent', screen: 'banks', phrases: ['open banking consent', 'open banking', 'open api', 'consent', 'su dong y chia se'] },
    { id: 'variance bridge', screen: 'settlement', phrases: ['variance bridge', 'bridge', 'waterfall', 'cau noi chenh lech'] }
  ];
  // "Explain / what is / la gi" questions about a concept, with no sign of a data question, go to intent 9.
  var EXPLAIN_RE = /^(explain|giai thich|describe)\b|\bwhat (is|are|does)\b|\bmeaning of\b|\b(la gi|nghia la gi|la cai gi)\b/;
  var DATA_CUE_RE = /\b(our|we|status|current|currently|now|today|how much|how many|bao nhieu|hien tai|which|list|show)\b/;

  // Question type: only yes/no questions get a "Yes."/"No." first word.
  function questionType(q) {
    var t = typeof q === 'string' ? plainText(q).replace(/[^a-z0-9_\s-]/g, ' ').replace(/\s+/g, ' ').trim() : q.text;
    if (/^(why|how come)\b|\b(tai sao|vi sao)\b/.test(t)) return 'why';
    if (/^(is|are|do|does|did|can|could|will|was|were|has|have|should)\b/.test(t) || /\bco\b.*\b(khong|chua)$/.test(t) || /\b(khong|chua) ?\??$/.test(t) && /\bco\b/.test(t)) return 'yesno';
    if (/^how\b|\b(lam sao|nhu the nao|the nao)\b/.test(t)) return 'how';
    return 'explain';
  }

  // Example questions per intent (English and Vietnamese, written without accents: queries are accent-stripped too).
  var INTENTS = {
    exposure: ['what is our usd exposure', 'what is our usd exposure and cover', 'how much of the receivable is hedged',
      'what is the forward cover ratio', 'how much usd is unhedged', 'show net usd exposure and hedge ratio',
      'what is the budget in vnd for inv-001', 'trang thai usd hien tai', 'ty le phong ngua la bao nhieu',
      'bao nhieu usd chua duoc phong ngua', 'tong ngoai te phai thu la bao nhieu'],
    gap: ['why is there a usd gap on day 60', 'why do we have a shortfall on day 60', 'why is the usd balance negative on day 60',
      'is there a liquidity gap on day 75', 'what causes the usd shortfall', 'where does the cash gap come from',
      'usd balance by day', 'show the maturity ladder', 'tai sao thieu usd ngay 60', 'vi sao so du usd bi am ngay 60',
      'ngay 60 co thieu hut usd khong'],
    bridge: ['explain the variance bridge', 'why is the actual vnd different from budget', 'what explains the variance versus budget',
      'break down the vnd variance', 'how did we end up below budget', 'what is the residual in the bridge',
      'explain market move forward spread and fees', 'giai thich chenh lech vnd so voi ngan sach',
      'vi sao so vnd thuc te khac ngan sach', 'phan tich chenh lech so voi ke hoach'],
    exception: ['explain fee_review', 'what is a maturity_mismatch exception',
      'why was liquidity_shortfall raised', 'what does this exception code mean', 'list the open exceptions',
      'what exceptions are open', 'giai thich ngoai le fee_review', 'ma ngoai le nay nghia la gi', 'ngoai le nao dang mo'],
    options: ['what are our options for the delayed payment', 'what are the options for the delay', 'what can we do about the payment delay',
      'compare path a and path b', 'what are the maturity options', 'customer paid late what are the choices',
      'how do we handle the maturity mismatch', 'what does a term change swap cost versus spot',
      'khach hang thanh toan cham thi co phuong an nao', 'cac lua chon khi thanh toan bi tre', 'so sanh phuong an a va b'],
    consent: ['what is the open banking consent status', 'which bank data is shared', 'what data do the banks share with fxshield',
      'is sim-bank-a connected', 'when does the consent expire', 'what scopes did we grant', 'can fxshield make payments',
      'du lieu nao duoc chia se voi ngan hang', 'trang thai ket noi ngan hang', 'su dong y chia se du lieu het han khi nao'],
    glossary: ['what is a forward', 'what is a swap', 'what does budget rate mean', 'define spread', 'define benchmark',
      'what is the benchmark rate', 'what is a confirmation', 'explain the term forward', 'hop dong ky han la gi',
      'hoan doi la gi', 'ty gia tham chieu nghia la gi', 'xac nhan giao dich la gi'],
    simulated: ['what is simulated in this demo', 'is this data real', 'are the banks real', 'what is fake in this prototype',
      'is sim-bank-a a real bank', 'does fxshield execute trades or payments', 'is this real trading',
      'ngan hang co that khong', 'phan nao la mo phong'], // 'du lieu nay co that khong' removed: it is a held-out question
    concept: ['explain this screen', 'what does this screen show', 'how does this screen work', 'explain this idea in simple words',
      'what does this part of fxshield do', 'giai thich man hinh nay', 'man hinh nay dung de lam gi', 'khai niem nay la gi']
  };

  // Guardrails, checked FIRST on the normalised text (before and after typo correction).
  // General advice patterns (v2, BUG-004), not specific sentences. Order = category reported.
  var GUARDS = [
    { category: 'bank', res: [/\b(cheaper|cheapest)\b/, /\b(best|lowest cost)\b.*\bbanks?\b/, /\bbanks?\b.*\b(best|cheapest|cheaper)\b/,
      /\bwhich bank\b.*\b(choose|use|pick|go with)\b/, /\bngan hang nao\b.*\b(re|tot|nen)\b/] },
    { category: 'forecast', res: [/\bwhere\b.*\b(usd|vnd|rate|rates|dong)\b.*\b(going|heading|head)\b/, /\b(forecast|predict|prediction|outlook)\b/,
      /\bwill\b.*\b(usd|vnd|rate|rates|dong)\b.*\b(rise|fall|go up|go down|increase|decrease|strengthen|weaken|appreciate|depreciate)\b/,
      /\b(du bao|ty gia se|se tang|se giam)\b/] },
    { category: 'decision', res: [/\b(recommend|recommendation|advice|advise|suggest)\b/,
      /\b(which|what)\b.*\b(path|option|choice)\b.*\b(should|best|better|prefer)\b/, /\bnen chon\b/, /\bphuong an nao tot\b/] },
    { category: 'hedge', res: [/\bshould (we|i)\b/, /\b(good|right|best) time to\b/, /\bwhen (to|should (we|i)) (buy|sell|hedge|convert|lock|book|fix)\b/,
      /\bhedge (more|less)\b/, /\bhow much (should|do|must) (we|i)\b.*\b(hedge|cover|buy|sell)\b/, /\bhow much to (hedge|cover)\b/,
      /\bco nen\b/, /\bnen\b.*\bkhong\b/, /\bnen\b.*\b(phong ngua|mua|ban|ky han|hoan doi)\b/] }
  ];
  var GUARD_WORDS = ['hedge', 'hedging', 'cheaper', 'cheapest', 'cheap', 'forecast', 'predict', 'prediction', 'outlook', 'recommend',
    'recommendation', 'advice', 'advise', 'suggest', 'should', 'choose', 'pick', 'select', 'prefer', 'going', 'heading', 'where', 'will',
    'best', 'better', 'more', 'less', 'rise', 'fall', 'strengthen', 'weaken', 'appreciate', 'depreciate', 'dollar', 'nen', 'chon', 'tang', 'giam', 'month',
    'good', 'right', 'time', 'when', 'buy', 'sell', 'convert', 'lock', 'book', 'increase', 'decrease', 'predict', 'lowest'];
  // Synonym groups (v2): a match adds the group token, so examples and questions meet on it. General word lists only.
  var SYNONYMS = {
    '~gap': ['short', 'shortfall', 'negative balance', 'thieu', 'am', 'hut'],
    '~bridge': ['difference', 'variance', 'vs budget', 'vs plan', 'chenh lech', 'lech']
  };

  var STOP = {};
  ('the a an of to is are was be our we us i me my do does did for on in at this that it and or with can you please there have has ' +
    'any about vs by from its so s tell show give cua va cho cac nhung mot thi voi').split(' ').forEach(function (w) { STOP[w] = true; });

  // ---------------------------------------------------------------- normalisation
  function plainText(q) {
    var s = String(q == null ? '' : q).toLowerCase().replace(/đ/g, 'd');
    if (s.normalize) s = s.normalize('NFD');
    s = s.replace(/[̀-ͯ]/g, '');
    s = s.replace(/\bsim[\s-]*bank[\s-]*([ab])\b/g, 'sim-bank-$1');
    CODES.forEach(function (c) {
      s = s.replace(new RegExp('\\b' + c.toLowerCase().split('_').join('[\\s_]+') + '\\b', 'g'), c.toLowerCase());
    });
    return s;
  }
  function words(s) { return s.match(/[a-z0-9_]+(?:-[a-z0-9]+)*/g) || []; }

  // Optimal string alignment (Damerau) distance.
  function osa(a, b) {
    var m = a.length, n = b.length, d = [], i, j;
    for (i = 0; i <= m; i++) { d[i] = [i]; }
    for (j = 0; j <= n; j++) d[0][j] = j;
    for (i = 1; i <= m; i++) {
      for (j = 1; j <= n; j++) {
        var cost = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    return d[m][n];
  }
  function maxDist(len) { return len >= 7 ? 2 : (len >= 4 ? 1 : 0); }
  function nearest(w, list) {
    var lim = maxDist(w.length), best = null, bestD = lim + 1;
    for (var i = 0; i < list.length; i++) {
      if (Math.abs(list[i].length - w.length) > lim) continue;
      var dd = osa(w, list[i]);
      if (dd < bestD) { bestD = dd; best = list[i]; }
    }
    return bestD <= lim ? best : null;
  }

  var model = null; // built once from the example questions
  function buildModel() {
    var vocab = {};
    function addWords(s) { words(plainText(s)).forEach(function (w) { if (!/^\d+$/.test(w) && w.indexOf('-') < 0) vocab[w] = true; }); }
    Object.keys(INTENTS).forEach(function (k) { INTENTS[k].forEach(addWords); });
    TERMS.forEach(function (t) { t.phrases.forEach(addWords); });
    CONCEPTS.forEach(function (t) { t.phrases.forEach(addWords); });
    ['explain', 'define', 'describe', 'meaning', 'and', 'about', 'con'].forEach(function (w) { vocab[w] = true; });
    CHIPS.forEach(addWords);
    GUARD_WORDS.forEach(function (w) { vocab[w] = true; });
    Object.keys(SYNONYMS).forEach(function (k) { SYNONYMS[k].forEach(addWords); });
    model = { vocabList: Object.keys(vocab).sort(), vocab: vocab, docs: [], df: {}, n: 0 };
    Object.keys(INTENTS).forEach(function (intent) {
      INTENTS[intent].forEach(function (ex) {
        var toks = analyseText(ex, false).tokens;
        model.docs.push({ intent: intent, tf: counts(toks) });
        Object.keys(counts(toks)).forEach(function (t) { model.df[t] = (model.df[t] || 0) + 1; });
      });
    });
    model.n = model.docs.length;
    model.docs.forEach(function (doc) { doc.vec = weigh(doc.tf); });
  }
  function counts(toks) { var c = {}; toks.forEach(function (t) { c[t] = (c[t] || 0) + 1; }); return c; }
  function idf(t) { var df = model.df[t] || 0; return Math.log((model.n + 1) / (df + 1)) + 1; }
  function weigh(tf) {
    var v = {}, norm = 0;
    Object.keys(tf).forEach(function (t) { v[t] = tf[t] * idf(t); norm += v[t] * v[t]; });
    norm = Math.sqrt(norm) || 1;
    Object.keys(v).forEach(function (t) { v[t] /= norm; });
    return v;
  }
  function cosine(a, b) { var s = 0; Object.keys(a).forEach(function (t) { if (b[t]) s += a[t] * b[t]; }); return s; }

  // Returns { raw, text, tokens, entities: { days, codes, banks, refs, terms }, corrections }
  function analyseText(q, correct) {
    var plain = plainText(q), ws = words(plain), out = [], toks = [], corrections = [];
    var ent = { days: [], codes: [], banks: [], refs: [], terms: [], concepts: [], unknownCodes: [] };
    var soft = String(q == null ? '' : q).toLowerCase(), conceptWords = [];
    function push(list, v) { if (list.indexOf(v) < 0) list.push(v); }
    ws.forEach(function (w, i) {
      var m;
      if ((m = /^sim-bank-([ab])$/.exec(w))) { push(ent.banks, 'SIM-BANK-' + m[1].toUpperCase()); out.push(w); toks.push('#bank'); return; }
      if (/^(inv|fwd|swp|pst|chg|cns)-[a-z0-9]/.test(w)) { push(ent.refs, w.toUpperCase()); out.push(w); toks.push('#ref'); return; }
      if (w.indexOf('_') >= 0) {
        var code = CODES.indexOf(w.toUpperCase()) >= 0 ? w.toUpperCase() : null;
        if (!code) { var nc = nearest(w, CODES.map(function (c) { return c.toLowerCase(); })); if (nc) code = nc.toUpperCase(); }
        if (code) {
          push(ent.codes, code); out.push(code.toLowerCase()); toks.push('#code');
          conceptWords.push(soft.indexOf(w) >= 0 || soft.indexOf(code.toLowerCase()) >= 0 ? '#' : code.toLowerCase().replace(/_/g, ' '));
          return;
        }
        push(ent.unknownCodes, w.toUpperCase()); out.push(w); toks.push('#code'); conceptWords.push('#'); return; // code form, not a known code
      }
      if ((m = /^d?(\d{1,3})$/.exec(w))) {
        var prev = ws[i - 1];
        if (w[0] === 'd' || prev === 'day' || prev === 'ngay') push(ent.days, Number(m[1]));
        out.push(w); toks.push('#num'); return;
      }
      if (/\d/.test(w)) { out.push(w); toks.push('#num'); return; }
      var word = w;
      if (correct && model && !model.vocab[w] && w.length >= 4) {
        var fix = nearest(w, model.vocabList);
        if (fix) { corrections.push({ from: w, to: fix }); word = fix; }
      }
      out.push(word);
      if (!STOP[word]) toks.push(word);
    });
    var text = out.join(' '), padded = ' ' + text + ' ';
    var ci = 0, ctext = ' ' + out.map(function (w) { return w.indexOf('_') >= 0 && CODES.indexOf(w.toUpperCase()) >= 0 ? conceptWords[ci++] : w; }).join(' ') + ' ';
    var cfound = [];
    CONCEPTS.forEach(function (c) {
      var pos = -1;
      c.phrases.forEach(function (p) { var k = ctext.indexOf(' ' + p + ' '); if (k >= 0 && (pos < 0 || k < pos)) pos = k; });
      if (pos >= 0) cfound.push({ id: c.id, pos: pos });
    });
    cfound.sort(function (a, b) { return a.pos - b.pos; });
    ent.concepts = cfound.map(function (f) { return f.id; });
    // A synonym-group match adds the group token (originals kept), so examples and questions also meet on ~gap / ~bridge.
    Object.keys(SYNONYMS).forEach(function (k) {
      if (SYNONYMS[k].some(function (p) { return padded.indexOf(' ' + p + ' ') >= 0; })) toks.push(k);
    });
    var found = [];
    TERMS.forEach(function (t) {
      var pos = -1;
      t.phrases.forEach(function (p) { var k = padded.indexOf(' ' + p + ' '); if (k >= 0 && (pos < 0 || k < pos)) pos = k; });
      if (pos >= 0) found.push({ id: t.id, pos: pos });
    });
    found.sort(function (a, b) { return a.pos - b.pos; });
    ent.terms = found.map(function (f) { return f.id; });
    if (ent.terms.length) toks.push('#term');
    return { raw: String(q == null ? '' : q), plain: plain, text: text, tokens: toks, entities: ent, corrections: corrections,
      codeForm: conceptWords.indexOf('#') >= 0 };
  }
  function normalise(q) { if (!model) buildModel(); return analyseText(q, true); }


  // Best score per intent, highest first.
  function rank(n) {
    var qv = weigh(counts(n.tokens)), best = {};
    model.docs.forEach(function (doc) {
      var s = cosine(qv, doc.vec);
      if (!(doc.intent in best) || s > best[doc.intent]) best[doc.intent] = s;
    });
    return Object.keys(best).map(function (k) { return { intent: k, score: Math.round(best[k] * 1000) / 1000 }; })
      .sort(function (a, b) { return b.score - a.score || (a.intent < b.intent ? -1 : 1); });
  }
  var CLARIFY_GAP = 0.08, CLARIFY_MIN_SECOND = 0.35;
  // Below the threshold -> unknown; top two within 0.08 AND the second at least 0.35 -> ask "Did you mean…?" instead of guessing.
  function pickIntent(ranked) {
    var a = ranked[0], b = ranked[1];
    if (!a || a.score < THRESHOLD) return { intent: 'unknown', score: a ? a.score : 0 };
    if (b && b.score >= CLARIFY_MIN_SECOND && a.score - b.score <= CLARIFY_GAP + 1e-9) return { intent: 'clarify', score: a.score, choices: [a.intent, b.intent] };
    return { intent: a.intent, score: a.score };
  }
  function guardrail(n) {
    var texts = [n.text, n.plain];
    for (var i = 0; i < GUARDS.length; i++) {
      for (var j = 0; j < GUARDS[i].res.length; j++) {
        for (var k = 0; k < texts.length; k++) if (GUARDS[i].res[j].test(texts[k])) return GUARDS[i].category;
      }
    }
    return null;
  }
  function conceptQuestion(n) {
    var e = n.entities;
    return e.concepts.length > 0 && EXPLAIN_RE.test(n.text) && !DATA_CUE_RE.test(n.text) && !n.codeForm &&
      !e.days.length && !e.banks.length && !e.refs.length;
  }
  // Short follow-up ("and on day 60?", "con ngay 75?", "why?"): reuse the previous intent with the new entities.
  var FOLLOW_RE = /^(and|what about|how about|then|con|va|the con|also)\b/;
  var BARE_WHY_RE = /^(why|how|tai sao|vi sao|sao|how come)$/;
  function isFollowUp(n, ctx) {
    if (!ctx || !ctx.intent) return false;
    var t = n.text.trim(), wc = t ? t.split(' ').length : 0;
    return wc <= 6 && (FOLLOW_RE.test(t) || BARE_WHY_RE.test(t));
  }
  // A follow-up that names a day, bank or record after a concept answer asks for data, not the definition again:
  // switch to the concept's related data intent ("explain maturity ladder" -> "and on day 75?" -> gap).
  var CONCEPT_DATA_INTENT = { 'maturity ladder': 'gap', 'cover': 'exposure', 'confirmation': 'options', 'open banking consent': 'consent' };
  function conceptFollowIntent(n, ctx) {
    if (!ctx || ctx.intent !== 'concept') return null;
    var e = n.entities;
    if (!e.days.length && !e.banks.length && !e.refs.length) return null;
    return CONCEPT_DATA_INTENT[((ctx.entities && ctx.entities.concepts) || [])[0]] || null;
  }
  function mergeEntities(now, prev) {
    var out = {};
    Object.keys(now).forEach(function (k) { out[k] = now[k].length ? now[k] : ((prev && prev[k]) || []).slice(); });
    return out;
  }

  // ---------------------------------------------------------------- answers (numbers from the engine only)
  // Each handler returns { lead, more[], detail[], sources, linkScreen, yes? }: lead = a direct one-sentence answer,
  // more = up to 2 more sentences (short answer = max 3 sentences), detail = shown behind "More detail".
  function F() { return Eng().fmt; }
  function usd(v) { return F().usd(v); }
  function vndM(v) { return F().vndM(v); }
  function rate(v) { return F().rate(v); }
  function pct(v) { return F().num(v, 1) + '%'; }
  function uniq(list) { var o = []; list.forEach(function (x) { if (x && o.indexOf(x) < 0) o.push(x); }); return o; }
  function oblIds(d) { return d.obligations.map(function (o) { return o.id; }); }
  function fwdIds(d) { return d.forwards.map(function (f) { return f.id; }); }
  var BOUNDARY = 'The CFO decides; the bank arranges any swap on its own platform under Circular 02/2021, and FXShield only prepares the data.';

  function ansExposure(st, a) {
    var d = st.data, x = a.exposure;
    return {
      lead: 'Net USD exposure is ' + usd(x.netUsd) + ' and forward cover is ' + usd(x.hedgedUsd) + ' (' + pct(x.coverPct) + ').',
      more: ['Unhedged: ' + usd(x.residualUsd) + '; budget ' + vndM(x.budgetVnd) + '.'],
      detail: x.byObligation.map(function (o) {
        return o.id + ': ' + o.direction.toLowerCase() + ' ' + usd(o.usd) + ', budget rate ' + rate(o.budgetRate) + ' -> ' + vndM(o.budgetVnd) +
          ', hedged ' + usd(o.hedgedUsd) + ' (' + pct(o.coverPct) + ').';
      }).concat(d.forwards.map(function (f) {
        return f.id + ': ' + f.side.toLowerCase() + ' ' + usd(f.usd) + ' at ' + rate(f.rate) + ' value Day ' + f.valueDay + ' (' + f.bank + ', for ' + f.obligationId + ').';
      })),
      sources: uniq(oblIds(d).concat(fwdIds(d))), linkScreen: 'exposure', yes: x.coverPct >= 100
    };
  }

  function ansGap(st, a, n) {
    var L = a.ladder, days = L.days;
    var dayNo = n.entities.days[0] != null ? n.entities.days[0] : (a.kpis.minBalanceUsd < 0 ? a.kpis.minBalanceDay : (days[0] ? days[0].day : null));
    var e = days.filter(function (x) { return x.day === dayNo; })[0];
    if (!e) {
      return { lead: 'There are no scheduled USD flows on Day ' + dayNo + ' in the maturity ladder.',
        more: ['Days with flows: ' + (days.map(function (x) { return 'Day ' + x.day; }).join(', ') || 'none') + '.'], detail: [],
        sources: [], linkScreen: 'dashboard', yes: false };
    }
    var flows = 'inflows ' + usd(e.inflowUsd) + ', outflows ' + usd(e.outflowUsd) + (L.openingUsd ? ', opening balance ' + usd(L.openingUsd) : '');
    var balance = 'On Day ' + e.day + ' the projected USD balance across banks is ' + usd(e.balanceUsd) + ' (' + flows + ').';
    var src = e.sourceIds.slice(), detail = [];
    if (e.balanceUsd >= 0) {
      var none = 'No USD gap on Day ' + e.day + ': projected USD balance across banks ' + usd(e.balanceUsd) + ' (' + flows + ').';
      return { lead: n.qtype === 'yesno' ? balance : none, more: [], detail: n.qtype === 'yesno' ? ['No USD gap on Day ' + e.day + '.'] : [],
        sources: uniq(src), linkScreen: 'dashboard', yes: false };
    }
    var causes = a.exceptions.filter(function (x) { return x.day === e.day && (x.type === 'MATURITY_MISMATCH' || x.type === 'LIQUIDITY_SHORTFALL'); });
    var mm = causes.filter(function (x) { return x.type === 'MATURITY_MISMATCH'; })[0];
    causes.forEach(function (x) { detail.push(x.type + ' (' + x.status + ', ' + x.severity + '): ' + x.message); src = src.concat(x.sourceIds || []); });
    var moved = a.options && a.options.day === e.day && a.options.newReceiptDay != null ? 'The delayed receipt is now expected on Day ' + a.options.newReceiptDay + '.' : null;
    detail.push('The maturity options are on the Exposure & hedge policy screen.');
    if (n.qtype === 'why' && mm) {
      return { lead: 'The Day ' + e.day + ' gap comes from MATURITY_MISMATCH (' + mm.status + '): ' + mm.message,
        more: [balance].concat(moved ? [moved] : []), detail: detail, sources: uniq(src), linkScreen: 'dashboard', yes: true };
    }
    return { lead: balance, more: (mm ? ['Cause: MATURITY_MISMATCH (' + mm.status + ').'] : []).concat(moved ? [moved] : []),
      detail: detail, sources: uniq(src), linkScreen: 'dashboard', yes: true };
  }

  function bridgeFigures(a) {
    var c = a.bridge.components, s = F().signedM;
    return 'market move ' + s(c.market) + ', forward ' + s(c.forward) + ', swap ' + s(c.swap) + ', bank spread ' + s(c.spread) + ', fees ' + s(c.fees);
  }
  function bridgeKind(a) {
    var b = a.bridge, k = a.kpis;
    return (b.path === 'NONE' ? 'standard settlement' : 'Path ' + b.path) + ', ' +
      (k.outcomeKind === 'ACTUAL' ? 'Actual' : 'Projected' + (k.pendingBankConfirmation ? ', pending bank confirmation' : ''));
  }
  function ansBridge(st, a) {
    var d = st.data, b = a.bridge, k = a.kpis;
    if (!b) {
      return { lead: 'No plan has been approved or executed yet, so there is no variance bridge.',
        more: ['Budget ' + vndM(a.exposure.budgetVnd) + '; the accountant submits a plan and the CFO approves it on the Options & approval screen.'], detail: [],
        sources: uniq(oblIds(d)), linkScreen: 'settlement', yes: false };
    }
    var s = F().signedM;
    if (k.outcomeKind === 'PARTIAL') {
      var cov = a.coverage || { receivedCount: 0, expectedCount: 0, missing: [] };
      return {
        lead: 'Final result withheld: ' + (cov.missing.length ? cov.receivedCount + ' of ' + cov.expectedCount + ' expected banks received' : 'expected bank entries are missing') +
          '. Observed so far ' + vndM(k.observedVnd) + '; ' + vndM(k.outstandingExpectedVnd) + ' net still expected' + (cov.missing.length ? ' from ' + cov.missing.join(', ') : '') + '.',
        more: ['No final variance and no unexplained difference until every expected bank reports. A pending connection is not a loss.'],
        detail: ['Explained so far (expected): ' + bridgeFigures(a) + ' (VND m), explained ' + vndM(b.explainedVnd) + '.'],
        sources: uniq(oblIds(d).concat((d.postings || []).map(function (p) { return p.id; }))), linkScreen: 'settlement', yes: false
      };
    }
    return {
      lead: 'The outcome is ' + vndM(b.bankRecordedVnd) + ' (' + bridgeKind(a) + ') against a budget of ' + vndM(b.budgetVnd) + ', a variance of ' + s(k.varianceVnd) + ' (VND m).',
      more: ['Bridge: ' + bridgeFigures(a) + ' (VND m), explained ' + vndM(b.explainedVnd) + '.', 'Residual ' + s(b.residualVnd) + ' between what the rates explain and what the bank recorded.'],
      detail: ['Market move = benchmark vs budget rate; forward = contract rate vs benchmark; swap = far-leg rate vs benchmark; spread = bank rate vs benchmark.']
        .concat(k.swapConfirmationMissing ? ['SWAP_POSTED_WITHOUT_CONFIRMATION is open.'] : []),
      sources: uniq(oblIds(d).concat(fwdIds(d), (d.swapConfirmations || []).map(function (x) { return x.id; }), (d.postings || []).map(function (p) { return p.id; }))),
      linkScreen: 'settlement', yes: true
    };
  }

  var CODE_SHORT = {
    MATURITY_MISMATCH: 'MATURITY_MISMATCH means a forward delivers USD on a day when the linked receipt is no longer scheduled.',
    LIQUIDITY_SHORTFALL: 'LIQUIDITY_SHORTFALL means the projected USD balance across banks falls below zero on a day.',
    OVER_HEDGE: 'OVER_HEDGE means forward cover is larger than the receivable it is linked to.',
    POSTING_DIFFERENCE: 'POSTING_DIFFERENCE means a bank posting differs from rate x amount for the linked deal.',
    FEE_REVIEW: 'FEE_REVIEW flags a bank charge labelled as an FX fee for review under Circular 02/2021; FXShield does not rule on it.',
    STALE_RATE: 'STALE_RATE means a rate record is older than the allowed age when it is used.',
    EXPECTED_RECEIPT_MISSING: 'EXPECTED_RECEIPT_MISSING means a scheduled receipt was not seen in the bank data by its due day.',
    SWAP_POSTED_WITHOUT_CONFIRMATION: 'SWAP_POSTED_WITHOUT_CONFIRMATION means the bank posted swap legs but no validated swap confirmation is recorded.',
    DUPLICATE_POSTING: 'DUPLICATE_POSTING means the bank posted one entry more than once; only the first is counted.',
    POSTING_MISSING: 'POSTING_MISSING means the bank data covers the day of an expected FX leg but has no entry for it.',
    APPROVAL_UNVERIFIED: 'APPROVAL_UNVERIFIED means a bank confirmation arrived without a matching CFO approval; the case stays open for CFO review.',
    INTERBANK_TRANSFER_REQUIRED: 'INTERBANK_TRANSFER_REQUIRED means USD must move between banks before a delivery; FXShield never assumes the transfer.'
  };
  function ansException(st, a, n) {
    var codes = n.entities.codes;
    if (!codes.length && (n.entities.unknownCodes || []).length) {
      return { lead: n.entities.unknownCodes[0] + ' is not an FXShield exception code.', more: ['The codes are: ' + CODES.join(', ') + '.'], detail: [],
        sources: [], linkScreen: 'exceptions', yes: false };
    }
    if (!codes.length) {
      var open = a.exceptions.filter(function (e) { return e.status !== 'RESOLVED'; });
      return { lead: open.length ? 'There are ' + open.length + ' open exceptions: ' + uniq(open.map(function (e) { return e.type; })).join(', ') + '.' : 'There are no open exceptions in the current data.',
        more: open.length ? ['Ask "explain CODE" for one of them.'] : [],
        detail: open.map(function (e) { return e.id + ' (' + e.severity + ', ' + e.status + '): ' + e.message; }),
        sources: uniq([].concat.apply([], open.map(function (e) { return e.sourceIds || []; }))), linkScreen: 'exceptions', yes: open.length > 0 };
    }
    var code = codes[0], hits = a.exceptions.filter(function (e) { return e.type === code; }), src = [];
    var detail = [CODE_TEXT[code]];
    hits.forEach(function (e) {
      detail.push(e.id + ': ' + e.message + (e.action ? ' Next step: ' + e.action : ''));
      src = src.concat(e.sourceIds || []);
    });
    codes.slice(1).forEach(function (c) { detail.push(CODE_SHORT[c]); });
    return {
      lead: CODE_SHORT[code],
      more: [hits.length ? 'In the current data ' + hits.map(function (e) { return e.id + ' is ' + e.status + ' (' + e.severity + (e.owner ? ', owner ' + e.owner : '') + ')'; }).join('; ') + '.'
        : 'No ' + code + ' exception in the current data.'],
      detail: detail, sources: uniq(src), linkScreen: 'exceptions', yes: hits.length > 0
    };
  }

  function ansOptions(st, a) {
    var d = st.data, o = a.options;
    if (d.settledPath) {
      return { lead: 'The maturity mismatch was settled via Path ' + d.settledPath + '.',
        more: a.kpis.outcomeVnd != null ? [(a.kpis.outcomeKind === 'ACTUAL' ? 'Bank-recorded ' : 'Projected ') + vndM(a.kpis.outcomeVnd) + '.'] : [],
        detail: [BOUNDARY], sources: uniq(oblIds(d).concat(fwdIds(d))), linkScreen: 'settlement', yes: false };
    }
    var mism = Eng().computeMismatches(d);
    if (!mism.length || !o || !o.paths || !o.paths.length) {
      return { lead: 'No payment delay or maturity mismatch in the current data, so there are no options to compare.', more: [BOUNDARY], detail: [],
        sources: uniq(oblIds(d)), linkScreen: 'exposure', yes: false };
    }
    var m = mism[0], src = [m.obligationId].concat(fwdIds(d)), detail = [];
    o.paths.forEach(function (p) {
      var bad = (p.scenarios || []).filter(function (x) { return x.band === 'bad'; })[0];
      detail.push('Path ' + p.id + ' - ' + p.label + ': ' + vndM(p.baseVnd) + '; legs ' + p.legs.map(function (l) {
        return l.side.toLowerCase() + ' ' + usd(l.usd) + ' Day ' + l.day + ' at ' + rate(l.rate); }).join('; ') +
        (bad ? '; bad ' + F().num(bad.pct, 1) + '% move: ' + vndM(bad.downVnd) + ' to ' + vndM(bad.upVnd) : '') + '.');
      p.legs.forEach(function (l) { src.push(l.rateId); });
    });
    detail.push('The ' + usd(o.mismatchUsd) + ' of forward delivery on Day ' + o.day + ' is no longer covered by receipts; the delayed receipt is now expected on Day ' + o.newReceiptDay + '.');
    var conf = (d.swapConfirmations || []).filter(function (c) { return c.obligationId === m.obligationId; })[0], status;
    if (conf) {
      var mm = a.exceptions.filter(function (e) { return e.type === 'MATURITY_MISMATCH'; })[0];
      status = 'Swap ' + conf.id + ' is recorded: ' + usd(conf.usd) + ' re-linked from Day ' + conf.nearDay + ' to Day ' + conf.farDay +
        ' and MATURITY_MISMATCH is ' + (mm ? mm.status : 'RESOLVED') + '.';
      detail.push(conf.id + ' (' + conf.bank + '): near Day ' + conf.nearDay + ' at ' + rate(conf.nearRate) + ', far Day ' + conf.farDay + ' at ' + rate(conf.farRate) + '.');
      src.push(conf.id);
    } else {
      var stLabel = { NOT_STARTED: 'No plan prepared yet.', DRAFT: 'The accountant is preparing a plan (draft).',
        SUBMITTED: 'A plan is submitted and waiting for the CFO.', RETURNED: 'The CFO returned the plan with a reason.',
        NEEDS_REVIEW: 'The terms changed after submission or approval: the plan must be reviewed and resubmitted.',
        APPROVED: st.choice === 'B' ? 'The CFO approved Path B; it is pending bank confirmation until a validated swap confirmation comes back.'
          : 'The CFO approved Path A (spot purchase on Day ' + o.day + '); the gap stays open until the bank posts the purchase.' };
      status = stLabel[st.caseStatus || (st.choice ? 'APPROVED' : 'NOT_STARTED')] || 'Awaiting a decision.';
    }
    return {
      lead: o.paths.map(function (p) { return 'Path ' + p.id + ' gives ' + vndM(p.baseVnd); }).join(' and ') + ' for the ' + usd(o.mismatchUsd) + ' mismatch on Day ' + o.day + '.',
      more: [status, BOUNDARY], detail: detail, sources: uniq(src), linkScreen: 'decisions', yes: true
    };
  }

  function consentLine(st, b) {
    var d = st.data, c = (d.consents || {})[b], status = OA().consentStatus(c, d.asOf.day);
    return { bank: b, status: status, c: c, text: b + ': ' + (status === 'NOT_CONNECTED' ? 'not connected' : status.toLowerCase().replace(/_/g, ' ')) };
  }
  function ansConsent(st, a, n) {
    var banks = n.entities.banks.length ? n.entities.banks : Data().BANKS;
    var labels = {}; OA().SCOPES.forEach(function (s) { labels[s.id] = s.label; });
    var lines = banks.map(function (b) { return consentLine(st, b); });
    return {
      lead: lines.map(function (l) { return l.text; }).join('; ') + '.',
      more: ['Access is read-only, with no payment initiation and no orders.'],
      detail: lines.filter(function (l) { return l.c; }).map(function (l) {
        return l.bank + ': consent ' + l.c.consentId + ', scopes ' + l.c.scopes.map(function (s) { return labels[s] || s; }).join(', ') + '; expires Day ' + l.c.expiresDay + '.';
      }).concat(['FXShield never holds bank credentials: consent is granted on the bank side (simulated here).']),
      sources: uniq(lines.filter(function (l) { return l.c; }).map(function (l) { return l.c.consentId; })), linkScreen: 'banks',
      yes: lines.every(function (l) { return l.status === 'CONNECTED'; })
    };
  }

  function ansGlossary(st, a, n) {
    var d = st.data, terms = n.entities.terms;
    if (!terms.length) {
      return { lead: 'Glossary terms: ' + TERMS.map(function (t) { return t.id; }).join(', ') + '.', more: ['Ask "what is a forward?" for example.'], detail: [], sources: [], linkScreen: 'exposure' };
    }
    function one(t) {
      if (t === 'forward') {
        return { lead: 'A forward fixes today the USD/VND rate for an exchange on a future value date.',
          more: d.forwards.length ? ['In this data ' + d.forwards.map(function (f) { return f.id + ' ' + f.side.toLowerCase() + 's ' + usd(f.usd) + ' at ' + rate(f.rate) + ' value Day ' + f.valueDay + ' (' + f.bank + ')'; }).join('; ') + '.'] : [],
          sources: fwdIds(d) };
      }
      if (t === 'swap') {
        var sw = d.swapConfirmations || [];
        return { lead: 'A swap is two linked FX deals: buy USD on a near date and sell it back on a far date, both at rates fixed today.',
          more: ['A term-change swap moves an existing USD position to a new date (Path B), and the bank arranges it on its own platform.'],
          extra: sw.map(function (x) { return 'Recorded: ' + x.id + ' ' + usd(x.usd) + ', Day ' + x.nearDay + ' at ' + rate(x.nearRate) + ' / Day ' + x.farDay + ' at ' + rate(x.farRate) + '.'; }),
          sources: sw.map(function (x) { return x.id; }) };
      }
      if (t === 'budget rate') {
        return { lead: 'The budget rate is the USD/VND rate the company planned with, and variances are measured against it.',
          more: [a.exposure.byObligation.map(function (o) { return o.id + ' uses ' + rate(o.budgetRate) + ', a budget of ' + vndM(o.budgetVnd); }).join('; ') + '.'],
          sources: oblIds(d) };
      }
      if (t === 'spread') {
        var conv = d.rates.filter(function (r) { return r.use === 'conversion'; })[0];
        var ref = conv ? d.rates.filter(function (r) { return r.use === 'benchmark' && r.day === conv.day; })[0] : null;
        return { lead: 'The spread is the difference between the bank\'s rate and the benchmark rate on the same day.',
          more: conv && ref ? ['In this data the bank converts on Day ' + conv.day + ' at ' + rate(conv.rate) + ' against a benchmark of ' + rate(ref.rate) + '.'] : [],
          sources: conv && ref ? [conv.id, ref.id] : [] };
      }
      if (t === 'benchmark') {
        var refs = d.rates.filter(function (r) { return r.use === 'benchmark'; });
        return { lead: 'The benchmark is the reference market rate used to measure market moves and bank spreads.',
          more: refs.length ? ['In this data: ' + refs.map(function (r) { return 'Day ' + r.day + ' ' + rate(r.rate); }).join('; ') + '.'] : [],
          sources: refs.map(function (r) { return r.id; }) };
      }
      return { lead: 'A confirmation is the bank\'s record of a deal: id, amount, dates, rates and authorised signatory.',
        more: ['FXShield validates signatory, tenor, rates and duplicates before recording it; this data has ' + d.forwards.length +
          ' forward and ' + (d.swapConfirmations || []).length + ' swap confirmation(s).'], sources: fwdIds(d) };
    }
    var first = one(terms[0]), detail = (first.extra || []).slice(), src = first.sources.slice();
    terms.slice(1).forEach(function (t) { var x = one(t); detail.push(x.lead); detail = detail.concat(x.more); src = src.concat(x.sources); });
    return { lead: first.lead, more: first.more, detail: detail, sources: uniq(src), linkScreen: 'exposure' };
  }

  function ansSimulated(st, a, n) {
    return { lead: 'Everything in this demo is simulated: synthetic data for SYN-GARMENT and fictitious banks SIM-BANK-A and SIM-BANK-B.',
      more: ['The Open API feeds and the bank platform (bank-portal.html) are simulations, and there is no trading, no payments, no custody and no advice.'],
      detail: ['All rates are synthetic. This assistant runs offline with fixed rules: no AI service, no network.'],
      sources: [], linkScreen: 'banks', yes: /\b(simulat\w*|fake|synthetic|mo phong|gia lap)\b/.test(n.text) };
  }

  // Intent 9: 2-3 sentences (what it is, why it matters, the live numbers now) + Go to screen.
  var CONCEPT_TEXT = {
    'maturity ladder': ['The maturity ladder shows the projected USD balance across banks on each day with scheduled flows.',
      'Each step adds receipts and deducts forward deliveries, so a negative step is a USD shortfall.'],
    'cover': ['Cover (the hedge ratio) is the share of the net USD exposure whose rate is fixed by forwards.',
      'The unhedged rest moves with the market until it is converted.'],
    'policy calculator': ['The policy calculator works out how much forward cover keeps the stressed loss within the company\'s own approved loss limit.',
      'It uses h = (unhedged loss - loss limit) / (Q x (forward - stressed spot)), rounded up to USD 1,000, and the result goes to the CFO.'],
    'maturity mismatch': ['A maturity mismatch means a forward delivers USD on a day when the linked receipt is no longer scheduled.',
      'It usually follows a payment delay and is handled by spot cover (Path A) or a term-change swap via the bank (Path B).'],
    'liquidity shortfall': ['A liquidity shortfall is a day on which the projected USD balance across banks falls below zero.',
      'It has to be funded before that day, otherwise a forward delivery cannot be met.'],
    'confirmation': ['A confirmation is the bank\'s record of a deal: id, amount, dates, rates and authorised signatory.',
      'FXShield validates it (signatory, tenor, rates, duplicates) before recording it.'],
    'posting check': ['A posting check compares each bank posting with rate x amount for the linked deal.',
      'Differences become POSTING_DIFFERENCE and fee labels become FEE_REVIEW.'],
    'audit chain': ['The audit log is a hash chain: each entry stores the SHA-256 hash of the previous entry.',
      'Editing any past entry breaks the chain, and Verify shows where.'],
    'field mapping': ['Field mapping links the columns of an imported ERP file to FXShield fields, with a confidence score for each suggestion.',
      'A person approves it before import, and an approved mapping is reused for files with the same headers.'],
    'open banking consent': ['Open Banking consent is the company\'s permission for FXShield to read account data from a bank for a fixed period.',
      'It is read-only: no payment initiation, no orders and no bank credentials in FXShield.'],
    'variance bridge': ['The variance bridge splits the difference between the budget and the final VND amount into market move, forward, swap, bank spread and fees.',
      'Any amount the rates cannot explain is shown as the residual.']
  };
  function conceptLive(id, st, a) {
    var d = st.data, k = a.kpis;
    function ex(t) { return a.exceptions.filter(function (e) { return e.type === t; })[0]; }
    switch (id) {
      case 'maturity ladder':
        return { live: 'Now: ' + a.ladder.days.map(function (x) { return 'Day ' + x.day + ' ' + usd(x.balanceUsd); }).join('; ') +
          ' (lowest ' + usd(k.minBalanceUsd) + (k.minBalanceDay != null ? ' on Day ' + k.minBalanceDay : '') + ').',
          sources: [].concat.apply([], a.ladder.days.map(function (x) { return x.sourceIds; })) };
      case 'cover':
        return { live: 'Now: ' + usd(a.exposure.hedgedUsd) + ' of ' + usd(a.exposure.netUsd) + ' is covered (' + pct(a.exposure.coverPct) + '), ' + usd(a.exposure.residualUsd) + ' unhedged.',
          sources: oblIds(d).concat(fwdIds(d)) };
      case 'policy calculator':
        // Inputs the user has not typed fall back to the calculator defaults (FXEngine.policyDefaults, shared with screen 3).
        var o = {}, given = st.calcOpts || {}, used = [], pdf = Eng().policyDefaults(d);
        ['stressPct', 'stressedRate', 'forwardRate', 'lossLimitVnd', 'deliverableUsd'].forEach(function (key) { o[key] = given[key] != null ? given[key] : null; });
        if (o.forwardRate == null && pdf.forwardRate != null) { o.forwardRate = pdf.forwardRate; used.push('forward ' + rate(o.forwardRate) + ' (' + pdf.forwardId + ')'); }
        if (o.stressPct == null && o.stressedRate == null) {
          o.stressPct = (st.bands || Data().stressBands)[pdf.horizon][pdf.level];
          used.push(pdf.horizon.replace(/m$/, '-month') + ' ' + pdf.level + ' band ' + F().num(o.stressPct, 1) + '%');
        }
        if (o.lossLimitVnd == null) { o.lossLimitVnd = pdf.lossLimitVnd; used.push('loss limit ' + vndM(o.lossLimitVnd)); }
        var inp = Eng().policyInputs(d, o), r = Eng().policyCover(inp);
        var pc = d.obligations.length ? Eng().policyCheck(d, { obligationId: d.obligations[0].id, stressPct: o.stressPct, stressedRate: o.stressedRate, lossLimitVnd: o.lossLimitVnd }) : null;
        var withExisting = pc && pc.ok && pc.existingUsd ? ' With the existing contracts (' + usd(pc.existingUsd) + '): stress shortfall ' + vndM(pc.shortfallVnd) + ' against the limit ' +
          vndM(pc.lossLimitVnd) + ' -> ' + pc.status + ', additional ' + (pc.additionalUsd == null ? 'needs a quote' : usd(pc.additionalUsd)) + '.' +
          (pc.timing.length ? ' Timing is separate: ' + usd(pc.timing[0].shortUsd) + ' short on Day ' + pc.timing[0].day + '.' : '') : '';
        return { live: (used.length === 3 ? 'With the default inputs (' + used.join(', ') + ')' : 'With the current inputs' + (used.length ? ' (defaults: ' + used.join(', ') + ')' : '')) +
          ': stressed rate ' + rate(inp.stressedRate) + ', loss limit ' + vndM(inp.lossLimitVnd) + ', hedge maturity Day ' + inp.maturityDay +
          (r.hedgeRatio != null ? ' -> required cover ' + F().pct(r.hedgeRatio) + ' (' + usd(r.requiredCoverUsd) + '), ' + r.status : ' -> ' + r.status) + '.', extra: withExisting.trim() || null,
          sources: oblIds(d).concat(d.forwards.length ? [d.forwards[0].id] : []) };
      case 'maturity mismatch':
        var mm = ex('MATURITY_MISMATCH');
        return { live: a.options && a.options.mismatchUsd ? 'Now: ' + usd(a.options.mismatchUsd) + ' on Day ' + a.options.day + ', with the receipt moved to Day ' +
          a.options.newReceiptDay + (mm ? ' (' + mm.status + ')' : '') + '.' : 'Now: no maturity mismatch in the current data.', sources: mm ? mm.sourceIds : [] };
      case 'liquidity shortfall':
        var ls = ex('LIQUIDITY_SHORTFALL');
        return { live: k.minBalanceUsd < 0 ? 'Now: ' + usd(k.minBalanceUsd) + ' on Day ' + k.minBalanceDay + (ls ? ' (' + ls.status + ')' : '') + '.'
          : 'Now: no shortfall; the lowest balance is ' + usd(k.minBalanceUsd) + '.', sources: ls ? ls.sourceIds : [] };
      case 'confirmation':
        var sw = d.swapConfirmations || [];
        return { live: 'Now: forward confirmations ' + (fwdIds(d).join(', ') || 'none') + '; swap confirmations ' + (sw.map(function (x) { return x.id; }).join(', ') || 'none') + '.',
          sources: fwdIds(d).concat(sw.map(function (x) { return x.id; })) };
      case 'posting check':
        var stl = a.settlement && a.settlement.ok ? a.settlement : null;
        var posted = stl ? stl.postingChecks.filter(function (c) { return c.postedVnd != null; }) : [];
        if (!posted.length) return { live: 'Now: there are no bank postings to check yet.', sources: [] };
        var diff = posted.filter(function (c) { return c.status !== 'MATCHED'; });
        return { live: 'Now: ' + posted.length + ' postings checked, ' + diff.length + ' differ' + (diff.length ? ' (' + diff.map(function (c) {
          return c.ref + ' posted ' + vndM(c.postedVnd) + ' vs expected ' + vndM(c.expectedVnd); }).join('; ') + ')' : '') + '.',
          sources: posted.map(function (c) { return c.postingId; }) };
      case 'audit chain':
        if (!st.audit) return { live: 'Now: see the Audit log screen.', sources: [] };
        var v = Eng().auditVerify(st.audit);
        return { live: 'Now: ' + st.audit.length + ' entries, chain ' + (v.ok ? 'intact' : 'broken at entry ' + v.brokenAt) + '.', sources: [] };
      case 'field mapping':
        var nm = st.savedMappings || 0;
        return { live: 'Now: ' + nm + ' saved mapping' + (nm === 1 ? '' : 's') + '.', sources: [] };
      case 'open banking consent':
        return { live: 'Now: ' + Data().BANKS.map(function (b) { return consentLine(st, b).text; }).join('; ') + '.',
          sources: Data().BANKS.map(function (b) { var c = (d.consents || {})[b]; return c ? c.consentId : null; }) };
      default: // variance bridge
        if (!a.bridge) return { live: 'Now: no plan has been approved or executed yet, so there is no bridge.', sources: [] };
        if (k.outcomeKind === 'PARTIAL') {
          return { live: 'Now: Final result withheld – ' + (a.coverage && a.coverage.missing.length ? a.coverage.receivedCount + ' of ' + a.coverage.expectedCount + ' expected banks received' : 'expected entries are missing') +
            '; observed so far ' + vndM(k.observedVnd) + ', ' + vndM(k.outstandingExpectedVnd) + ' net still expected. No unexplained difference is computed until every expected bank reports.', sources: oblIds(d) };
        }
        return { live: 'Now (' + bridgeKind(a) + '): budget ' + vndM(a.bridge.budgetVnd) + ', ' + bridgeFigures(a) + ', residual ' + F().signedM(a.bridge.residualVnd) +
          ', bank-recorded ' + vndM(a.bridge.bankRecordedVnd) + ' (VND m).', sources: oblIds(d).concat(fwdIds(d)) };
    }
  }
  function ansConcept(st, a, n) {
    var id = n.entities.concepts[0];
    if (!id) {
      return { lead: 'I can explain these concepts: ' + CONCEPTS.map(function (c) { return c.id; }).join(', ') + '.',
        more: ['Ask for example "explain the maturity ladder".'], detail: [], sources: [], linkScreen: null };
    }
    var c = CONCEPTS.filter(function (x) { return x.id === id; })[0], t = CONCEPT_TEXT[id], live = conceptLive(id, st, a);
    return { lead: t[0], more: [t[1], live.live], detail: (live.extra ? [live.extra] : []).concat(n.entities.concepts.slice(1).map(function (o) { return CONCEPT_TEXT[o][0]; })),
      sources: uniq(live.sources || []), linkScreen: c.screen };
  }

  var HANDLERS = { exposure: ansExposure, gap: ansGap, bridge: ansBridge, exception: ansException, options: ansOptions,
    consent: ansConsent, glossary: ansGlossary, simulated: ansSimulated, concept: ansConcept };
  var INTENT_LABEL = { exposure: 'USD exposure and cover', gap: 'the USD balance or gap on a day', bridge: 'the variance against budget',
    exception: 'an exception code', options: 'options for the delayed payment', consent: 'bank consent and shared data',
    glossary: 'a glossary term', simulated: 'what is simulated', concept: 'a concept or screen' };

  var GUARD_TEXT = 'FXShield gives no advice on whether or how much to hedge, which bank to use, which path to take or where USD/VND is going. ' +
    'Use the policy calculator on the Exposure & hedge policy screen: it applies the company\'s own approved loss limit. Decisions are made by the CFO.';
  var UNKNOWN_TEXT = 'I can only answer questions about this company\'s FXShield data. Try one of the suggested questions.';

  // Screen ids of the current UI (the old "exceptions" screen is now "cases").
  var SCREEN_MAP = { exceptions: 'cases' };
  // Per-screen suggested questions (EN | VI). The VI questions are matched by the same accent-stripped model.
  var CHIPS_BY_SCREEN = {
    dashboard: [['Why is there a USD gap on Day 60?', 'Tại sao thiếu USD ngày 60?'], ['What is our USD exposure and cover?', 'Rủi ro USD và tỷ lệ phòng ngừa là bao nhiêu?'], ['What are our options for the delayed payment?', 'Có những phương án nào cho khoản trả chậm?']],
    exposure: [['What is our USD exposure and cover?', 'Rủi ro USD và tỷ lệ phòng ngừa là bao nhiêu?'], ['Explain the policy calculator', 'Giải thích công cụ kiểm tra chính sách'], ['Why is there a USD gap on Day 60?', 'Tại sao thiếu USD ngày 60?']],
    decisions: [['What are our options for the delayed payment?', 'Có những phương án nào cho khoản trả chậm?'], ['Explain the swap legs', 'Giải thích hai vế hoán đổi'], ['What is simulated in this demo?', 'Những gì trong demo là mô phỏng?']],
    banks: [['Which data is shared with the banks?', 'Dữ liệu nào được chia sẻ với ngân hàng?'], ['When does the consent expire?', 'Khi nào ủy quyền hết hạn?'], ['What is simulated in this demo?', 'Những gì trong demo là mô phỏng?']],
    settlement: [['Explain the variance bridge', 'Giải thích chênh lệch so với ngân sách'], ['explain FEE_REVIEW', 'giải thích FEE_REVIEW'], ['What are the open exceptions?', 'Có những ngoại lệ nào đang mở?']],
    cases: [['What are the open exceptions?', 'Có những ngoại lệ nào đang mở?'], ['explain MATURITY_MISMATCH', 'giải thích MATURITY_MISMATCH'], ['Explain the variance bridge', 'Giải thích chênh lệch so với ngân sách']],
    import: [['What is simulated in this demo?', 'Những gì trong demo là mô phỏng?'], ['Which data is shared with the banks?', 'Dữ liệu nào được chia sẻ với ngân hàng?'], ['What is our USD exposure and cover?', 'Rủi ro USD và tỷ lệ phòng ngừa là bao nhiêu?']],
    audit: [['explain audit chain', 'giải thích chuỗi nhật ký'], ['What is simulated in this demo?', 'Những gì trong demo là mô phỏng?'], ['What are the open exceptions?', 'Có những ngoại lệ nào đang mở?']]
  };
  function chipsFor(screen, lang) {
    var list = CHIPS_BY_SCREEN[screen];
    if (!list) return CHIPS.slice();
    return list.map(function (x) { return lang === 'vi' ? x[1] : x[0]; });
  }

  // Vietnamese answers for the core intents, built from the same engine figures (never translated from the English text).
  // Other intents answer in English with a one-line note (documented limitation).
  function I18() { return root.FXI18n; }
  function viAnswer(intent, st, a, n) {
    var f = I18().fmt('vi'), k = a.kpis, x = a.exposure, d = st.data;
    switch (intent) {
      case 'exposure':
        return 'Rủi ro USD ròng ' + f.usd(x.netUsd) + '; đã khóa tỷ giá bằng kỳ hạn ' + f.usd(x.hedgedUsd) + ' (' + f.pctN(x.coverPct) + '). Còn ' + f.usd(x.residualUsd) + ' chưa phòng ngừa; ngân sách ' + f.vndM(x.budgetVnd) + '.' +
          (a.position && a.position.settled ? ' Hóa đơn đã tất toán: hôm nay không còn rủi ro mở.' : '');
      case 'gap': {
        var dayNo = n.entities.days[0] != null ? n.entities.days[0] : (k.minBalanceUsd < 0 ? k.minBalanceDay : null);
        var e = a.ladder.days.filter(function (y) { return y.day === dayNo; })[0];
        if (!e) return 'Không có dòng tiền USD theo lịch vào ' + (dayNo == null ? 'ngày được hỏi' : f.day(dayNo)) + '.';
        if (e.balanceUsd >= 0) return 'Không thiếu USD vào ' + f.day(e.day) + ': số dư dự kiến ' + f.usd(e.balanceUsd) + ' (thu ' + f.usd(e.inflowUsd) + ', chi ' + f.usd(e.outflowUsd) + ').';
        return f.day(e.day) + ' dự kiến thiếu ' + f.usd(-e.balanceUsd) + ': thu ' + f.usd(e.inflowUsd) + ', phải giao ' + f.usd(e.outflowUsd) + '. Nguyên nhân: tiền khách về sau hạn giao của hợp đồng kỳ hạn (MATURITY_MISMATCH). Đây là nhu cầu vốn, không phải khoản lỗ.';
      }
      case 'bridge':
        if (!a.bridge) return 'Chưa có phương án được duyệt hoặc đã thực hiện nên chưa có cầu nối chênh lệch. Ngân sách ' + f.vndM(x.budgetVnd) + '.';
        if (k.outcomeKind === 'PARTIAL') return 'Chưa có kết quả cuối cùng: đã nhận ' + a.coverage.receivedCount + '/' + a.coverage.expectedCount + ' ngân hàng dự kiến. Đã ghi nhận ' + f.vndM(k.observedVnd) + '; còn chờ ' + f.vndM(k.outstandingExpectedVnd) + '. Chưa tính chênh lệch chưa giải thích.';
        return 'Kết quả ' + f.vndM(a.bridge.bankRecordedVnd) + ' (' + (k.outcomeKind === 'ACTUAL' ? 'theo ngân hàng' : 'dự kiến') + ') so với ngân sách ' + f.vndM(a.bridge.budgetVnd) + ', chênh lệch ' + f.signedM(k.varianceVnd) + ' triệu VND; phần chưa giải thích ' + f.signedM(a.bridge.residualVnd) + ' triệu.';
      case 'options': {
        var o = a.options;
        if (!o || !o.paths || !o.paths.length || !o.mismatchUsd) return 'Không có chênh lệch kỳ hạn nên không có phương án cần so sánh.';
        return 'Với khoản thiếu ' + f.usd(o.mismatchUsd) + ' vào ' + f.day(o.day) + ': phương án A (mua giao ngay) cho ' + f.vndM(o.paths[0].baseVnd) + ', phương án B (hoán đổi đổi kỳ hạn) cho ' + f.vndM(o.paths[1].baseVnd) + ' theo giả định kịch bản. CFO quyết định; ngân hàng thực hiện; FXShield chỉ chuẩn bị số liệu.';
      }
      default: return null;
    }
  }
  var VI_GUARD = 'FXShield không tư vấn có nên phòng ngừa hay phòng ngừa bao nhiêu, chọn ngân hàng nào, chọn phương án nào hay tỷ giá sẽ đi đâu. Hãy dùng công cụ kiểm tra chính sách ở màn hình Dòng tiền và phòng ngừa rủi ro; CFO là người quyết định.';
  var VI_UNKNOWN = 'Tôi chỉ trả lời câu hỏi về dữ liệu FXShield của công ty này. Hãy thử một câu hỏi gợi ý.';
  var VI_FALLBACK = '(Câu trả lời tiếng Việt cho câu hỏi này chưa có – trả lời bằng tiếng Anh.) ';

  // answer(question, state, context?, opts?): context = the previous answer's .context (one turn); opts.forceIntent = a "Did you mean" pick.
  function answerCore(question, state, context, opts) {
    opts = opts || {};
    var n = normalise(question);
    var qtype = questionType(n);
    var ranked = rank(n);
    var base = { entities: n.entities, corrections: n.corrections, suggestions: [], guardrail: null, detail: '', choices: [],
      followUp: false, qtype: qtype, ranked: ranked.slice(0, 3), context: null };
    function out(o) { for (var k in base) if (o[k] === undefined) o[k] = base[k]; return o; }
    var g = guardrail(n);
    if (g) return out({ text: GUARD_TEXT, sources: [], linkScreen: 'exposure', intent: 'guardrail', score: 1, guardrail: g });

    var pick, follow = !opts.forceIntent && isFollowUp(n, context);
    if (opts.forceIntent && HANDLERS[opts.forceIntent]) {
      pick = { intent: opts.forceIntent, score: (ranked.filter(function (r) { return r.intent === opts.forceIntent; })[0] || { score: 0 }).score };
    } else if (n.codeForm) {
      pick = { intent: 'exception', score: 1 }; follow = false; // a code-form token is a record entity
    } else if (follow) {
      n.entities = mergeEntities(n.entities, context.entities);
      if (!BARE_WHY_RE.test(n.text.trim()) && qtype === 'explain') qtype = context.qtype || qtype; // "and on day 60?" keeps the question type
      pick = { intent: conceptFollowIntent(n, context) || context.intent, score: 1 };
    } else if (conceptQuestion(n)) {
      pick = { intent: 'concept', score: 1 };
    } else {
      pick = pickIntent(ranked);
    }
    n.qtype = qtype;
    if (pick.intent === 'unknown') {
      return out({ text: UNKNOWN_TEXT, sources: [], linkScreen: null, intent: 'unknown', score: pick.score, suggestions: CHIPS.slice() });
    }
    if (pick.intent === 'clarify') {
      var ch = pick.choices.map(function (i) { return { intent: i, label: INTENT_LABEL[i] }; });
      return out({ text: 'Did you mean ' + ch[0].label + ' or ' + ch[1].label + '?', sources: [], linkScreen: null, intent: 'clarify',
        score: pick.score, choices: ch });
    }
    var st = state || {};
    var a = Eng().analyse(st.data, { choice: st.choice || null, bands: st.bands || Data().stressBands });
    var r = HANDLERS[pick.intent](st, a, n);
    var prefix = qtype === 'yesno' && typeof r.yes === 'boolean' ? (r.yes ? 'Yes. ' : 'No. ') : '';
    var more = (r.more || []).slice(0, prefix ? 1 : 2);
    var detail = (r.more || []).slice(more.length).concat(r.detail || []);
    if (r.sources && r.sources.length) detail.push('Sources: ' + r.sources.join(', ') + '.');
    return out({ text: prefix + [r.lead].concat(more).join(' '), detail: detail.join('\n'), sources: r.sources, linkScreen: r.linkScreen,
      intent: pick.intent, score: pick.score, followUp: follow, qtype: qtype, entities: n.entities,
      context: { intent: pick.intent, entities: n.entities, qtype: qtype } });
  }

  function answer(question, state, context, opts) {
    opts = opts || {};
    var lang = opts.lang || (state && state.lang) || 'en';
    var r = answerCore(question, state, context, opts);
    if (r.linkScreen && SCREEN_MAP[r.linkScreen]) r.linkScreen = SCREEN_MAP[r.linkScreen];
    r.lang = lang;
    if (lang === 'vi' && I18()) {
      if (r.intent === 'guardrail') r.text = VI_GUARD;
      else if (r.intent === 'unknown') r.text = VI_UNKNOWN;
      else if (r.intent === 'clarify') r.text = 'Ý bạn là ' + r.choices[0].label + ' hay ' + r.choices[1].label + '?';
      else {
        var vi = null;
        try { vi = viAnswer(r.intent, state || {}, Eng().analyse(state.data, { choice: state.choice || null, bands: state.bands || Data().stressBands }), normalise(question)); } catch (e) { vi = null; }
        if (vi) { r.detail = r.text + (r.detail ? '\n' + r.detail : ''); r.text = vi; }
        else r.text = VI_FALLBACK + r.text;
      }
    }
    return r;
  }

  var FXChat = { THRESHOLD: THRESHOLD, CLARIFY_GAP: CLARIFY_GAP, CLARIFY_MIN_SECOND: CLARIFY_MIN_SECOND, CHIPS: CHIPS, INTENTS: INTENTS, CONCEPTS: CONCEPTS,
    normalise: normalise, questionType: questionType, rank: function (q) { return rank(normalise(q)); }, pickIntent: pickIntent,
    answer: answer, osa: osa, chipsFor: chipsFor, CHIPS_BY_SCREEN: CHIPS_BY_SCREEN };
  root.FXChat = FXChat;
  if (typeof module !== 'undefined' && module.exports) module.exports = FXChat;
})(typeof globalThis !== 'undefined' ? globalThis : this);
