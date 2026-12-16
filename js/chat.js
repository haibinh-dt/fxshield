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
    'EXPECTED_RECEIPT_MISSING', 'SWAP_POSTED_WITHOUT_CONFIRMATION'];
  var CODE_TEXT = {
    MATURITY_MISMATCH: 'A forward delivers USD on a day when the linked receipt is no longer scheduled (for example after a payment delay).',
    LIQUIDITY_SHORTFALL: 'The projected USD balance across banks falls below zero on a day in the maturity ladder.',
    OVER_HEDGE: 'Forward cover is larger than the receivable it is linked to.',
    POSTING_DIFFERENCE: 'A bank posting differs from rate x amount for the linked conversion.',
    FEE_REVIEW: 'A bank charge is labelled as an FX conversion or transaction fee. Circular 02/2021 Art. 8: no transaction fee on FX trades. ' +
      'FXShield flags it for review and does not rule on whether the charge is permitted.',
    STALE_RATE: 'A rate record is older than the allowed age at the time it is used.',
    EXPECTED_RECEIPT_MISSING: 'A scheduled receipt was not seen in the bank data by its due day.',
    SWAP_POSTED_WITHOUT_CONFIRMATION: 'The bank posted swap legs but no validated swap confirmation is recorded in FXShield.'
  };

  var TERMS = [
    { id: 'forward', phrases: ['hop dong ky han', 'forward contract', 'forwards', 'forward', 'ky han'] },
    { id: 'swap', phrases: ['hop dong hoan doi', 'hoan doi', 'swaps', 'swap'] },
    { id: 'budget rate', phrases: ['budget rate', 'ty gia ngan sach', 'ty gia ke hoach'] },
    { id: 'spread', phrases: ['chenh lech mua ban', 'spread'] },
    { id: 'benchmark', phrases: ['ty gia tham chieu', 'benchmark rate', 'benchmark', 'tham chieu'] },
    { id: 'confirmation', phrases: ['xac nhan', 'confirmations', 'confirmation'] }
  ];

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
    exception: ['explain fee_review', 'what does posting_difference mean', 'what is a maturity_mismatch exception',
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
      'du lieu nay co that khong', 'ngan hang co that khong', 'phan nao la mo phong']
  };

  // Guardrails, checked FIRST on the normalised text (before and after typo correction).
  var GUARDS = [
    { category: 'bank', res: [/\b(cheaper|cheapest|cheap)\b/, /\bwhich bank\b.*\b(best|better|choose|use|pick|lower|good)\b/,
      /\bbest (rate|price|bank)\b/, /\bngan hang nao\b.*\b(re|tot|nen)\b/] },
    { category: 'forecast', res: [/\bwhere\b.*\b(usd|vnd|rate|rates|dollar|dong)\b.*\b(go|going|head|heading)\b/,
      /\b(forecast|predict|prediction|outlook)\b/, /\bwill\b.*\b(usd|vnd|rate|dollar)\b.*\b(rise|fall|go|move|strengthen|weaken|appreciate|depreciate)\b/,
      /\b(du bao|ty gia se|se tang|se giam)\b/] },
    { category: 'decision', res: [/\b(recommend|recommendation|advice|advise|suggest)\b/,
      /\b(which|what)\b.*\b(path|option|choice)\b.*\b(should|best|better|prefer)\b/, /\bshould\b.*\b(choose|pick|go with|take|select)\b/,
      /\bnen chon\b/, /\bphuong an nao tot\b/] },
    { category: 'hedge', res: [/\bshould\b.*\b(hedge|hedging|buy|sell|book|cover|convert|forward|swap)\b/, /\bhedge (more|less)\b/,
      /\bhow much (should|do|must) (we|i)\b.*\b(hedge|cover|buy|sell)\b/, /\bhow much to (hedge|cover)\b/, /\bco nen\b/,
      /\bnen\b.*\b(phong ngua|mua|ban|ky han|hoan doi)\b/] }
  ];
  var GUARD_WORDS = ['hedge', 'hedging', 'cheaper', 'cheapest', 'cheap', 'forecast', 'predict', 'prediction', 'outlook', 'recommend',
    'recommendation', 'advice', 'advise', 'suggest', 'should', 'choose', 'pick', 'select', 'prefer', 'going', 'heading', 'where', 'will',
    'best', 'better', 'more', 'less', 'rise', 'fall', 'strengthen', 'weaken', 'appreciate', 'depreciate', 'dollar', 'nen', 'chon', 'tang', 'giam', 'month'];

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
    CHIPS.forEach(addWords);
    GUARD_WORDS.forEach(function (w) { vocab[w] = true; });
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
    var ent = { days: [], codes: [], banks: [], refs: [], terms: [] };
    function push(list, v) { if (list.indexOf(v) < 0) list.push(v); }
    ws.forEach(function (w, i) {
      var m;
      if ((m = /^sim-bank-([ab])$/.exec(w))) { push(ent.banks, 'SIM-BANK-' + m[1].toUpperCase()); out.push(w); toks.push('#bank'); return; }
      if (/^(inv|fwd|swp|pst|chg|cns)-[a-z0-9]/.test(w)) { push(ent.refs, w.toUpperCase()); out.push(w); toks.push('#ref'); return; }
      if (w.indexOf('_') >= 0) {
        var code = CODES.indexOf(w.toUpperCase()) >= 0 ? w.toUpperCase() : null;
        if (!code) { var nc = nearest(w, CODES.map(function (c) { return c.toLowerCase(); })); if (nc) code = nc.toUpperCase(); }
        if (code) { push(ent.codes, code); out.push(code.toLowerCase()); toks.push('#code'); return; }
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
    var found = [];
    TERMS.forEach(function (t) {
      var pos = -1;
      t.phrases.forEach(function (p) { var k = padded.indexOf(' ' + p + ' '); if (k >= 0 && (pos < 0 || k < pos)) pos = k; });
      if (pos >= 0) found.push({ id: t.id, pos: pos });
    });
    found.sort(function (a, b) { return a.pos - b.pos; });
    ent.terms = found.map(function (f) { return f.id; });
    if (ent.terms.length) toks.push('#term');
    return { raw: String(q == null ? '' : q), plain: plain, text: text, tokens: toks, entities: ent, corrections: corrections };
  }
  function normalise(q) { if (!model) buildModel(); return analyseText(q, true); }

  function classify(n) {
    var qv = weigh(counts(n.tokens)), best = { intent: 'unknown', score: 0 };
    model.docs.forEach(function (doc) {
      var s = cosine(qv, doc.vec);
      if (s > best.score) best = { intent: doc.intent, score: s };
    });
    return best;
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

  // ---------------------------------------------------------------- answers (numbers from the engine only)
  function F() { return Eng().fmt; }
  function usd(v) { return F().usd(v); }
  function vndM(v) { return F().vndM(v); }
  function rate(v) { return F().rate(v); }
  function uniq(list) { var o = []; list.forEach(function (x) { if (x && o.indexOf(x) < 0) o.push(x); }); return o; }
  var BOUNDARY = 'The CFO decides. A swap is arranged by the bank on its own platform under Circular 02/2021; FXShield only prepares the data.';

  function ansExposure(st, a) {
    var d = st.data, x = a.exposure;
    var lines = ['Net USD exposure ' + usd(x.netUsd) + ' (receivable ' + usd(x.receivableUsd) + ', payable ' + usd(x.payableUsd) + ').',
      'Forward cover ' + usd(x.hedgedUsd) + ' = ' + F().num(x.coverPct, 1) + '%; unhedged ' + usd(x.residualUsd) + '.',
      'Budget ' + vndM(x.budgetVnd) + '.'];
    x.byObligation.forEach(function (o) {
      lines.push(o.id + ': ' + o.direction.toLowerCase() + ' ' + usd(o.usd) + ', budget rate ' + rate(o.budgetRate) + ' -> ' + vndM(o.budgetVnd) +
        ', hedged ' + usd(o.hedgedUsd) + ' (' + F().num(o.coverPct, 1) + '%).');
    });
    d.forwards.forEach(function (f) {
      lines.push(f.id + ': ' + f.side.toLowerCase() + ' ' + usd(f.usd) + ' at ' + rate(f.rate) + ' value Day ' + f.valueDay + ' (' + f.bank + ', for ' + f.obligationId + ').');
    });
    return { text: lines.join('\n'), sources: uniq(x.byObligation.map(function (o) { return o.id; }).concat(d.forwards.map(function (f) { return f.id; }))), linkScreen: 'exposure' };
  }

  function ansGap(st, a, n) {
    var L = a.ladder, days = L.days;
    var dayNo = n.entities.days[0] != null ? n.entities.days[0] : (a.kpis.minBalanceUsd < 0 ? a.kpis.minBalanceDay : (days[0] ? days[0].day : null));
    var e = days.filter(function (x) { return x.day === dayNo; })[0];
    if (!e) {
      return { text: 'No scheduled USD flows on Day ' + dayNo + ' in the maturity ladder. Days with flows: ' +
        (days.map(function (x) { return 'Day ' + x.day; }).join(', ') || 'none') + '.', sources: [], linkScreen: 'dashboard' };
    }
    var flows = 'inflows ' + usd(e.inflowUsd) + ', outflows ' + usd(e.outflowUsd) + (L.openingUsd ? ', opening balance ' + usd(L.openingUsd) : '');
    var src = e.sourceIds.slice(), lines;
    if (e.balanceUsd >= 0) {
      lines = ['No USD gap on Day ' + e.day + ': projected USD balance across banks ' + usd(e.balanceUsd) + ' (' + flows + ').'];
    } else {
      lines = ['Yes. On Day ' + e.day + ' the projected USD balance across banks is ' + usd(e.balanceUsd) + ' (' + flows + ').'];
      a.exceptions.filter(function (x) { return x.day === e.day && (x.type === 'MATURITY_MISMATCH' || x.type === 'LIQUIDITY_SHORTFALL'); })
        .forEach(function (x) {
          lines.push((x.type === 'MATURITY_MISMATCH' ? 'Cause: ' : 'Raised: ') + x.type + ' (' + x.status + ') - ' + x.message);
          src = src.concat(x.sourceIds || []);
        });
      if (a.options && a.options.day === e.day && a.options.newReceiptDay != null) {
        lines.push('The delayed receipt is now expected on Day ' + a.options.newReceiptDay + '. The maturity options are on screen 3.');
      }
    }
    lines.push('Sources: ' + e.sourceIds.join(', ') + '.');
    return { text: lines.join('\n'), sources: uniq(src), linkScreen: 'dashboard' };
  }

  function ansBridge(st, a) {
    var d = st.data, b = a.bridge;
    if (!b) {
      return { text: 'No settlement path has been chosen yet, so there is no variance bridge. Budget ' + vndM(a.exposure.budgetVnd) + '. ' +
        'The CFO chooses Path A or Path B on the Dashboard; the options are on screen 3.', sources: uniq(d.obligations.map(function (o) { return o.id; })), linkScreen: 'settlement' };
    }
    var c = b.components, s = F().signedM, k = a.kpis;
    var pathLabel = b.path === 'NONE' ? 'standard settlement, no mismatch' : 'Path ' + b.path;
    var kind = k.outcomeKind === 'ACTUAL' ? 'Actual (bank-recorded)' : 'Projected' + (k.pendingBankConfirmation ? ', pending bank confirmation' : '');
    var lines = ['Variance bridge (' + pathLabel + ', ' + kind + '), VND m:',
      'Budget ' + vndM(b.budgetVnd) + '; market move ' + s(c.market) + '; forward ' + s(c.forward) + '; swap ' + s(c.swap) +
        '; bank spread ' + s(c.spread) + '; fees ' + s(c.fees) + ' -> explained ' + vndM(b.explainedVnd) + '.',
      'Residual ' + s(b.residualVnd) + ' -> bank-recorded ' + vndM(b.bankRecordedVnd) + '. Variance vs budget ' + s(k.varianceVnd) + '.',
      'Market move = benchmark vs budget rate; forward = contract rate vs benchmark; swap = far-leg rate vs benchmark; spread = bank rate vs benchmark; ' +
        'residual = what the bank recorded minus what the rates explain.'];
    if (k.swapConfirmationMissing) lines.push('Note: SWAP_POSTED_WITHOUT_CONFIRMATION is open.');
    var src = d.obligations.map(function (o) { return o.id; }).concat(d.forwards.map(function (f) { return f.id; }),
      (d.swapConfirmations || []).map(function (x) { return x.id; }), (d.postings || []).map(function (p) { return p.id; }));
    return { text: lines.join('\n'), sources: uniq(src), linkScreen: 'settlement' };
  }

  function ansException(st, a, n) {
    var codes = n.entities.codes;
    if (!codes.length) {
      var open = a.exceptions.filter(function (e) { return e.status !== 'RESOLVED'; });
      return { text: open.length ? 'Open exceptions (' + open.length + '):\n' + open.map(function (e) {
        return e.type + ' (' + e.severity + ', ' + e.status + ') - ' + e.message; }).join('\n') + '\nAsk "explain <CODE>" for one code.'
        : 'No open exceptions in the current data.', sources: uniq([].concat.apply([], open.map(function (e) { return e.sourceIds || []; }))), linkScreen: 'exceptions' };
    }
    var lines = [], src = [];
    codes.forEach(function (code) {
      lines.push(code + ': ' + CODE_TEXT[code]);
      var hits = a.exceptions.filter(function (e) { return e.type === code; });
      if (!hits.length) lines.push('No ' + code + ' exception in the current data.');
      hits.forEach(function (e) {
        lines.push('In the current data: ' + e.id + ' - ' + e.status + ', ' + e.severity + (e.owner ? ', owner ' + e.owner : '') + '. ' + e.message +
          (e.action ? ' Next step: ' + e.action : ''));
        src = src.concat(e.sourceIds || []);
      });
    });
    return { text: lines.join('\n'), sources: uniq(src), linkScreen: 'exceptions' };
  }

  function ansOptions(st, a) {
    var d = st.data, o = a.options;
    var swaps = (d.swapConfirmations || []);
    if (d.settledPath) {
      return { text: 'The maturity mismatch was settled via Path ' + d.settledPath + '. ' + (a.kpis.outcomeVnd != null ? (a.kpis.outcomeKind === 'ACTUAL' ? 'Bank-recorded ' : 'Projected ') + vndM(a.kpis.outcomeVnd) + '.' : '') +
        '\n' + BOUNDARY, sources: uniq(d.obligations.map(function (x) { return x.id; }).concat(d.forwards.map(function (f) { return f.id; }))), linkScreen: 'settlement' };
    }
    var mism = Eng().computeMismatches(d);
    if (!mism.length || !o || !o.paths || !o.paths.length) {
      return { text: 'No payment delay or maturity mismatch in the current data, so there are no options to compare.\n' + BOUNDARY,
        sources: uniq(d.obligations.map(function (x) { return x.id; })), linkScreen: 'exposure' };
    }
    var m = mism[0], src = [m.obligationId].concat(d.forwards.map(function (f) { return f.id; }));
    var lines = ['Payment delay on ' + m.obligationId + ': ' + usd(o.mismatchUsd) + ' of forward delivery on Day ' + o.day +
      ' is no longer covered by receipts; the delayed receipt is now expected on Day ' + o.newReceiptDay + '.'];
    o.paths.forEach(function (p) {
      var bad = (p.scenarios || []).filter(function (x) { return x.band === 'bad'; })[0];
      lines.push('Path ' + p.id + ' - ' + p.label + ': ' + vndM(p.baseVnd) + ' (legs: ' + p.legs.map(function (l) {
        return l.side.toLowerCase() + ' ' + usd(l.usd) + ' Day ' + l.day + ' at ' + rate(l.rate); }).join('; ') + ')' +
        (bad ? '; bad ' + F().num(bad.pct, 1) + '% move: ' + vndM(bad.downVnd) + ' to ' + vndM(bad.upVnd) : '') + '.');
      p.legs.forEach(function (l) { src.push(l.rateId); });
    });
    var conf = swaps.filter(function (c) { return c.obligationId === m.obligationId; })[0];
    if (conf) {
      var mm = a.exceptions.filter(function (e) { return e.type === 'MATURITY_MISMATCH'; })[0];
      lines.push('Status: swap ' + conf.id + ' recorded (' + conf.bank + ', near Day ' + conf.nearDay + ' at ' + rate(conf.nearRate) + ', far Day ' + conf.farDay +
        ' at ' + rate(conf.farRate) + '): ' + usd(conf.usd) + ' re-linked from Day ' + conf.nearDay + ' to Day ' + conf.farDay +
        '; MATURITY_MISMATCH ' + (mm ? mm.status : 'RESOLVED') + '. ' + (a.kpis.outcomeVnd != null ? 'Projected ' + vndM(a.kpis.outcomeVnd) + '.' : ''));
      src.push(conf.id);
    } else if (st.choice === 'B') {
      lines.push('Status: the CFO chose Path B; pending bank confirmation (AWAITING_BANK_CONFIRMATION) until a validated swap confirmation comes back from the bank platform.');
    } else if (st.choice === 'A') {
      lines.push('Status: The CFO chose Path A (spot cover on Day ' + o.day + ').');
    } else {
      lines.push('Status: Awaiting the CFO\'s decision.');
    }
    lines.push(BOUNDARY);
    return { text: lines.join('\n'), sources: uniq(src), linkScreen: 'exposure' };
  }

  function ansConsent(st, a, n) {
    var d = st.data, day = d.asOf.day, banks = n.entities.banks.length ? n.entities.banks : Data().BANKS, src = [];
    var labels = {}; OA().SCOPES.forEach(function (s) { labels[s.id] = s.label; });
    var lines = banks.map(function (b) {
      var c = (d.consents || {})[b], status = OA().consentStatus(c, day);
      if (status === 'NOT_CONNECTED') return b + ': not connected. No data is shared.';
      src.push(c.consentId);
      return b + ': ' + status.toLowerCase().replace(/_/g, ' ') + ' - consent ' + c.consentId + ', scopes ' +
        c.scopes.map(function (s) { return labels[s] || s; }).join(', ') + '; expires Day ' + c.expiresDay + '.';
    });
    lines.push('Access is read-only: account list, balances, transaction history and FX rate queries; no payment initiation and no orders. ' +
      'FXShield never holds bank credentials: consent is granted on the bank side (simulated here).');
    return { text: lines.join('\n'), sources: uniq(src), linkScreen: 'banks' };
  }

  function ansGlossary(st, a, n) {
    var d = st.data, terms = n.entities.terms, src = [];
    if (!terms.length) {
      return { text: 'Glossary terms: ' + TERMS.map(function (t) { return t.id; }).join(', ') + '. Ask "what is a forward?" for example.', sources: [], linkScreen: 'exposure' };
    }
    var lines = terms.map(function (t) {
      if (t === 'forward') {
        src = src.concat(d.forwards.map(function (f) { return f.id; }));
        return 'Forward: a contract that fixes today the USD/VND rate for an exchange on a future value date.' + d.forwards.map(function (f) {
          return ' In this data: ' + f.id + ' ' + f.side.toLowerCase() + ' ' + usd(f.usd) + ' at ' + rate(f.rate) + ' value Day ' + f.valueDay + ' (' + f.bank + ').'; }).join('');
      }
      if (t === 'swap') {
        var sw = d.swapConfirmations || [];
        src = src.concat(sw.map(function (x) { return x.id; }));
        return 'Swap: two linked FX deals, buy USD on a near date and sell it back on a far date, both rates fixed today. A term-change swap moves an existing USD ' +
          'position to a new date (Path B). It is arranged by the bank on its own platform; FXShield only validates and records the confirmation.' +
          (sw.length ? ' Recorded: ' + sw.map(function (x) { return x.id + ' ' + usd(x.usd) + ' Day ' + x.nearDay + ' at ' + rate(x.nearRate) + ' / Day ' + x.farDay + ' at ' + rate(x.farRate); }).join('; ') + '.' : '');
      }
      if (t === 'budget rate') {
        src = src.concat(d.obligations.map(function (o) { return o.id; }));
        return 'Budget rate: the USD/VND rate the company planned with; variances are measured against it.' + a.exposure.byObligation.map(function (o) {
          return ' ' + o.id + ': ' + rate(o.budgetRate) + ' -> budget ' + vndM(o.budgetVnd) + '.'; }).join('');
      }
      if (t === 'spread') {
        var conv = d.rates.filter(function (r) { return r.use === 'conversion'; })[0];
        var ref = conv ? d.rates.filter(function (r) { return r.use === 'benchmark' && r.day === conv.day; })[0] : null;
        if (conv) src.push(conv.id); if (ref) src.push(ref.id);
        return 'Spread: the difference between the bank\'s rate and the benchmark rate on the same day; it is a cost line in the variance bridge.' +
          (conv && ref ? ' In this data: bank conversion Day ' + conv.day + ' at ' + rate(conv.rate) + ' vs benchmark ' + rate(ref.rate) + '.' : '');
      }
      if (t === 'benchmark') {
        var refs = d.rates.filter(function (r) { return r.use === 'benchmark'; });
        src = src.concat(refs.map(function (r) { return r.id; }));
        return 'Benchmark: the reference market rate used to measure market moves and bank spreads.' +
          (refs.length ? ' In this data: ' + refs.map(function (r) { return 'Day ' + r.day + ' ' + rate(r.rate); }).join('; ') + '.' : '');
      }
      return 'Confirmation: the bank\'s record of a deal (id, amount, dates, rates, authorised signatory). FXShield validates it (signatory, tenor, rates, ' +
        'duplicates) before recording it. In this data: ' + d.forwards.length + ' forward confirmation(s), ' + (d.swapConfirmations || []).length + ' swap confirmation(s).';
    });
    return { text: lines.join('\n'), sources: uniq(src), linkScreen: 'exposure' };
  }

  function ansSimulated() {
    return { text: 'Everything in this demo is simulated: synthetic data for SYN-GARMENT; fictitious banks SIM-BANK-A and SIM-BANK-B; the Open API consent and ' +
      'data feeds are mocked; the bank trading platform (bank-portal.html) is a simulation; all rates are synthetic.\n' +
      'There is no trading, no payments, no custody and no advice. This assistant runs offline with fixed rules: no AI service, no network.',
      sources: [], linkScreen: 'banks' };
  }

  var HANDLERS = { exposure: ansExposure, gap: ansGap, bridge: ansBridge, exception: ansException, options: ansOptions,
    consent: ansConsent, glossary: ansGlossary, simulated: ansSimulated };

  var GUARD_TEXT = 'FXShield gives no advice on whether or how much to hedge, which bank to use, which path to take or where USD/VND is going. ' +
    'Use the policy calculator on screen 3: it applies the company\'s own approved loss limit. Decisions are made by the CFO.';
  var UNKNOWN_TEXT = 'I can only answer questions about this company\'s FXShield data. Try one of the suggested questions.';

  function answer(question, state) {
    var n = normalise(question);
    var base = { entities: n.entities, corrections: n.corrections, suggestions: [], guardrail: null };
    function out(o) { for (var k in base) if (o[k] === undefined) o[k] = base[k]; return o; }
    var g = guardrail(n);
    if (g) return out({ text: GUARD_TEXT, sources: [], linkScreen: 'exposure', intent: 'guardrail', score: 1, guardrail: g });
    var best = classify(n), score = Math.round(best.score * 1000) / 1000;
    if (best.score < THRESHOLD) {
      return out({ text: UNKNOWN_TEXT, sources: [], linkScreen: null, intent: 'unknown', score: score, suggestions: CHIPS.slice() });
    }
    var st = state || {};
    var a = Eng().analyse(st.data, { choice: st.choice || null, bands: st.bands || Data().stressBands });
    var r = HANDLERS[best.intent](st, a, n);
    return out({ text: r.text, sources: r.sources, linkScreen: r.linkScreen, intent: best.intent, score: score });
  }

  var FXChat = { THRESHOLD: THRESHOLD, CHIPS: CHIPS, INTENTS: INTENTS, normalise: normalise, answer: answer, osa: osa };
  root.FXChat = FXChat;
  if (typeof module !== 'undefined' && module.exports) module.exports = FXChat;
})(typeof globalThis !== 'undefined' ? globalThis : this);
