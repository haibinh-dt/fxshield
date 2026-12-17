// FXShield Open API layer (SIMULATED). Pure functions: no DOM, no network, no clock, no randomness.
// Classic script (no modules): defines window.FXOpenAPI. Works on file:// and in Node (vm/require).
// Boundary: FXShield reads consented, read-only data. It never holds bank credentials, never initiates payments
// and never sends orders: deals are made inside the bank's own channel (bank-portal.html, simulated) and come
// back as confirmations that FXShield validates before recording.
// The bank responses are mocked from the same synthetic statement records as the camt.053 samples (js/data.js),
// and they pass through the same validation layer as file imports (FXImport.validate).
(function (root) {
  'use strict';

  function Data() { return root.FXData; }
  function Eng() { return root.FXEngine; }
  function Imp() { return root.FXImport; }

  var DAY_MS = 86400000;
  var CONSENT_DAYS = 90;
  // Scopes modelled on the basic Open API service catalogue of Circular 64/2024/TT-NHNN (read-only services).
  var SCOPES = [
    { id: 'ACCOUNT_LIST', label: 'Account list' },
    { id: 'ACCOUNT_DETAILS', label: 'Account details and balances' },
    { id: 'TRANSACTION_HISTORY', label: 'Transaction history' },
    { id: 'FX_RATE_QUERY', label: 'FX rate query' }
  ];
  var FEED_SCENARIOS = [
    { id: 'AS_SCHEDULED', label: 'As scheduled (same data as the bank statement)' },
    { id: 'RECEIPT_NOT_RECEIVED', label: 'Scenario: customer misses the Day-75 instalment (SIM-BANK-B)' }
  ];
  var MISSED = { bank: 'SIM-BANK-B', fromDay: 75 }; // the RECEIPT_NOT_RECEIVED test scenario
  var QUOTE_TYPES = ['LISTED', 'INDICATIVE_FORWARD', 'EXECUTABLE_QUOTE'];
  var PRODUCTS = ['TERM_CHANGE_SWAP'];   // FXShield hands off term-change swaps only
  var PORTAL_PAGE = 'bank-portal.html';
  // Synthetic SIM-BANK-A indicative USD/VND curve (same points as the reference-case swap quote).
  var CURVE = [{ day: 60, rate: 25300 }, { day: 75, rate: 25340 }];
  var LIMITS = { usdMin: 1000, usdMax: 100000, usdStep: 1000, spotDays: 2 };

  // ---------------------------------------------------------------- helpers
  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function base() { return (Data() && Data().CALENDAR_BASE_UTC) || Date.UTC(2026, 6, 1); }
  function dayOf(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - base()) / DAY_MS) : null;
  }
  function isoDate(day) { return new Date(base() + day * DAY_MS).toISOString().slice(0, 10); }
  function bankCode(bank) { return String(bank).replace(/^SIM-BANK-/, 'SIM'); } // SIM-BANK-A -> SIMA
  function isInt(n) { return typeof n === 'number' && isFinite(n) && n % 1 === 0; }
  function round1(x) { return Math.round(x * 10) / 10; }

  // ---------------------------------------------------------------- consent
  function createConsentRequest(d, bank) {
    if (Data().BANKS.indexOf(bank) < 0) return { error: 'UNKNOWN_BANK', message: 'Bank ' + bank + ' is not a partner bank.' };
    var prev = d.consents && d.consents[bank];
    var seq = prev ? (prev.seq || 1) + 1 : 1;
    return {
      consentId: 'CNS-' + bankCode(bank) + '-D' + d.asOf.day + '-' + seq, seq: seq, bank: bank, entity: d.entity,
      scopes: SCOPES.map(function (s) { return s.id; }), readOnly: true, paymentInitiation: false,
      requestedDay: d.asOf.day, expiresDay: d.asOf.day + CONSENT_DAYS, status: 'REQUESTED'
    };
  }
  // Approval happens in the bank's own app (simulated): FXShield only receives the consent id, never credentials.
  function approveConsent(req, timestamp) {
    var c = clone(req); c.status = 'CONNECTED'; c.grantedAt = timestamp || null; return c;
  }
  function consentStatus(c, day) {
    if (!c) return 'NOT_CONNECTED';
    if (c.revokedAt || c.status === 'REVOKED') return 'REVOKED';
    if (day != null && day > c.expiresDay) return 'EXPIRED';
    return c.status === 'CONNECTED' ? 'CONNECTED' : 'NOT_CONNECTED';
  }

  // ---------------------------------------------------------------- mocked bank responses
  // opts.path = settlement path (A/B/NONE/null): the feed follows it like the statement sample does. No path yet ->
  // the bank shows the as-of-day picture (opening balances, no Day 60–75 activity). opts.scenario: FEED_SCENARIOS id.
  function mockApiResponse(d, consent, opts) {
    opts = opts || {};
    var D = Data(), bank = consent.bank;
    var key = D.statementSampleKey(d, opts.path || null);
    var set = key ? D.statementSet(d, key) : null; // follows the active dataset's charges (BUG-007)
    var generatedAt = set ? set.createdAt : d.asOf.timestamp;
    var accounts = D.ACCOUNTS.filter(function (a) { return a.bank === bank; }).map(function (a) {
      var st = set ? set.statements.filter(function (s) { return s.account === a.account; })[0] : null;
      var open = Number(st ? st.open : a.open);
      return {
        accountId: a.account, currency: a.ccy, ownerName: consent.entity, bankName: bank, bookedOpeningBalance: open,
        transactions: (st ? st.entries : []).map(function (e) {
          return { transactionId: e.svcrRef, bookingDate: e.date, valueDate: e.date, amount: (e.cd === 'DBIT' ? -1 : 1) * Number(e.amt),
            currency: a.ccy, reference: e.ref, description: e.text };
        })
      };
    });
    if (opts.scenario === 'RECEIPT_NOT_RECEIVED' && bank === MISSED.bank) {
      // The instalment never arrives, so nothing that depends on that USD happens either (conversion, transfer).
      var drop = {};
      accounts.forEach(function (a) {
        if (a.currency !== 'USD') return;
        a.transactions.forEach(function (t) { if (dayOf(t.valueDate) >= MISSED.fromDay) drop[t.reference] = true; });
      });
      accounts.forEach(function (a) { a.transactions = a.transactions.filter(function (t) { return !drop[t.reference]; }); });
    }
    accounts.forEach(function (a) {
      a.availableBalance = a.transactions.reduce(function (t, x) { return t + x.amount; }, a.bookedOpeningBalance);
      a.balanceDate = generatedAt.slice(0, 10);
    });
    var cutoff = Date.parse(generatedAt);
    var quotes = (d.rates || []).filter(function (r) {
      return r.bank === bank && r.use !== 'api_quote' && QUOTE_TYPES.indexOf(r.type) >= 0 && Date.parse(r.timestamp) <= cutoff;
    }).map(function (r) {
      return { quoteId: 'API-' + r.id, bank: bank, pair: r.pair || 'USD/VND', type: r.type, use: r.use, rate: r.rate,
        valueDate: isoDate(r.day), timestamp: r.timestamp, source: r.source };
    });
    return { consentId: consent.consentId, bank: bank, generatedAt: generatedAt, throughDay: dayOf(generatedAt),
      scenario: opts.scenario || 'AS_SCHEDULED', accounts: accounts, rateQuotes: quotes };
  }

  // API response -> records for the shared validation layer (bankEntry / apiAccount / rateQuote schemas).
  function feedToRecords(resp) {
    var entries = [], statements = [], accounts = [], row = 0;
    (resp.accounts || []).forEach(function (a, i) {
      var sid = resp.consentId + ':' + a.accountId;
      statements.push({ id: sid, currency: a.currency, openingBalance: a.bookedOpeningBalance, closingBalance: a.availableBalance });
      accounts.push({ _row: i + 1, consentId: resp.consentId, accountId: a.accountId, currency: a.currency, owner: a.ownerName,
        bank: resp.bank, availableBalance: a.availableBalance, balanceDate: a.balanceDate });
      (a.transactions || []).forEach(function (t) {
        entries.push({ _row: ++row, statementId: sid, account: a.accountId, accountCurrency: a.currency, owner: a.ownerName, bank: resp.bank,
          currency: t.currency, amount: typeof t.amount === 'number' ? Math.abs(t.amount) : t.amount,
          creditDebit: typeof t.amount === 'number' && t.amount < 0 ? 'DBIT' : 'CRDT', bookingDate: t.bookingDate, valueDate: t.valueDate,
          reference: t.reference, entryRef: t.transactionId, description: t.description });
      });
    });
    var quotes = (resp.rateQuotes || []).map(function (q, i) {
      return { _row: i + 1, quoteId: q.quoteId, bank: q.bank, pair: q.pair, type: q.type, rate: q.rate, valueDate: q.valueDate,
        timestamp: q.timestamp, use: q.use, source: q.source };
    });
    return { entries: entries, statements: statements, accounts: accounts, quotes: quotes };
  }
  function validateFeed(d, resp, opts) {
    opts = opts || {};
    var I = Imp(), recs = feedToRecords(resp);
    var ctx = I.contextFor(d, 'bankEntry', { banks: opts.banks });
    var entries = I.validate('bankEntry', recs.entries, I.withStatements(ctx, recs.statements));
    var plain = { entity: d.entity, banks: opts.banks || null, asOfDay: d.asOf ? d.asOf.day : null };
    var accounts = I.validate('apiAccount', recs.accounts, plain);
    var quotes = I.validate('rateQuote', recs.quotes, plain);
    var errors = entries.errors.concat(accounts.errors, quotes.errors);
    return { ok: errors.length === 0, errors: errors, entries: entries, accounts: accounts, quotes: quotes };
  }

  // As-of day = latest of: the dataset's own day, an imported statement, a connected feed that returned activity.
  function recomputeAsOf(data) {
    var best = data.baseAsOf || data.asOf;
    function consider(a) { if (a && a.day > best.day) best = a; }
    consider(data.statementAsOf);
    Object.keys(data.feeds || {}).forEach(function (b) {
      var f = data.feeds[b];
      if (f.transactions > 0) consider({ day: f.throughDay, timestamp: f.generatedAt });
    });
    data.asOf = clone(best);
  }

  // Apply a (validated) feed: new postings (de-duplicated against statements: ALREADY_RECORDED), balances, quotes.
  function applyFeed(d, consent, resp, opts) {
    var I = Imp(), bank = consent.bank;
    var v = validateFeed(d, resp, opts);
    var data = clone(d);
    if (!data.baseAsOf) data.baseAsOf = clone(d.asOf);
    var postings = I.camtToPostings(v.entries, { idPrefix: 'API-', source: 'openapi:' + bank });
    data.postings = (data.postings || []).concat(postings);
    var newRates = v.quotes.rows.filter(function (r) { return r.status === 'VALID'; }).map(function (r) {
      return { id: r.value.quoteId, type: r.value.type, use: 'api_quote', quotedUse: r.raw.use || null, pair: r.value.pair, rate: r.value.rate,
        day: r.value.valueDate, bank: bank, timestamp: r.raw.timestamp, source: 'Open API FX rate query (' + bank + ')' };
    });
    data.rates = (data.rates || []).filter(function (r) { return !(r.use === 'api_quote' && r.bank === bank); }).concat(newRates);
    var txCount = (resp.accounts || []).reduce(function (t, a) { return t + (a.transactions || []).length; }, 0);
    data.feeds = data.feeds || {};
    data.feeds[bank] = {
      consentId: consent.consentId, generatedAt: resp.generatedAt, throughDay: resp.throughDay, observedThroughDay: resp.throughDay - 1,
      scenario: resp.scenario, transactions: txCount,
      accounts: v.accounts.rows.filter(function (r) { return r.status === 'VALID'; }).map(function (r) {
        return { accountId: r.value.accountId, currency: r.value.currency, balance: Math.round(r.value.availableBalance), balanceDay: r.value.balanceDate };
      }),
      quotes: newRates.length,
      postingIds: postings.map(function (p) { return p.id; }),
      validation: { entries: v.entries.summary, accounts: v.accounts.summary, quotes: v.quotes.summary }
    };
    data.consents = data.consents || {};
    data.consents[bank] = clone(consent);
    var before = d.asOf.day;
    recomputeAsOf(data);
    return { data: data, validation: v, added: postings.map(function (p) { return p.id; }), skipped: v.entries.summary.skipped,
      rejected: v.entries.summary.invalid + v.accounts.summary.invalid + v.quotes.summary.invalid,
      quotesAdded: newRates.length, asOfChanged: data.asOf.day !== before };
  }

  // Revoke: delete everything that came through this bank's feed, keep the consent record as REVOKED.
  function revokeBank(d, bank, timestamp) {
    var data = clone(d), src = 'openapi:' + bank;
    var removedPostings = (data.postings || []).filter(function (p) { return p.source === src; }).length;
    data.postings = (data.postings || []).filter(function (p) { return p.source !== src; });
    var removedRates = (data.rates || []).filter(function (r) { return r.use === 'api_quote' && r.bank === bank; }).length;
    data.rates = (data.rates || []).filter(function (r) { return !(r.use === 'api_quote' && r.bank === bank); });
    var removedAccounts = data.feeds && data.feeds[bank] ? data.feeds[bank].accounts.length : 0;
    if (data.feeds) delete data.feeds[bank];
    data.consents = data.consents || {};
    if (data.consents[bank]) { data.consents[bank].status = 'REVOKED'; data.consents[bank].revokedAt = timestamp || null; }
    var before = d.asOf.day;
    recomputeAsOf(data);
    return { data: data, removedPostings: removedPostings, removedRates: removedRates, removedAccounts: removedAccounts,
      asOfChanged: data.asOf.day !== before };
  }

  // One table of USD and VND balances across connected banks.
  function balances(d) {
    var rows = [], totals = { USD: 0, VND: 0 };
    Object.keys(d.feeds || {}).sort().forEach(function (bank) {
      d.feeds[bank].accounts.forEach(function (a) {
        rows.push({ bank: bank, accountId: a.accountId, currency: a.currency, balance: a.balance, balanceDay: a.balanceDay });
        if (a.currency in totals) totals[a.currency] += a.balance;
      });
    });
    return { rows: rows, totals: totals };
  }

  // Posting checks run on the feed itself: VND the bank posted per settlement leg/charge vs rate x amount.
  function feedPostingChecks(settlement, resp) {
    if (!settlement || !settlement.ok || !resp) return [];
    var vndBy = {}, seen = {};
    (resp.accounts || []).forEach(function (a) {
      (a.transactions || []).forEach(function (t) {
        seen[t.reference] = true;
        if (a.currency === 'VND') vndBy[t.reference] = (vndBy[t.reference] || 0) + t.amount;
      });
    });
    return settlement.postingChecks.filter(function (c) { return c.bank === resp.bank && seen[c.ref]; }).map(function (c) {
      var posted = vndBy[c.ref] == null ? null : vndBy[c.ref];
      var diff = posted == null ? null : posted - c.expectedVnd;
      return { ref: c.ref, kind: c.kind, legKind: c.legKind, bank: c.bank, day: c.day, usd: c.usd, rate: c.rate, expectedVnd: c.expectedVnd,
        postedVnd: posted, diffVnd: diff, status: posted == null ? 'MISSING' : (diff === 0 ? 'MATCHED' : 'DIFFERENCE'), description: c.description };
    });
  }

  // ---------------------------------------------------------------- hand-off to the bank platform
  // FXShield hands off only one request: a term-change swap for an open maturity mismatch (not settled, not handled by
  // Path A, not yet confirmed), near = forward day, far = new receipt day. No automatic forward offer: anything else -> null.
  // opts.choice = CFO path.
  function handoffPayload(d, opts) {
    opts = opts || {};
    var E = Eng();
    var mism = (d.settledPath || opts.choice === 'A') ? [] : E.computeMismatches(d).filter(function (m) { return !E.swapConfirmed(d, m); });
    if (!mism.length) return null;
    var m = mism[0];
    return { entity: d.entity, obligationId: m.obligationId, product: 'TERM_CHANGE_SWAP', bank: m.bank, usd: m.usd,
      nearDay: m.day, farDay: m.newReceiptDay, day: d.asOf.day,
      approvalRef: opts.approvalRef || null, version: opts.version || null, lang: opts.lang === 'vi' ? 'vi' : 'en' };
  }
  function buildHandoffUrl(p) {
    var q = [['entity', p.entity], ['obligation', p.obligationId], ['product', p.product], ['bank', p.bank], ['usd', p.usd]];
    q.push(['near', p.nearDay], ['far', p.farDay], ['day', p.day]);
    if (p.approvalRef) q.push(['ref', p.approvalRef]);
    if (p.version) q.push(['v', p.version]);
    if (p.lang) q.push(['lang', p.lang]);
    return PORTAL_PAGE + '?' + q.map(function (kv) { return kv[0] + '=' + encodeURIComponent(kv[1]); }).join('&');
  }
  function parseHandoff(query) {
    var q = {}, errors = [];
    String(query || '').replace(/^\?/, '').split('&').forEach(function (part) {
      if (!part) return;
      var i = part.indexOf('='), k = i < 0 ? part : part.slice(0, i), v = i < 0 ? '' : part.slice(i + 1);
      try { q[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) { errors.push('Unreadable parameter ' + k + '.'); }
    });
    function int(k, required) {
      if (q[k] == null || q[k] === '') { if (required) errors.push(k + ' is missing.'); return null; }
      if (!/^\d+$/.test(q[k])) { errors.push(k + ' must be a whole number.'); return null; }
      return Number(q[k]);
    }
    if (!/^[A-Z0-9][A-Z0-9-]*$/.test(q.entity || '')) errors.push('entity is missing or invalid.');
    if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(q.obligation || '')) errors.push('obligation is missing or invalid.');
    if (PRODUCTS.indexOf(q.product) < 0) errors.push('product must be TERM_CHANGE_SWAP.');
    if (Data().BANKS.indexOf(q.bank) < 0) errors.push('bank must be SIM-BANK-A or SIM-BANK-B.');
    var usd = int('usd', true);
    if (usd != null && usd <= 0) errors.push('usd must be positive.');
    if (q.ref != null && q.ref !== '' && !/^APR-[A-Za-z0-9-]+$/.test(q.ref)) errors.push('ref is not an approval reference.');
    var p = { entity: q.entity, obligationId: q.obligation, product: q.product, bank: q.bank, usd: usd,
      nearDay: int('near', true), farDay: int('far', true), day: int('day', true),
      approvalRef: q.ref || null, version: int('v', false), lang: q.lang === 'vi' ? 'vi' : 'en' };
    return errors.length ? { ok: false, errors: errors } : { ok: true, payload: p };
  }

  // Indicative rate on the synthetic curve (linear through Day 60 25,300 and Day 75 25,340), 1 decimal.
  function indicativeRate(day) {
    var a = CURVE[0], b = CURVE[1];
    return round1(a.rate + (day - a.day) * (b.rate - a.rate) / (b.day - a.day));
  }
  function portalLimits(p) {
    return { usdMin: LIMITS.usdMin, usdMax: LIMITS.usdMax, usdStep: LIMITS.usdStep,
      nearMin: p.day + LIMITS.spotDays, farMin: p.day + LIMITS.spotDays + 1, farMax: p.day + 365 };
  }
  function checkDeal(p, deal) {
    var L = portalLimits(p), out = [];
    if (!isInt(deal.usd) || deal.usd < L.usdMin || deal.usd > L.usdMax || deal.usd % L.usdStep) {
      out.push('Amount must be USD ' + L.usdMin + '–' + L.usdMax + ' in steps of ' + L.usdStep + '.');
    }
    if (!isInt(deal.farDay) || deal.farDay < L.farMin || deal.farDay > L.farMax) out.push('Far day must be Day ' + L.farMin + '–' + L.farMax + '.');
    if (!isInt(deal.nearDay) || deal.nearDay < L.nearMin) out.push('Near day must be Day ' + L.nearMin + ' or later.');
    else if (isInt(deal.farDay) && deal.farDay <= deal.nearDay) out.push('Far day must be after the near day.');
    return out;
  }
  // The bank platform's synthetic confirmation (simulated: true). Deterministic: the same deal gives the same id.
  function createConfirmation(p, deal, timestamp) {
    var code = bankCode(p.bank), sig = p.bank + ' authorised signatory 03 (synthetic)';
    return { simulated: true, product: 'TERM_CHANGE_SWAP', id: 'SWP-' + p.obligationId + '-D' + deal.nearDay + '-D' + deal.farDay,
      dealerRef: code + '-DLR-D' + p.day + '-' + deal.nearDay + '-' + deal.farDay + '-' + deal.usd,
      entity: p.entity, bank: p.bank, obligationId: p.obligationId, usd: deal.usd, tradeDay: p.day,
      nearDay: deal.nearDay, farDay: deal.farDay, nearSide: 'BUY', farSide: 'SELL',
      nearRate: indicativeRate(deal.nearDay), farRate: indicativeRate(deal.farDay), authorisedSignatory: sig, confirmedAt: timestamp || null,
      clientRef: p.approvalRef || null };
  }

  // ---------------------------------------------------------------- confirmation coming back
  var SHAPE = {
    common: { id: 'string', dealerRef: 'string', entity: 'string', bank: 'string', obligationId: 'string', usd: 'number',
      tradeDay: 'number', authorisedSignatory: 'string' },
    TERM_CHANGE_SWAP: { nearDay: 'number', farDay: 'number', nearRate: 'number', farRate: 'number' }
  };
  // Shape check for a postMessage payload or pasted text. Keeps known fields only; content is checked by validateConfirmation.
  function parseConfirmationPayload(x) {
    var obj = x;
    if (typeof x === 'string') {
      try { obj = JSON.parse(x); } catch (e) { return { ok: false, error: 'Not valid JSON: ' + e.message }; }
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, error: 'Expected one confirmation object.' };
    if (obj.simulated !== true) return { ok: false, error: 'Only simulated SIM-BANK confirmations are accepted (simulated: true).' };
    if (PRODUCTS.indexOf(obj.product) < 0) return { ok: false, error: 'Unknown product "' + obj.product + '".' };
    var spec = {}, k, bad = [];
    for (k in SHAPE.common) spec[k] = SHAPE.common[k];
    for (k in SHAPE[obj.product]) spec[k] = SHAPE[obj.product][k];
    var out = { simulated: true, product: obj.product };
    for (k in spec) {
      if (typeof obj[k] !== spec[k]) bad.push(k + ' (' + spec[k] + ')'); else out[k] = obj[k];
    }
    ['nearSide', 'farSide', 'confirmedAt', 'clientRef'].forEach(function (f) { if (typeof obj[f] === 'string') out[f] = obj[f]; });
    if (bad.length) return { ok: false, error: 'Confirmation is missing or has wrong types for: ' + bad.join(', ') + '.' };
    return { ok: true, confirmation: out };
  }

  // Validate (FXEngine.validateConfirmation) and record a term-change swap. A valid bank confirmation is a contract and is
  // recorded even when no internal approval matches it: opts.approval ('VERIFIED' | 'UNVERIFIED' | 'CONFLICT', from
  // FXWorkflow.classifyConfirmation) is stored with it and never sets or changes a decision. Settled datasets refuse.
  // Returns a NEW dataset; never mutates the input.
  function applyConfirmation(d, conf, opts) {
    opts = opts || {};
    var E = Eng();
    var v = E.validateConfirmation(conf, d, { purpose: 'term_change' });
    if (!v.valid) return { ok: false, error: 'INVALID', validation: v };
    if (d.settledPath) {
      return { ok: false, error: 'ALREADY_SETTLED', validation: v, message: 'This invoice is already settled (Path ' + d.settledPath + '); the confirmation is not recorded.' };
    }
    var data = clone(d), relink = null;
    var approval = opts.approval || 'UNVERIFIED';
    data.swapConfirmations = (data.swapConfirmations || []).concat([{ id: conf.id, product: conf.product, simulated: true,
      dealerRef: conf.dealerRef, entity: conf.entity, bank: conf.bank, obligationId: conf.obligationId, usd: conf.usd,
      tradeDay: conf.tradeDay, nearDay: conf.nearDay, farDay: conf.farDay, nearRate: conf.nearRate, farRate: conf.farRate,
      authorisedSignatory: conf.authorisedSignatory, confirmedAt: conf.confirmedAt || null, source: 'SIM-BANK platform (simulated)',
      clientRef: conf.clientRef || null, approval: approval, approvalNote: opts.approvalNote || null, channel: opts.channel || null }]);
    if (v.closesMismatch) relink = { usd: v.allocation.allocatedUsd, fromDay: conf.nearDay, toDay: conf.farDay };
    return { ok: true, data: data, validation: v, product: conf.product, id: conf.id, closesMismatch: !!v.closesMismatch,
      relink: relink, approval: approval };
  }

  var FXOpenAPI = {
    SCOPES: SCOPES, CONSENT_DAYS: CONSENT_DAYS, FEED_SCENARIOS: FEED_SCENARIOS, PRODUCTS: PRODUCTS, PORTAL_PAGE: PORTAL_PAGE, LIMITS: LIMITS,
    createConsentRequest: createConsentRequest, approveConsent: approveConsent, consentStatus: consentStatus,
    mockApiResponse: mockApiResponse, feedToRecords: feedToRecords, validateFeed: validateFeed, applyFeed: applyFeed,
    revokeBank: revokeBank, balances: balances, feedPostingChecks: feedPostingChecks,
    handoffPayload: handoffPayload, buildHandoffUrl: buildHandoffUrl, parseHandoff: parseHandoff,
    indicativeRate: indicativeRate, portalLimits: portalLimits, checkDeal: checkDeal, createConfirmation: createConfirmation,
    parseConfirmationPayload: parseConfirmationPayload, applyConfirmation: applyConfirmation, dayOf: dayOf, isoDate: isoDate
  };
  root.FXOpenAPI = FXOpenAPI;
  if (typeof module !== 'undefined' && module.exports) module.exports = FXOpenAPI;
})(typeof globalThis !== 'undefined' ? globalThis : this);
