// FXShield rate comparison (pure, SIMULATED). Classic script: defines window.FXQuotes. No DOM, no network, no clock.
// Quotes come from a local provider interface. The only provider in this offline build returns deterministic synthetic
// quotes for SIM-BANK-A and SIM-BANK-B (two timestamped snapshots). A future authorised provider would implement the
// same interface ({ id, label, simulated, snapshotCount, snapshot(i) } returning quote records of the shape below),
// and every record would still pass validateQuote() before use. There is no scraping and no network call here.
//
// Bank convention (as on Vietnamese bank rate tables): the bank's BUY rate is what the bank pays for USD (the company
// SELLS USD); the bank's SELL rate is what the bank charges for USD (the company BUYS USD).
// Price types: REFERENCE (benchmark, not dealable) · LISTED (published transfer/cash rate) · INDICATIVE (quote for
// information) · FIRM_SIMULATED (simulated firm quote with a validity window). A signed CONTRACT rate is never a quote.
(function (root) {
  'use strict';

  var PRICE_TYPES = ['LISTED', 'INDICATIVE', 'FIRM_SIMULATED'];
  var PRODUCTS = ['SPOT', 'FORWARD'];
  var DELIVERY = ['TRANSFER', 'CASH'];
  var BANKS = ['SIM-BANK-A', 'SIM-BANK-B'];
  // USD/VND plausibility band: 2020–2026 rates stayed within about 22,800–26,500; outside 20,000–35,000 is treated as a typo
  // (for example 2535 for 25350). This is an input check, not a market limit.
  var RATE_MIN = 20000, RATE_MAX = 35000;

  function q(id, bank, ts, product, delivery, valueDay, bankSide, priceType, rate, validUntil, extra) {
    var r = { id: id, provider: 'SIM-PROVIDER', simulated: true, bank: bank, pair: 'USD/VND', timestamp: ts, timeZone: '+07:00',
      source: 'Simulated provider (synthetic)', product: product, delivery: delivery, valueDay: valueDay, bankSide: bankSide,
      priceType: priceType, rate: rate, validUntil: validUntil, minUsd: 1000, maxUsd: 1000000 };
    for (var k in (extra || {})) r[k] = extra[k];
    return r;
  }
  var T1 = '2026-08-15T10:00:00+07:00', T2 = '2026-08-15T10:30:00+07:00';
  // Day 45 (15 Aug 2026). Spot value date = Day 47 (T+2, calendar days; no holiday calendar).
  var SNAPSHOTS = [
    { id: 'SNAP-1', day: 45, timestamp: T1, reference: { rate: 25390, label: 'Synthetic USD/VND reference (benchmark, not dealable)', timestamp: T1 },
      quotes: [
        q('Q1-A-BUY', 'SIM-BANK-A', T1, 'SPOT', 'TRANSFER', 47, 'BUY', 'LISTED', 25340, '2026-08-15T11:00:00+07:00'),
        q('Q1-A-SELL', 'SIM-BANK-A', T1, 'SPOT', 'TRANSFER', 47, 'SELL', 'LISTED', 25480, '2026-08-15T11:00:00+07:00'),
        q('Q1-B-BUY', 'SIM-BANK-B', T1, 'SPOT', 'TRANSFER', 47, 'BUY', 'LISTED', 25350, '2026-08-15T11:00:00+07:00'),
        q('Q1-B-SELL', 'SIM-BANK-B', T1, 'SPOT', 'TRANSFER', 47, 'SELL', 'LISTED', 25470, '2026-08-15T11:00:00+07:00'),
        q('Q1-A-CASH-BUY', 'SIM-BANK-A', T1, 'SPOT', 'CASH', 47, 'BUY', 'LISTED', 25320, '2026-08-15T11:00:00+07:00'),
        q('Q1-B-FWD-BUY', 'SIM-BANK-B', T1, 'FORWARD', 'TRANSFER', 60, 'BUY', 'INDICATIVE', 25420, '2026-08-15T11:00:00+07:00'),
        q('Q0-A-OLD-BUY', 'SIM-BANK-A', '2026-08-15T09:00:00+07:00', 'SPOT', 'TRANSFER', 47, 'BUY', 'FIRM_SIMULATED', 25360, '2026-08-15T09:15:00+07:00')
      ] },
    { id: 'SNAP-2', day: 45, timestamp: T2, reference: { rate: 25385, label: 'Synthetic USD/VND reference (benchmark, not dealable)', timestamp: T2 },
      quotes: [
        q('Q2-A-BUY', 'SIM-BANK-A', T2, 'SPOT', 'TRANSFER', 47, 'BUY', 'LISTED', 25335, '2026-08-15T11:30:00+07:00'),
        q('Q2-A-SELL', 'SIM-BANK-A', T2, 'SPOT', 'TRANSFER', 47, 'SELL', 'LISTED', 25475, '2026-08-15T11:30:00+07:00'),
        q('Q2-B-BUY', 'SIM-BANK-B', T2, 'SPOT', 'TRANSFER', 47, 'BUY', 'LISTED', 25355, '2026-08-15T11:30:00+07:00'),
        q('Q2-B-SELL', 'SIM-BANK-B', T2, 'SPOT', 'TRANSFER', 47, 'SELL', 'LISTED', 25465, '2026-08-15T11:30:00+07:00'),
        q('Q2-A-CASH-BUY', 'SIM-BANK-A', T2, 'SPOT', 'CASH', 47, 'BUY', 'LISTED', 25315, '2026-08-15T11:30:00+07:00'),
        q('Q2-B-FWD-BUY', 'SIM-BANK-B', T2, 'FORWARD', 'TRANSFER', 60, 'BUY', 'INDICATIVE', 25425, '2026-08-15T11:30:00+07:00')
      ] }
  ];
  var PROVIDERS = [{
    id: 'SIM-PROVIDER', label: 'Simulated quote provider (SIM-BANK-A, SIM-BANK-B)', simulated: true, snapshotCount: SNAPSHOTS.length,
    snapshot: function (i) { var s = SNAPSHOTS[Math.max(0, Math.min(SNAPSHOTS.length - 1, i || 0))]; return JSON.parse(JSON.stringify(s)); }
  }];

  // Sample local reference-quote CSV (synthetic) for the manual route.
  var SAMPLE_CSV = [
    'bank,timestamp,source,side,product,delivery,valueDay,priceType,rate,validUntil',
    'SIM-BANK-A,2026-08-15T10:05:00+07:00,Manual entry from SIM-BANK-A rate sheet (synthetic),BUY,SPOT,TRANSFER,47,LISTED,25345,2026-08-15T11:00:00+07:00',
    'SIM-BANK-B,2026-08-15T10:05:00+07:00,Manual entry from SIM-BANK-B rate sheet (synthetic),BUY,SPOT,TRANSFER,47,LISTED,25352,2026-08-15T11:00:00+07:00',
    'SIM-BANK-B,2026-08-15T10:05:00+07:00,Typo row (synthetic),BUY,SPOT,TRANSFER,47,LISTED,2535,2026-08-15T11:00:00+07:00'
  ].join('\n') + '\n';

  function ms(iso) { var t = Date.parse(iso); return isNaN(t) ? null : t; }
  function isoTz(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?([+-]\d{2}:\d{2}|Z)$/.test(s) && ms(s) != null; }

  // Validate one quote (manual entry, CSV row or a provider record). Returns { ok, quote, errors: [{field, code}] }.
  function validateQuote(raw, opts) {
    opts = opts || {};
    var e = [], x = raw || {};
    function err(f, c) { e.push({ field: f, code: c }); }
    var rate = typeof x.rate === 'number' ? x.rate : Number(String(x.rate == null ? '' : x.rate).replace(/,/g, ''));
    var vday = typeof x.valueDay === 'number' ? x.valueDay : (/^\d+$/.test(String(x.valueDay || '')) ? Number(x.valueDay) : null);
    var side = String(x.side || x.bankSide || '').toUpperCase();
    if (BANKS.indexOf(x.bank) < 0) err('bank', 'UNKNOWN_BANK');
    if (!isoTz(x.timestamp)) err('timestamp', 'TIMESTAMP_WITH_TIME_ZONE_REQUIRED');
    if (side !== 'BUY' && side !== 'SELL') err('side', 'SIDE_BUY_OR_SELL');
    var product = String(x.product || 'SPOT').toUpperCase(), delivery = String(x.delivery || 'TRANSFER').toUpperCase();
    if (PRODUCTS.indexOf(product) < 0) err('product', 'UNKNOWN_PRODUCT');
    if (DELIVERY.indexOf(delivery) < 0) err('delivery', 'UNKNOWN_DELIVERY');
    var pt = String(x.priceType || '').toUpperCase();
    if (PRICE_TYPES.indexOf(pt) < 0) err('priceType', 'PRICE_TYPE_LISTED_INDICATIVE_OR_FIRM_SIMULATED');
    if (!(isFinite(rate) && rate >= RATE_MIN && rate <= RATE_MAX)) err('rate', 'RATE_IMPLAUSIBLE');
    if (vday == null) err('valueDay', 'VALUE_DAY_REQUIRED');
    if (x.validUntil && !isoTz(x.validUntil)) err('validUntil', 'TIMESTAMP_WITH_TIME_ZONE_REQUIRED');
    if (!String(x.source || '').trim()) err('source', 'SOURCE_REQUIRED');
    if (e.length) return { ok: false, errors: e };
    return { ok: true, errors: [], quote: { id: x.id || ('MAN-' + x.bank + '-' + side + '-' + String(x.timestamp).slice(11, 16)), provider: opts.provider || 'MANUAL',
      simulated: true, manual: opts.provider !== 'SIM-PROVIDER', bank: x.bank, pair: 'USD/VND', timestamp: x.timestamp,
      timeZone: String(x.timestamp).slice(-6), source: String(x.source).trim(), product: product, delivery: delivery, valueDay: vday,
      bankSide: side, priceType: pt, rate: rate, validUntil: x.validUntil || null, minUsd: x.minUsd || 1000, maxUsd: x.maxUsd || 1000000 } };
  }
  function parseQuotesCsv(text) {
    var lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter(function (l) { return l.trim(); });
    if (lines.length < 2) return { ok: false, error: 'EMPTY', rows: [] };
    var head = lines[0].split(',').map(function (h) { return h.trim(); });
    var rows = lines.slice(1).map(function (l, i) {
      var cells = l.split(','), raw = {};
      head.forEach(function (h, k) { raw[h] = (cells[k] || '').trim(); });
      var v = validateQuote(raw);
      return { line: i + 2, raw: raw, ok: v.ok, quote: v.quote || null, errors: v.errors };
    });
    return { ok: true, rows: rows };
  }

  // Compare quotes for one purpose and amount. Only the relevant side is shown. Quotes that do not match the request
  // (product, delivery, value date, amount, currency, price type, time window, validity) are listed as excluded with
  // the reasons and are never put side by side with the others. No ranking and no "best bank": rows are in bank order
  // and the result states the difference on the selected amount, gross of fees (fees unknown).
  // input: { purpose: 'SELL_USD' | 'BUY_USD', amountUsd, product: 'SPOT', delivery: 'TRANSFER', valueDay, priceType, at, windowMinutes }
  function compare(input, quotes) {
    var side = input.purpose === 'SELL_USD' ? 'BUY' : 'SELL';
    var want = { product: input.product || 'SPOT', delivery: input.delivery || 'TRANSFER', valueDay: input.valueDay, priceType: input.priceType || 'LISTED' };
    var at = ms(input.at), win = (input.windowMinutes || 15) * 60000;
    var relevant = (quotes || []).filter(function (x) { return x.bankSide === side; });
    var rows = [], excluded = [];
    relevant.forEach(function (x) {
      var why = [];
      if (x.pair !== 'USD/VND') why.push('DIFFERENT_CURRENCY');
      if (x.product !== want.product) why.push('DIFFERENT_PRODUCT');
      if (x.delivery !== want.delivery) why.push(x.delivery === 'CASH' ? 'CASH_NOT_TRANSFER' : 'DIFFERENT_DELIVERY');
      if (want.valueDay != null && x.valueDay !== want.valueDay) why.push('DIFFERENT_VALUE_DATE');
      if (x.priceType !== want.priceType) why.push('DIFFERENT_PRICE_TYPE');
      if (input.amountUsd < x.minUsd || input.amountUsd > x.maxUsd) why.push('AMOUNT_OUT_OF_RANGE');
      if (at != null && x.validUntil && ms(x.validUntil) < at) why.push('EXPIRED');
      if (at != null && Math.abs(ms(x.timestamp) - at) > win) why.push('OUTSIDE_TIME_WINDOW');
      var vndAmt = Math.round(input.amountUsd * x.rate);
      if (why.length) excluded.push({ quote: x, reasons: why });
      else rows.push({ quote: x, vnd: vndAmt });
    });
    rows.sort(function (a, b) { return a.quote.bank < b.quote.bank ? -1 : (a.quote.bank > b.quote.bank ? 1 : 0); });
    var diff = null;
    if (rows.length >= 2) {
      var vals = rows.map(function (r) { return r.vnd; });
      diff = Math.max.apply(null, vals) - Math.min.apply(null, vals);
    }
    return { purpose: input.purpose, bankSide: side, amountUsd: input.amountUsd, rows: rows, excluded: excluded,
      differenceVnd: diff, gross: true, comparable: rows.length >= 2,
      basis: side === 'BUY' ? 'bank buying rate (company sells USD): VND received' : 'bank selling rate (company buys USD): VND paid' };
  }
  // What changed between two snapshots for the same bank/side/product/delivery/value day/price type.
  function diffSnapshots(a, b) {
    function key(x) { return [x.bank, x.bankSide, x.product, x.delivery, x.valueDay, x.priceType].join('|'); }
    var before = {}; (a.quotes || []).forEach(function (x) { before[key(x)] = x; });
    return (b.quotes || []).filter(function (x) { return before[key(x)]; }).map(function (x) {
      var o = before[key(x)];
      return { bank: x.bank, bankSide: x.bankSide, product: x.product, delivery: x.delivery, valueDay: x.valueDay, priceType: x.priceType,
        before: o.rate, after: x.rate, change: x.rate - o.rate, beforeAt: o.timestamp, afterAt: x.timestamp };
    });
  }

  var FXQuotes = { PRICE_TYPES: PRICE_TYPES, PROVIDERS: PROVIDERS, SAMPLE_CSV: SAMPLE_CSV,
    validateQuote: validateQuote, parseQuotesCsv: parseQuotesCsv, compare: compare, diffSnapshots: diffSnapshots };
  root.FXQuotes = FXQuotes;
  if (typeof module !== 'undefined' && module.exports) module.exports = FXQuotes;
})(typeof globalThis !== 'undefined' ? globalThis : this);
