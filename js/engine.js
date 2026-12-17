// FXShield finance engine. Pure functions only: no DOM, no network, no clock, no randomness.
// Classic script (no modules): defines window.FXEngine. Works on file:// and in Node (vm/require).
// Money is computed in integers (whole USD, whole VND); rounding happens only in fmt.* for display.
// Decision support only: the engine compares numbers; it never executes, pays or recommends.
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- constants
  var ENTITY = 'SYN-GARMENT';
  var BANKS = ['SIM-BANK-A', 'SIM-BANK-B'];
  var RATE_TYPES = ['REFERENCE', 'LISTED', 'INDICATIVE_FORWARD', 'EXECUTABLE_QUOTE', 'CONTRACT', 'BUDGET'];
  var TENOR_MIN = 3, TENOR_MAX = 365, HEDGE_BUFFER_DAYS = 7;
  // Max age (minutes) before a rate still in use is flagged STALE_RATE. CONTRACT/BUDGET never go stale.
  var STALE_MINUTES = { EXECUTABLE_QUOTE: 15, INDICATIVE_FORWARD: 1440, LISTED: 1440, REFERENCE: 1440 };
  var OWNER = {
    MATURITY_MISMATCH: 'Treasury accountant', LIQUIDITY_SHORTFALL: 'CFO', OVER_HEDGE: 'CFO',
    POSTING_DIFFERENCE: 'Treasury accountant', FEE_REVIEW: 'Treasury accountant', STALE_RATE: 'Treasury accountant',
    EXPECTED_RECEIPT_MISSING: 'Treasury accountant', SWAP_POSTED_WITHOUT_CONFIRMATION: 'Treasury accountant',
    DUPLICATE_POSTING: 'Treasury accountant', POSTING_MISSING: 'Treasury accountant', APPROVAL_UNVERIFIED: 'CFO',
    INTERBANK_TRANSFER_REQUIRED: 'Treasury accountant'
  };
  var SEVERITY_RANK = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  var GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

  // ---------------------------------------------------------------- small helpers
  function vnd(usd, rate) { return Math.round(usd * rate); }          // integer VND
  function roundRate(r) { return Math.round(r * 10000) / 10000; }      // strip float noise from derived rates
  function sum(list, f) { var t = 0; for (var i = 0; i < list.length; i++) t += f(list[i]); return t; }
  function oblSign(o) { return o.direction === 'PAYABLE' ? -1 : 1; }  // + = USD comes in
  function ceil1000(x) { return Math.ceil(x / 1000 - 1e-9) * 1000; }
  function floor1000(x) { return Math.floor(x / 1000 + 1e-9) * 1000; }
  function uniq(list) { var o = []; list.forEach(function (x) { if (x != null && o.indexOf(x) < 0) o.push(x); }); return o; }
  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function minutesBetween(a, b) { return (Date.parse(b) - Date.parse(a)) / 60000; }

  // Rate finder: looks up rate records by `use` and day. Scenario (future, unfixed) rates are moved by `shift`
  // (fraction, e.g. -0.019) for stress tests; observed/fixed rates (forward, swap) are never moved.
  // The benchmark is moved by the shift; a bank rate keeps its fixed spread in points to the moved benchmark
  // (e.g. conversion 50 points below), so the spread is not scaled.
  // overrides = { 'conversion:75': 25340 } replaces one rate (sensitivity views); the record id is kept for tracing.
  function rateFinder(d, shift, overrides) {
    shift = shift || 0;
    function rec(use, day) {
      return (d.rates || []).filter(function (x) { return x.use === use && x.day === day; })[0] || null;
    }
    function get(use, day) {
      var r = rec(use, day);
      if (!r) return null;
      if (overrides && overrides[use + ':' + day] != null) return { id: r.id, rate: overrides[use + ':' + day], bank: r.bank || null, type: r.type, overridden: true };
      var value = r.rate;
      if (r.scenario && shift) {
        var bm = use === 'benchmark' ? null : rec('benchmark', day);
        value = bm ? roundRate(roundRate(bm.rate * (1 + shift)) + (r.rate - bm.rate))
                   : roundRate(r.rate * (1 + shift));
      }
      return { id: r.id, rate: value, bank: r.bank || null, type: r.type };
    }
    return { get: get, bench: function (day) { var r = get('benchmark', day); return r ? r.rate : null; } };
  }

  // ---------------------------------------------------------------- exposure
  function buildExposure(d) {
    var obls = d.obligations || [], fwds = d.forwards || [];
    var rec = sum(obls, function (o) { return o.direction === 'PAYABLE' ? 0 : o.usd; });
    var pay = sum(obls, function (o) { return o.direction === 'PAYABLE' ? o.usd : 0; });
    var net = rec - pay;
    var hedged = sum(fwds, function (f) { return f.side === 'SELL' ? f.usd : -f.usd; });
    var byObligation = obls.map(function (o) {
      var h = sum(fwds.filter(function (f) { return f.obligationId === o.id; }), function (f) { return f.usd; });
      return { id: o.id, direction: o.direction, usd: o.usd, hedgedUsd: h, residualUsd: o.usd - h,
        coverPct: o.usd ? h * 100 / o.usd : 0, budgetRate: o.budgetRate, budgetVnd: vnd(o.usd, o.budgetRate) };
    });
    return {
      receivableUsd: rec, payableUsd: pay, netUsd: net, hedgedUsd: hedged,
      coverPct: net !== 0 ? hedged * 100 / net : 0,
      residualUsd: net - hedged,
      budgetVnd: sum(obls, function (o) { return oblSign(o) * vnd(o.usd, o.budgetRate); }),
      byObligation: byObligation
    };
  }

  // ---------------------------------------------------------------- ladder
  // Cumulative USD balance (all banks) per dated event. Same day: inflows before outflows.
  // opts.openingBalances = { USD, VND } (default 0), e.g. from Open Banking balances.
  // Recorded (validated) term-change swaps are contracted cash flows: near leg buys USD, far leg sells it, so a confirmed
  // swap re-links the mismatched USD from the forward day to the new receipt day.
  // opts.extraEvents = [{ day, usd, type, sourceId }] for what-if views (e.g. a receipt that did not arrive).
  function buildLadder(d, opts) {
    var ob = (opts && opts.openingBalances) || {};
    var opening = ob.USD || 0, openingVnd = ob.VND || 0;
    var ev = [];
    (d.obligations || []).forEach(function (o) {
      o.schedule.forEach(function (s) {
        ev.push({ day: s.day, usd: oblSign(o) * s.usd, type: o.direction === 'PAYABLE' ? 'PAYMENT' : 'RECEIPT',
          sourceId: s.id, obligationId: o.id, bank: s.receivingBank || s.payingBank || null });
      });
    });
    (d.forwards || []).forEach(function (f) {
      ev.push({ day: f.valueDay, usd: f.side === 'SELL' ? -f.usd : f.usd,
        type: f.side === 'SELL' ? 'FWD_DELIVERY' : 'FWD_RECEIPT', sourceId: f.id, obligationId: f.obligationId || null, bank: f.bank });
    });
    (d.swapConfirmations || []).forEach(function (c) {
      ev.push({ day: c.nearDay, usd: c.usd, type: 'SWAP_NEAR', sourceId: c.id, obligationId: c.obligationId || null, bank: c.bank });
      ev.push({ day: c.farDay, usd: -c.usd, type: 'SWAP_FAR', sourceId: c.id, obligationId: c.obligationId || null, bank: c.bank });
    });
    ((opts && opts.extraEvents) || []).forEach(function (x) {
      ev.push({ day: x.day, usd: x.usd, type: x.type || 'WHAT_IF', sourceId: x.sourceId || 'WHAT-IF', obligationId: x.obligationId || null, bank: x.bank || null });
    });
    ev.sort(function (a, b) {
      if (a.day !== b.day) return a.day - b.day;
      if ((a.usd >= 0) !== (b.usd >= 0)) return a.usd >= 0 ? -1 : 1;
      return a.sourceId < b.sourceId ? -1 : 1;
    });
    var bal = opening, days = [], minBal = opening;
    ev.forEach(function (e) {
      bal += e.usd; e.balanceUsd = bal; if (bal < minBal) minBal = bal;
      var last = days[days.length - 1];
      if (!last || last.day !== e.day) { last = { day: e.day, inflowUsd: 0, outflowUsd: 0, balanceUsd: 0, sourceIds: [] }; days.push(last); }
      if (e.usd >= 0) last.inflowUsd += e.usd; else last.outflowUsd += -e.usd;
      last.balanceUsd = bal;
      last.sourceIds = uniq(last.sourceIds.concat([e.obligationId, e.sourceId]));
    });
    days.forEach(function (x) { x.shortfall = x.balanceUsd < 0; });
    return {
      openingUsd: opening, openingVnd: openingVnd, events: ev, days: days, minBalanceUsd: minBal,
      shortfalls: days.filter(function (x) { return x.shortfall; }).map(function (x) {
        return { day: x.day, usd: -x.balanceUsd, sourceIds: x.sourceIds };
      })
    };
  }

  // USD position per bank (same events as the ladder plus recorded USD transfers between the company's own accounts).
  // A bank that goes negative while the company as a whole is not needs a transfer; FXShield never assumes one.
  // Events without a bank (e.g. an imported schedule line with no receiving bank) sit in UNASSIGNED.
  function bankPositions(d, opts) {
    var L = buildLadder(d, opts), open = {}, fed = {};
    Object.keys(d.feeds || {}).forEach(function (b) {
      fed[b] = true;
      (d.feeds[b].accounts || []).forEach(function (a) { if (a.currency === 'USD') open[b] = (open[b] || 0) + a.balance; });
    });
    (d.usdBalances || []).forEach(function (x) { if (!fed[x.bank]) open[x.bank] = (open[x.bank] || 0) + (x.usd || 0); });
    var ev = L.events.map(function (e) { return { day: e.day, usd: e.usd, bank: e.bank || 'UNASSIGNED', sourceId: e.sourceId }; });
    (d.postings || []).forEach(function (p) {
      if (p.kind === 'TRANSFER' && p.usd) ev.push({ day: p.day, usd: p.usd, bank: p.bank, sourceId: p.id, transfer: true });
    });
    ev.sort(function (a, b) { return a.day - b.day || ((a.usd >= 0) === (b.usd >= 0) ? 0 : (a.usd >= 0 ? -1 : 1)); });
    var bal = {}, total = 0, byDay = {}, banks = {};
    Object.keys(open).forEach(function (b) { bal[b] = open[b]; total += open[b]; banks[b] = true; });
    var days = uniq(ev.map(function (e) { return e.day; }));
    var out = [];
    days.forEach(function (day) {
      var prev = clone(bal);
      ev.filter(function (e) { return e.day === day; }).forEach(function (e) {
        banks[e.bank] = true; bal[e.bank] = (bal[e.bank] || 0) + e.usd; total += e.usd;
      });
      byDay[day] = { total: total, banks: clone(bal) };
      if (total < 0) return; // a company-wide shortfall is reported as LIQUIDITY_SHORTFALL
      Object.keys(bal).forEach(function (b) {
        var increase = Math.min(prev[b] || 0, 0) - bal[b]; // only a deficit created on this day, not one carried forward
        if (bal[b] < 0 && increase > 0 && b !== 'UNASSIGNED') {
          var from = Object.keys(bal).filter(function (x) { return x !== b && bal[x] > 0; });
          out.push({ day: day, toBank: b, usd: increase, fromBanks: from,
            sourceIds: uniq(ev.filter(function (e) { return e.day === day; }).map(function (e) { return e.sourceId; })) });
        }
      });
    });
    return { byDay: byDay, banks: Object.keys(banks).sort(), transfersNeeded: out };
  }

  // ---------------------------------------------------------------- maturity rules
  // Forward SELL deliveries that are due before the matching USD receipts arrive.
  function computeMismatches(d) {
    var out = [];
    (d.obligations || []).forEach(function (o) {
      if (o.direction === 'PAYABLE') return;
      var fwds = (d.forwards || []).filter(function (f) { return f.obligationId === o.id && f.side === 'SELL'; })
        .sort(function (a, b) { return a.valueDay - b.valueDay; });
      var fwdCum = 0, prior = 0;
      fwds.forEach(function (f) {
        fwdCum += f.usd;
        var rcvCum = sum(o.schedule.filter(function (s) { return s.day <= f.valueDay; }), function (s) { return s.usd; });
        var gap = Math.max(0, fwdCum - rcvCum) - prior;
        if (gap > 0) {
          prior += gap;
          out.push({ obligationId: o.id, forwardId: f.id, bank: f.bank, day: f.valueDay, usd: gap,
            newReceiptDay: swapFarLegDay(o, f),
            changeIds: (o.changeHistory || []).map(function (c) { return c.id; }) });
        }
      });
    });
    return out;
  }
  function newHedgeMaturityDay(schedule) {
    return Math.max.apply(null, schedule.map(function (s) { return s.day; })) + HEDGE_BUFFER_DAYS;
  }
  function swapFarLegDay(obligation, forward) {
    var later = obligation.schedule.filter(function (s) { return s.day > forward.valueDay; }).map(function (s) { return s.day; });
    return later.length ? Math.min.apply(null, later) : null;
  }
  function tenorOk(days) { return typeof days === 'number' && days % 1 === 0 && days >= TENOR_MIN && days <= TENOR_MAX; }
  // Deliverable USD = receipts scheduled on or before the hedge maturity day; `override` (user input) wins.
  function deliverableUsd(d, day, override) {
    if (override != null) return override;
    return sum(d.obligations || [], function (o) {
      return o.direction === 'PAYABLE' ? 0 : sum(o.schedule.filter(function (s) { return s.day <= day; }), function (s) { return s.usd; });
    });
  }

  // ---------------------------------------------------------------- settlement
  function fail(code, message, extra) {
    var r = { ok: false, error: code, message: message };
    if (extra) for (var k in extra) r[k] = extra[k];
    return r;
  }

  // pathId: 'A' = spot cover on the forward date (no action), 'B' = term-change swap via bank,
  // 'NONE' = no mismatch handling. opts.shift = scenario move applied to scenario rates.
  function settle(d, pathId, opts) {
    opts = opts || {};
    var R = rateFinder(d, opts.shift || 0, opts.overrides);
    var legs = [], usedIds = {};
    function legId(base) { var id = base, n = 2; while (usedIds[id]) id = base + '-' + (n++); usedIds[id] = true; return id; }
    function addLeg(id, kind, side, usd, rate, day, bank, rateId) {
      var bm = R.bench(day);
      if (bm == null) return fail('MISSING_BENCHMARK', 'No benchmark rate for Day ' + day + '.', { day: day });
      var sign = side === 'SELL' ? 1 : -1;
      legs.push({ id: legId(id), kind: kind, side: side, usd: usd, rate: rate, day: day, bank: bank, rateId: rateId || null,
        vnd: sign * vnd(usd, rate), benchmarkRate: bm, effectVnd: sign * (vnd(usd, rate) - vnd(usd, bm)) });
      return null;
    }
    var err, i;
    var fwds = d.forwards || [];
    for (i = 0; i < fwds.length; i++) {
      err = addLeg(fwds[i].id, 'forward', fwds[i].side, fwds[i].usd, fwds[i].rate, fwds[i].valueDay, fwds[i].bank, fwds[i].rateId);
      if (err) return err;
    }
    var mism = computeMismatches(d), pathApplied = false;
    if (mism.length) {
      if (pathId !== 'A' && pathId !== 'B') {
        return fail('SHORTFALL_UNRESOLVED', 'A maturity mismatch of USD ' + groupNum(sum(mism, function (x) { return x.usd; }), 0) +
          ' is open: choose Path A or Path B before settling.', { mismatches: mism });
      }
      for (i = 0; i < mism.length; i++) {
        var x = mism[i];
        if (pathId === 'A') {
          var q = R.get('spot_buy', x.day);
          if (!q) return fail('MISSING_RATE', 'No spot quote for Day ' + x.day + '.', { day: x.day });
          err = addLeg('SPOT-D' + x.day, 'spot', 'BUY', x.usd, q.rate, x.day, q.bank, q.id);
        } else {
          if (x.newReceiptDay == null) return fail('NO_NEW_RECEIPT_DAY', 'No later receipt to set the swap far leg.', { day: x.day });
          var sc = confirmedSwapFor(d, x); // a validated confirmation fixes the swap terms
          var near = sc ? { id: sc.id, rate: sc.nearRate, bank: sc.bank } : R.get('swap_near', x.day);
          var far = sc ? { id: sc.id, rate: sc.farRate, bank: sc.bank } : R.get('swap_far', x.newReceiptDay);
          if (!near || !far) return fail('MISSING_RATE', 'No term-change swap quote for Day ' + x.day + '/' + x.newReceiptDay + '.');
          err = addLeg('SWAP-NEAR-D' + x.day, 'swap', 'BUY', x.usd, near.rate, x.day, near.bank, near.id) ||
                addLeg('SWAP-FAR-D' + x.newReceiptDay, 'swap', 'SELL', x.usd, far.rate, x.newReceiptDay, far.bank, far.id);
        }
        if (err) return err;
      }
      pathApplied = true;
    }
    // Net USD per day after receipts/payments and legs. Surplus USD is converted to VND on the day it arrives, except
    // the USD that a later delivery on the same path still needs (kept as USD, never converted automatically).
    var net = {};
    function add(day, usd) { net[day] = (net[day] || 0) + usd; }
    (d.obligations || []).forEach(function (o) { o.schedule.forEach(function (s) { add(s.day, oblSign(o) * s.usd); }); });
    legs.forEach(function (l) { add(l.day, l.side === 'SELL' ? -l.usd : l.usd); });
    var days = Object.keys(net).map(Number).sort(function (a, b) { return a - b; });
    var carry = 0, reserved = [];
    for (i = 0; i < days.length; i++) {
      var day = days[i];
      carry += net[day];
      if (carry < 0) return fail('SHORTFALL_UNRESOLVED', 'USD ' + groupNum(-carry, 0) + ' short on Day ' + day + '.', { day: day });
      var need = 0, run = 0;
      for (var j = i + 1; j < days.length; j++) { run += net[days[j]]; if (-run > need) need = -run; }
      var convUsd = carry - need;
      if (need > 0 && carry > 0) reserved.push({ day: day, usd: Math.min(carry, need) });
      if (convUsd > 0) {
        var c = R.get('conversion', day);
        if (!c) return fail('MISSING_RATE', 'No conversion rate for Day ' + day + '.', { day: day });
        err = addLeg('CONV-D' + day, 'conversion', 'SELL', convUsd, c.rate, day, c.bank, c.id);
        if (err) return err;
        carry -= convUsd;
      }
    }
    var charges = clone(d.charges || []);
    var expectedVnd = sum(legs, function (l) { return l.vnd; }) - sum(charges, function (c) { return c.vnd; });

    // Bank postings are matched per leg by reference AND bank. A leg with no posting is MISSING only when that bank's
    // data covers the leg's day; before the day it is NOT_DUE; after it, without data from that bank, AWAITING_DATA
    // (a pending connection, never a loss). Two postings for one leg = DUPLICATE.
    var postings = d.postings || [];
    var asOfDay = d.asOf ? d.asOf.day : null;
    var items = legs.map(function (l) {
      return { ref: l.id, kind: 'FX', legKind: l.kind, usd: l.usd, rate: l.rate, day: l.day, bank: l.bank, expectedVnd: l.vnd, label: null };
    }).concat(charges.map(function (c) {
      return { ref: c.id, kind: 'CHARGE', usd: 0, rate: null, day: c.day, bank: c.bank, expectedVnd: -c.vnd, label: c.description };
    }));
    var referenced = {};
    var checks = items.map(function (it) {
      var ps = postings.filter(function (x) { return x.ref === it.ref && (!it.bank || !x.bank || x.bank === it.bank); });
      ps.forEach(function (p) { referenced[p.id] = true; });
      // No double counting: a second posting for the same leg is held out of every total (duplicateVnd) and flagged
      // DUPLICATE_POSTING until the bank explains it; only the first posting counts.
      var posted = ps.length ? ps[0].vnd : null;
      var duplicateVnd = ps.length > 1 ? sum(ps.slice(1), function (p) { return p.vnd; }) : 0;
      var diff = posted == null ? null : posted - it.expectedVnd;
      var obs = it.bank ? observedThroughDay(d, it.bank) : null;
      var status;
      if (ps.length > 1) status = 'DUPLICATE';
      else if (ps.length === 1) status = diff === 0 ? 'MATCHED' : 'DIFFERENCE';
      else if (obs != null && obs >= it.day) status = 'MISSING';
      else if (asOfDay == null || it.day >= asOfDay) status = 'NOT_DUE';
      else status = 'AWAITING_DATA';
      return { ref: it.ref, kind: it.kind, legKind: it.legKind || null, usd: it.usd, rate: it.rate, day: it.day, bank: it.bank,
        expectedVnd: it.expectedVnd, postedVnd: posted, diffVnd: diff, duplicateVnd: duplicateVnd, status: status,
        postingId: ps.length ? ps[0].id : null, postingIds: ps.map(function (p) { return p.id; }),
        description: ps.length ? ps[0].description : it.label, simulated: ps.length === 0 };
    });
    var benchmarks = {};
    days.forEach(function (dd) { var b = R.bench(dd); if (b != null) benchmarks[dd] = b; });
    var realCount = checks.filter(function (c) { return c.postedVnd != null; }).length;
    var open = checks.filter(function (c) { return c.status === 'MISSING' || c.status === 'AWAITING_DATA' || c.status === 'NOT_DUE'; });
    var kind = (!realCount && checks.every(function (c) { return c.status === 'NOT_DUE'; })) ? 'PROJECTED' : (open.length ? 'PARTIAL' : 'ACTUAL');
    var recorded = sum(checks, function (c) { return c.postedVnd || 0; });
    var coverage = dataCoverage(d, checks);
    return {
      ok: true, path: pathId, pathApplied: pathApplied, shift: opts.shift || 0,
      legs: legs, charges: charges, benchmarks: benchmarks, reservedUsd: reserved,
      expectedVnd: expectedVnd,
      outcomeKind: kind,
      recordedVnd: recorded,
      // PROJECTED: the projection itself; ACTUAL: what the banks posted; PARTIAL: no final figure (null).
      bankRecordedVnd: kind === 'PROJECTED' ? expectedVnd : (kind === 'ACTUAL' ? recorded : null),
      observedVnd: recorded,
      outstandingExpectedVnd: sum(open, function (c) { return c.expectedVnd; }),
      coverage: coverage,
      postingsSource: realCount ? 'bank' : 'simulated',
      postingChecks: checks,
      unmatchedPostings: postings.filter(function (p) { return !referenced[p.id] && p.vnd !== 0; }).map(function (p) { return p.id; })
    };
  }

  // Which banks must report before the result is final, and what FXShield has from each. Expected banks = banks of the
  // settlement legs, charges and scheduled receipts up to the last leg day. Status per bank:
  // RECEIVED (data covers the last day needed) / NOT_YET_DUE (the as-of day is not past that day) / STALE (data stops
  // before that day) / NOT_RECEIVED (no data at all) / REVOKED / EXPIRED (consent ended and nothing else covers it).
  function dataCoverage(d, checks) {
    var asOfDay = d.asOf ? d.asOf.day : null, needed = {}, lastLeg = null;
    checks = checks || [];
    checks.forEach(function (c) {
      if (!c.bank) return;
      needed[c.bank] = Math.max(needed[c.bank] == null ? -1 : needed[c.bank], c.day);
      lastLeg = lastLeg == null ? c.day : Math.max(lastLeg, c.day);
    });
    (d.obligations || []).forEach(function (o) {
      o.schedule.forEach(function (s) {
        var b = s.receivingBank || s.payingBank;
        if (b && (lastLeg == null || s.day <= lastLeg)) needed[b] = Math.max(needed[b] == null ? -1 : needed[b], s.day);
      });
    });
    var banks = Object.keys(needed).sort().map(function (bank) {
      var obs = observedThroughDay(d, bank), need = needed[bank];
      var c = d.consents && d.consents[bank];
      var revoked = !!(c && (c.status === 'REVOKED' || c.revokedAt));
      var expired = !!(c && !revoked && asOfDay != null && asOfDay > c.expiresDay);
      var source = (d.feeds && d.feeds[bank]) ? 'FEED' : ((d.statementObserved && d.statementObserved[bank] != null) ? 'STATEMENT'
        : ((d.postings || []).some(function (p) { return p.bank === bank; }) ? 'DATASET' : null));
      var status;
      if (obs != null && obs >= need) status = 'RECEIVED';
      else if (asOfDay != null && asOfDay <= need) status = 'NOT_YET_DUE';
      else if (!source && revoked) status = 'REVOKED';
      else if (!source && expired) status = 'EXPIRED';
      else if (obs == null) status = 'NOT_RECEIVED';
      else status = 'STALE';
      var legsHere = checks.filter(function (x) { return x.bank === bank; });
      return { bank: bank, neededThroughDay: need, observedThroughDay: obs, source: source, status: status,
        legs: legsHere.map(function (x) { return x.ref; }),
        missingRefs: legsHere.filter(function (x) { return x.status === 'MISSING'; }).map(function (x) { return x.ref; }),
        awaitingRefs: legsHere.filter(function (x) { return x.status === 'AWAITING_DATA'; }).map(function (x) { return x.ref; }) };
    });
    var received = banks.filter(function (b) { return b.status === 'RECEIVED'; }).length;
    return { banks: banks, expectedCount: banks.length, receivedCount: received,
      complete: banks.length > 0 && received === banks.length,
      due: banks.some(function (b) { return b.status !== 'NOT_YET_DUE'; }),
      missing: banks.filter(function (b) { return b.status !== 'RECEIVED' && b.status !== 'NOT_YET_DUE'; }).map(function (b) { return b.bank; }) };
  }

  // Sensitivity of both paths to one unfixed rate (default: the delayed-receipt conversion rate), all else fixed.
  // Values come from settle() with that rate replaced, so they follow the cash flows. The crossing rate (where both
  // paths give the same VND) is solved from the two linear outcomes; null when the lines are parallel.
  function conversionSensitivity(d, opts) {
    opts = opts || {};
    var mism = computeMismatches(d);
    if (!mism.length) return { ok: false, error: 'NO_MISMATCH' };
    var day = opts.day != null ? opts.day : mism[0].newReceiptDay;
    var rates = opts.rates || [25100, 25200, 25300, 25340, 25400, 25500];
    function val(path, r) { var o = {}; o['conversion:' + day] = r; var s = settle(d, path, { overrides: o }); return s.ok ? s.expectedVnd : null; }
    var rows = rates.map(function (r) { return { rate: r, aVnd: val('A', r), bVnd: val('B', r) }; });
    var r1 = rates[0], r2 = rates[rates.length - 1];
    var a1 = val('A', r1), a2 = val('A', r2), b1 = val('B', r1), b2 = val('B', r2), crossing = null;
    if ([a1, a2, b1, b2].every(function (x) { return x != null; })) {
      var sa = (a2 - a1) / (r2 - r1), sb = (b2 - b1) / (r2 - r1);
      if (Math.abs(sa - sb) > 1e-9) {
        var x = r1 + (b1 - a1) / (sa - sb);
        crossing = { rate: roundRate(x), vnd: Math.round(a1 + sa * (x - r1)), slopeAUsd: Math.round(sa), slopeBUsd: Math.round(sb) };
      }
    }
    return { ok: true, day: day, rows: rows, crossing: crossing,
      held: { spotDay: mism[0].day, note: 'Only the Day ' + day + ' conversion rate varies; spot, swap legs, forward and charges keep their values.' } };
  }

  // ---------------------------------------------------------------- variance bridge
  // budget + market + forward + swap + spread + fees = explained; residual = bank-recorded - explained.
  function varianceBridge(d, s) {
    if (!s || !s.ok) return fail('NO_SETTLEMENT', 'Settlement is not available: ' + (s ? s.error : 'none') + '.');
    var budget = 0, market = 0;
    for (var i = 0; i < (d.obligations || []).length; i++) {
      var o = d.obligations[i], sg = oblSign(o);
      budget += sg * vnd(o.usd, o.budgetRate);
      for (var j = 0; j < o.schedule.length; j++) {
        var sc = o.schedule[j], bm = s.benchmarks[sc.day];
        if (bm == null) return fail('MISSING_BENCHMARK', 'No benchmark rate for Day ' + sc.day + '.', { day: sc.day });
        market += sg * (vnd(sc.usd, bm) - vnd(sc.usd, o.budgetRate));
      }
    }
    function eff(kinds) { return sum(s.legs.filter(function (l) { return kinds.indexOf(l.kind) >= 0; }), function (l) { return l.effectVnd; }); }
    var comp = {
      market: market,
      forward: eff(['forward']),
      swap: eff(['swap']),
      spread: eff(['spot', 'conversion']),
      fees: -sum(s.charges, function (c) { return c.vnd; })
    };
    var explained = budget + comp.market + comp.forward + comp.swap + comp.spread + comp.fees;
    var final = s.bankRecordedVnd != null;
    return {
      ok: true, path: s.path, budgetVnd: budget, components: comp, explainedVnd: explained,
      outcomeKind: s.outcomeKind || null, complete: final,
      // PARTIAL bank data: no bank-recorded total and no residual (a pending source is not an unexplained difference).
      bankRecordedVnd: s.bankRecordedVnd, residualVnd: final ? s.bankRecordedVnd - explained : null,
      modelGapVnd: s.expectedVnd - explained // 0 when the model fully explains its own computed actual
    };
  }

  // ---------------------------------------------------------------- exceptions
  // A swap confirmation closes a mismatch when it covers the same obligation, near day = forward day,
  // far day = new receipt day, and at least the mismatched USD. (Validation of the confirmation itself: Prompt 4.)
  function confirmedSwapFor(d, m) {
    return (d.swapConfirmations || []).filter(function (c) {
      return c.obligationId === m.obligationId && c.nearDay === m.day && c.farDay === m.newReceiptDay && c.usd >= m.usd;
    })[0] || null;
  }
  function swapConfirmed(d, m) { return !!confirmedSwapFor(d, m); }
  // Last day for which FXShield has seen a bank's account activity: connected Open API feed, imported statement,
  // or (for datasets that already hold bank postings) the latest posting day. null = bank not observed.
  function observedThroughDay(d, bank) {
    var days = [];
    var f = d.feeds && d.feeds[bank];
    if (f && f.observedThroughDay != null) days.push(f.observedThroughDay);
    if (d.statementObserved && d.statementObserved[bank] != null) days.push(d.statementObserved[bank]);
    (d.postings || []).forEach(function (p) { if (p.bank === bank) days.push(p.day); });
    return days.length ? Math.max.apply(null, days) : null;
  }
  // Scheduled USD receipts vs RECEIPT postings (ref = invoice id) at the receiving bank on the scheduled day.
  // MATCHED / MISSING (due and observed, not received in full) / NOT_DUE (after the observed day) / NOT_OBSERVED.
  function receiptMatches(d) {
    var out = [];
    (d.obligations || []).forEach(function (o) {
      if (o.direction === 'PAYABLE') return;
      o.schedule.forEach(function (s) {
        var bank = s.receivingBank || null;
        var posts = (d.postings || []).filter(function (p) {
          return p.kind === 'RECEIPT' && p.ref === o.id && p.day === s.day && (!bank || p.bank === bank);
        });
        var received = sum(posts, function (p) { return p.usd; });
        var obs = bank ? observedThroughDay(d, bank)
          : BANKS.map(function (b) { return observedThroughDay(d, b); }).reduce(function (m, x) { return x == null ? m : (m == null ? x : Math.max(m, x)); }, null);
        var status = received >= s.usd ? 'MATCHED' : (obs == null ? 'NOT_OBSERVED' : (s.day > obs ? 'NOT_DUE' : 'MISSING'));
        out.push({ obligationId: o.id, scheduleId: s.id, day: s.day, usd: s.usd, bank: bank, receivedUsd: received,
          missingUsd: status === 'MISSING' ? s.usd - received : 0, status: status, observedThroughDay: obs,
          postingIds: posts.map(function (p) { return p.id; }) });
      });
    });
    return out;
  }
  function allSwapsConfirmed(d) {
    var mism = computeMismatches(d);
    return mism.length > 0 && mism.every(function (m) { return swapConfirmed(d, m); });
  }
  function makeException(type, severity, x) {
    var e = { id: type + '-' + (x.sourceIds[0] || 'X') + '-D' + x.day, type: type, severity: severity,
      usd: x.usd, vnd: x.vnd, day: x.day, sourceIds: x.sourceIds, owner: OWNER[type],
      status: x.status || 'OPEN', message: x.message, action: x.action };
    for (var k in x) if (!(k in e)) e[k] = x[k];
    return e;
  }
  // opts.settlement = chosen settlement; opts.openingBalances = { USD, VND } passed to buildLadder.
  function detectExceptions(d, opts) {
    opts = opts || {};
    var out = [];
    var R = rateFinder(d, 0);
    var settlement = opts.settlement ||
      ((d.postings && d.postings.length && d.settledPath) ? settle(d, d.settledPath) : null);
    var resolvedBy = (settlement && settlement.ok && settlement.pathApplied) ? settlement.path : null;
    // Approval is not execution. The mismatch closes only on evidence that the USD was actually provided:
    // Path A = a bank posting of the spot purchase (ref SPOT-D<day>); Path B = a validated swap confirmation
    // (a contracted cash flow already in the ladder). Approved but not executed: PLAN_APPROVED (still open).
    // Path B requested, no confirmation yet: AWAITING_BANK_CONFIRMATION (still open).
    var mismAll = computeMismatches(d);
    var spotEvidence = mismAll.length > 0 && mismAll.every(function (m) {
      return (d.postings || []).some(function (p) { return p.ref === 'SPOT-D' + m.day && p.usd > 0; });
    });
    var swapEvidence = allSwapsConfirmed(d);
    var mismatchStatus = 'OPEN';
    if (spotEvidence || swapEvidence) mismatchStatus = 'RESOLVED';
    else if (resolvedBy === 'A') mismatchStatus = 'PLAN_APPROVED';
    else if (resolvedBy === 'B') mismatchStatus = 'AWAITING_BANK_CONFIRMATION';
    if (mismatchStatus === 'RESOLVED') resolvedBy = swapEvidence ? 'B' : 'A';
    var mismatchSeverity = (mismatchStatus === 'AWAITING_BANK_CONFIRMATION' || mismatchStatus === 'PLAN_APPROVED') ? 'MEDIUM' : 'HIGH';
    var asOfDayX = d.asOf ? d.asOf.day : null;
    var evidenceIds = spotEvidence ? (d.postings || []).filter(function (p) { return /^SPOT-D/.test(p.ref) && p.usd > 0; }).map(function (p) { return p.id; })
      : (swapEvidence ? (d.swapConfirmations || []).map(function (c) { return c.id; }) : []);
    function vndAt(usd, day, fallbackRate) {
      var bm = R.bench(day);
      return bm != null ? vnd(usd, bm) : (fallbackRate ? vnd(usd, fallbackRate) : null);
    }
    function push(type, severity, x) { out.push(makeException(type, severity, x)); }
    var resolvedText = mismatchStatus === 'RESOLVED' ? ' Covered via Path ' + resolvedBy + ' (evidence ' + evidenceIds.join(', ') + ').'
      : (mismatchStatus === 'AWAITING_BANK_CONFIRMATION' ? ' Path B: swap requested from bank; closes when a validated swap confirmation is received from the bank platform.'
      : (mismatchStatus === 'PLAN_APPROVED' ? ' Path A approved: spot purchase planned for Day ' + (mismAll[0] && mismAll[0].day) + '; the gap stays open until the bank posts the purchase.' : ''));
    var caseIdOf = function (m) { return 'CASE-' + m.obligationId + '-D' + m.day; };

    mismAll.forEach(function (m) {
      var f = (d.forwards || []).filter(function (x) { return x.id === m.forwardId; })[0];
      push('MATURITY_MISMATCH', mismatchSeverity, {
        usd: m.usd, vnd: vndAt(m.usd, m.day, f && f.rate), day: m.day,
        sourceIds: uniq([m.obligationId, m.forwardId].concat(m.changeIds)),
        status: mismatchStatus, newReceiptDay: m.newReceiptDay, caseId: caseIdOf(m), forwardId: m.forwardId, obligationId: m.obligationId,
        historical: mismatchStatus === 'RESOLVED' && asOfDayX != null && m.day < asOfDayX, evidenceIds: evidenceIds,
        message: m.forwardId + ' delivers USD ' + groupNum(m.usd, 0) + ' more on Day ' + m.day +
          ' than ' + m.obligationId + ' is scheduled to receive by then.' + resolvedText,
        action: 'Compare maturity options (Path A spot cover / Path B term-change swap to Day ' + m.newReceiptDay + ') and record the decision.'
      });
    });
    buildLadder(d, { openingBalances: opts.openingBalances }).shortfalls.forEach(function (s) {
      var linkedM = mismAll.filter(function (m) { return m.day === s.day; })[0];
      push('LIQUIDITY_SHORTFALL', 'HIGH', { // stays HIGH until executed: the cash gap is real until the USD is provided
        usd: s.usd, vnd: vndAt(s.usd, s.day), day: s.day, sourceIds: s.sourceIds,
        status: linkedM ? mismatchStatus : 'OPEN', caseId: linkedM ? caseIdOf(linkedM) : null,
        historical: !!linkedM && mismatchStatus === 'RESOLVED' && asOfDayX != null && s.day < asOfDayX, evidenceIds: linkedM ? evidenceIds : [],
        message: 'USD balance across banks falls to -' + groupNum(s.usd, 0) + ' on Day ' + s.day + '.' + resolvedText,
        action: 'CFO to approve how the USD ' + groupNum(s.usd, 0) + ' is funded before Day ' + s.day + '.'
      });
    });
    var x = buildExposure(d);
    var over = x.netUsd >= 0 ? x.hedgedUsd - x.netUsd : x.netUsd - x.hedgedUsd;
    if (over > 0 && (d.forwards || []).length) {
      var lastDay = Math.max.apply(null, d.forwards.map(function (f) { return f.valueDay; }));
      push('OVER_HEDGE', 'HIGH', {
        usd: over, vnd: vndAt(over, lastDay, d.forwards[0].rate), day: lastDay,
        sourceIds: d.forwards.map(function (f) { return f.id; }),
        message: 'Forwards total USD ' + groupNum(Math.abs(x.hedgedUsd), 0) + ' against net exposure USD ' +
          groupNum(Math.abs(x.netUsd), 0) + ' (cover ' + (x.coverPct.toFixed(1)) + '%).',
        action: 'CFO to review the unallocated forward amount.'
      });
    }
    if (settlement && settlement.ok) {
      settlement.postingChecks.forEach(function (c) {
        if (c.status === 'DUPLICATE') {
          push('DUPLICATE_POSTING', 'HIGH', {
            usd: c.usd || null, vnd: c.duplicateVnd, day: c.day, sourceIds: uniq([c.ref].concat(c.postingIds)), bank: c.bank,
            expectedVnd: c.expectedVnd, postedVnd: c.postedVnd, duplicateVnd: c.duplicateVnd,
            message: c.bank + ' has ' + c.postingIds.length + ' postings for ' + c.ref + ' (' + c.postingIds.join(', ') + '); expected one. ' +
              'Only the first is counted; ' + fmt.vndM(c.duplicateVnd) + ' is held out of the totals.',
            action: 'Ask ' + c.bank + ' whether the entry was booked twice; do not count it twice.'
          });
        }
        if (c.kind === 'FX' && c.status === 'MISSING') {
          push('POSTING_MISSING', 'MEDIUM', {
            usd: c.usd, vnd: c.expectedVnd, day: c.day, sourceIds: [c.ref], bank: c.bank, expectedVnd: c.expectedVnd,
            message: c.bank + ' data covers Day ' + c.day + ' but has no entry for ' + c.ref + ' (expected ' + fmt.vndM(c.expectedVnd) + ').',
            action: 'Check whether the deal settled; ask ' + c.bank + ' for the advice.'
          });
        }
        if (c.kind === 'FX' && c.status === 'DIFFERENCE') {
          push('POSTING_DIFFERENCE', Math.abs(c.diffVnd) >= 1000000 ? 'HIGH' : 'MEDIUM', {
            usd: c.usd, vnd: c.diffVnd, day: c.day, sourceIds: uniq([c.ref, c.postingId]),
            expectedVnd: c.expectedVnd, postedVnd: c.postedVnd, bank: c.bank,
            message: c.bank + ' posted ' + c.ref + ' at ' + fmt.vndM(c.postedVnd) + '; rate x amount (' +
              groupNum(c.rate, 0) + ' x USD ' + groupNum(c.usd, 0) + ') = ' + fmt.vndM(c.expectedVnd) + '.',
            action: 'Query the posting with ' + c.bank + ' and attach the bank advice.'
          });
        }
        if (c.kind === 'CHARGE' && c.description && /fee/i.test(c.description) && /(\bfx\b|conversion|exchange)/i.test(c.description)) {
          var charged = -(c.postedVnd != null ? c.postedVnd : c.expectedVnd);
          push('FEE_REVIEW', 'MEDIUM', {
            usd: null, vnd: charged, day: c.day, sourceIds: uniq([c.ref, c.postingId]), bank: c.bank,
            message: c.bank + ' charged ' + fmt.vndM(charged) + ' labelled "' +
              c.description + '". Circular 02/2021 Art. 8: no transaction fee on FX trades. Flagged for review; ' +
              'FXShield does not rule on whether this charge is permitted.',
            action: 'Treasury accountant to ask ' + c.bank + ' what the charge is for and record the answer.'
          });
        }
      });
    }
    if (settlement && settlement.ok && settlement.path === 'B' && settlement.postingsSource === 'bank' && !d.settledPath && !allSwapsConfirmed(d)) {
      var swapPosted = settlement.postingChecks.filter(function (c) { return c.legKind === 'swap' && c.postedVnd != null; });
      if (swapPosted.length) {
        push('SWAP_POSTED_WITHOUT_CONFIRMATION', 'HIGH', {
          usd: swapPosted[0].usd, vnd: null, day: swapPosted[0].day, bank: swapPosted[0].bank,
          sourceIds: uniq(swapPosted.map(function (c) { return c.ref; }).concat(swapPosted.map(function (c) { return c.postingId; }))),
          message: swapPosted[0].bank + ' posted swap legs ' + swapPosted.map(function (c) { return c.ref; }).join(' / ') +
            ' but no validated swap confirmation is recorded. Matching postings do not close the case.',
          action: 'Obtain the confirmation from the bank platform (or paste it) so FXShield can validate it.'
        });
      }
    }
    // Expected receipts that have not arrived. The linked shortfall is measured after the chosen path's own legs
    // (spot purchase, or swap legs not yet in the ladder) with the missing USD taken out.
    var pathLegs = [];
    if (settlement && settlement.ok) {
      var swapsInLadder = (d.swapConfirmations || []).length > 0;
      settlement.legs.forEach(function (l) {
        if (l.kind === 'spot' || (l.kind === 'swap' && !swapsInLadder)) {
          pathLegs.push({ day: l.day, usd: l.side === 'BUY' ? l.usd : -l.usd, type: 'PATH_' + l.kind.toUpperCase(), sourceId: l.id });
        }
      });
    }
    receiptMatches(d).filter(function (r) { return r.status === 'MISSING'; }).forEach(function (r) {
      var withL = buildLadder(d, { openingBalances: opts.openingBalances, extraEvents: pathLegs });
      var without = buildLadder(d, { openingBalances: opts.openingBalances, extraEvents: pathLegs.concat([{ day: r.day, usd: -r.missingUsd, type: 'RECEIPT_MISSING', sourceId: r.scheduleId }]) });
      var linked = null;
      without.days.forEach(function (x) {
        if (linked || x.day < r.day || x.balanceUsd >= 0) return;
        var base = withL.days.filter(function (y) { return y.day === x.day; })[0];
        var extra = -x.balanceUsd - Math.max(0, base ? -base.balanceUsd : 0);
        if (extra > 0) linked = { day: x.day, usd: extra };
      });
      var missId = 'EXPECTED_RECEIPT_MISSING-' + r.scheduleId + '-D' + r.day;
      var sfId = linked ? 'LIQUIDITY_SHORTFALL-' + r.scheduleId + '-D' + linked.day : null;
      push('EXPECTED_RECEIPT_MISSING', 'HIGH', {
        usd: r.missingUsd, vnd: vndAt(r.missingUsd, r.day), day: r.day, bank: r.bank, sourceIds: [r.scheduleId, r.obligationId],
        receivedUsd: r.receivedUsd, observedThroughDay: r.observedThroughDay, linkedShortfall: linked, linkedExceptionId: sfId,
        message: r.scheduleId + ': USD ' + groupNum(r.usd, 0) + ' due at ' + (r.bank || 'any bank') + ' on Day ' + r.day + ' has not arrived' +
          (r.receivedUsd ? ' (received USD ' + groupNum(r.receivedUsd, 0) + ')' : '') + '; bank data observed through Day ' + r.observedThroughDay + '.' +
          (linked ? ' Without it: linked LIQUIDITY_SHORTFALL USD ' + groupNum(linked.usd, 0) + ' on Day ' + linked.day + '.' : ' No USD shortfall follows from it on the current path.'),
        action: 'Ask the customer for remittance details and update the ERP schedule if the payment date has changed.'
      });
      if (linked) {
        push('LIQUIDITY_SHORTFALL', 'HIGH', {
          usd: linked.usd, vnd: vndAt(linked.usd, linked.day), day: linked.day, sourceIds: [r.scheduleId, r.obligationId],
          status: 'OPEN', linkedTo: missId,
          message: 'If ' + r.scheduleId + ' (USD ' + groupNum(r.missingUsd, 0) + ') does not arrive, the USD balance falls to -' + groupNum(linked.usd, 0) +
            ' on Day ' + linked.day + ' (linked to EXPECTED_RECEIPT_MISSING).',
          action: 'CFO to approve how the USD ' + groupNum(linked.usd, 0) + ' is funded before Day ' + linked.day + '.'
        });
      }
    });
    // A bank confirmation is a real contract and stays in the books, but it closes nothing without a verified internal
    // approval: it is kept as external evidence ("Bank confirmation received · Internal approval unverified").
    (d.swapConfirmations || []).forEach(function (c) {
      if (c.approval === 'VERIFIED' || c.approval == null) return; // null = recorded before approvals existed (tests)
      if (c.postReview) return;
      push('APPROVAL_UNVERIFIED', 'HIGH', {
        usd: c.usd, vnd: null, day: c.nearDay, sourceIds: uniq([c.id, c.obligationId]), bank: c.bank, approval: c.approval,
        caseId: 'CASE-' + c.obligationId + '-D' + c.nearDay,
        message: 'Bank confirmation ' + c.id + ' received · internal approval ' + (c.approval === 'CONFLICT' ? 'conflicts with the approved plan' : 'unverified') +
          ' (' + (c.approvalNote || 'no matching approved plan') + ').',
        action: 'CFO to review the deal after execution and record the outcome; the original approval cannot be created afterwards.'
      });
    });
    // Same-day USD at one bank cannot meet a delivery at another bank unless a transfer is arranged.
    bankPositions(d, { openingBalances: opts.openingBalances }).transfersNeeded.forEach(function (t) {
      push('INTERBANK_TRANSFER_REQUIRED', 'MEDIUM', {
        usd: t.usd, vnd: null, day: t.day, sourceIds: t.sourceIds, bank: t.toBank, fromBanks: t.fromBanks,
        message: t.toBank + ' needs USD ' + groupNum(t.usd, 0) + ' on Day ' + t.day + ' that is expected at ' + t.fromBanks.join(', ') +
          '. FXShield does not assume a transfer between banks; none is recorded yet.',
        action: 'Arrange and evidence a USD ' + groupNum(t.usd, 0) + ' transfer to ' + t.toBank + ' for Day ' + t.day + ' (same-day transfer is an assumption).'
      });
    });
    (d.rates || []).forEach(function (r) {
      var limit = STALE_MINUTES[r.type];
      if (!limit || r.scenario || !d.asOf || r.day < d.asOf.day) return;
      var age = minutesBetween(r.timestamp, d.asOf.timestamp);
      if (age > limit) {
        push('STALE_RATE', r.type === 'EXECUTABLE_QUOTE' ? 'MEDIUM' : 'LOW', {
          usd: null, vnd: null, day: r.day, sourceIds: [r.id], ageMinutes: age,
          message: r.type + ' ' + r.id + ' is ' + Math.round(age) + ' minutes old (limit ' + limit + ').',
          action: 'Refresh the rate before using it.'
        });
      }
    });
    out.sort(function (a, b) {
      return (SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]) || (a.day - b.day);
    });
    return out;
  }

  // ---------------------------------------------------------------- policy calculator
  // h = (unhedgedLoss - lossLimit) / (Q x (forward - stressedSpot)); USD rounded UP to 1,000;
  // capped by deliverable USD (liquidity) -> INFEASIBLE, escalated to CFO.
  function stressedRate(baseRate, pct, direction) {
    var s = direction === 'PAYABLE' ? -1 : 1; // adverse: VND strengthens for a receivable, weakens for a payable
    return roundRate(baseRate * (1 - s * pct / 100));
  }
  // Builds policyCover inputs from a dataset. Stress is measured from the budget rate (planning baseline).
  // opts: { stressPct | stressedRate, forwardRate, lossLimitVnd, maturityDay?, deliverableUsd? (override) }
  function policyInputs(d, opts) {
    var x = buildExposure(d);
    var Q = Math.abs(x.netUsd), direction = x.netUsd < 0 ? 'PAYABLE' : 'RECEIVABLE';
    var budgetRate = Q ? roundRate(Math.abs(x.budgetVnd) / Q) : null; // VND-weighted budget rate
    var schedule = [];
    (d.obligations || []).forEach(function (o) { schedule = schedule.concat(o.schedule); });
    var maturityDay = opts.maturityDay != null ? opts.maturityDay : (schedule.length ? newHedgeMaturityDay(schedule) : null);
    return {
      exposureUsd: Q, direction: direction, budgetRate: budgetRate, forwardRate: opts.forwardRate,
      stressedRate: opts.stressedRate != null ? opts.stressedRate : stressedRate(budgetRate, opts.stressPct, direction),
      lossLimitVnd: opts.lossLimitVnd, maturityDay: maturityDay,
      deliverableUsd: deliverableUsd(d, maturityDay, opts.deliverableUsd),
      existingHedgeUsd: Math.abs(x.hedgedUsd)
    };
  }
  // Policy calculator defaults: ONE place, read by screen 3 (ui.js) and by the chatbot (chat.js) so they cannot drift.
  // The forward default is the first forward's contract rate (FWD-001 25,700 in the reference data).
  var POLICY_DEFAULTS = { horizon: '3m', level: 'bad', lossLimitVnd: 40000000 };
  var EXERCISE = { stressRate: 24700, forwardRate: 25700 };
  function policyDefaults(d) {
    var f = d && d.forwards && d.forwards.length ? d.forwards[0] : null;
    return { horizon: POLICY_DEFAULTS.horizon, level: POLICY_DEFAULTS.level, lossLimitVnd: POLICY_DEFAULTS.lossLimitVnd,
      lossLimitM: String(POLICY_DEFAULTS.lossLimitVnd / 1e6), forwardRate: f ? f.rate : null, forwardId: f ? f.id : null,
      // "Start with no hedge" exercise (report Section 5 Step 4 / Appendix E2): stress rate 24,700 and forward 25,700.
      exerciseStressRate: EXERCISE.stressRate, exerciseForwardRate: EXERCISE.forwardRate };
  }
  function policyCover(p) {
    var Q = p.exposureUsd, s = p.direction === 'PAYABLE' ? -1 : 1;
    var existing = p.existingHedgeUsd || 0;
    var base = { exposureUsd: Q, stressedRate: p.stressedRate, lossLimitVnd: p.lossLimitVnd, maturityDay: p.maturityDay,
      existingCoverUsd: existing,
      formula: 'h = (unhedged loss - loss limit) / (Q x (forward - stressed spot))' };
    function res(extra) {
      var r = clone(base); for (var k in extra) r[k] = extra[k];
      r.requiredCoverUsd = r.requiredUsd;
      r.additionalCoverUsd = r.requiredUsd == null ? null : Math.max(0, r.requiredUsd - existing);
      return r;
    }
    if (!(Q > 0)) {
      return res({ status: 'NO_EXPOSURE', hedgeRatio: 0, requiredUsd: 0, unhedgedLossVnd: 0,
        explanation: 'There is no USD exposure, so no forward cover is needed.' });
    }
    var loss = s * (vnd(Q, p.budgetRate) - vnd(Q, p.stressedRate));
    if (loss <= p.lossLimitVnd) {
      return res({ status: 'WITHIN_LIMIT', hedgeRatio: 0, requiredUsd: 0, unhedgedLossVnd: loss,
        explanation: 'The stressed loss without cover (' + fmt.vndM(loss) + ') is within the limit (' + fmt.vndM(p.lossLimitVnd) + '): cover needed 0%.' });
    }
    var benefit = roundRate(s * (p.forwardRate - p.stressedRate)); // VND saved per USD covered under stress
    if (!(benefit > 0)) {
      return res({ status: 'NO_BENEFIT', hedgeRatio: null, requiredUsd: null, unhedgedLossVnd: loss,
        explanation: 'The forward rate (' + groupNum(p.forwardRate, 1) + ') is not better than the stressed spot (' +
          groupNum(p.stressedRate, 1) + '), so forward cover does not reduce the stressed loss. The formula has no meaningful answer; review the inputs.' });
    }
    var rawUsd = (loss - p.lossLimitVnd) / benefit;
    var required = ceil1000(rawUsd);
    var ratio = rawUsd / Q;
    var cap = Math.min(p.deliverableUsd == null ? Q : p.deliverableUsd, Q);
    var r = res({ hedgeRatio: ratio, requiredUsd: required, unhedgedLossVnd: loss, benefitPerUsd: benefit,
      deliverableUsd: p.deliverableUsd == null ? Q : p.deliverableUsd });
    if (required > cap) {
      var capUsd = floor1000(cap);
      r.status = 'INFEASIBLE';
      r.reason = required > Q ? 'EXCEEDS_EXPOSURE' : 'LIQUIDITY_CAP';
      r.escalateTo = 'CFO';
      r.capUsd = capUsd;
      r.lossAtCapVnd = loss - Math.round(capUsd * benefit);
      r.explanation = 'Required cover USD ' + groupNum(required, 0) + ' exceeds the USD ' + groupNum(cap, 0) +
        (r.reason === 'LIQUIDITY_CAP' ? ' deliverable by maturity' : ' exposure') + '. At the cap the stressed loss is ' +
        fmt.vndM(r.lossAtCapVnd) + ' against a limit of ' + fmt.vndM(p.lossLimitVnd) + '. Escalated to CFO.';
    } else {
      r.status = 'FEASIBLE';
      r.explanation = 'Cover ' + fmt.pct(ratio) + ' (USD ' + groupNum(required, 0) + ', rounded up to 1,000) keeps the stressed loss within ' +
        fmt.vndM(p.lossLimitVnd) + '.';
    }
    if (existing) {
      r.explanation += ' Existing cover USD ' + groupNum(existing, 0) + '; additional cover USD ' + groupNum(r.additionalCoverUsd, 0) + '.';
    }
    return r;
  }

  // ---------------------------------------------------------------- policy check on a real invoice (keeps existing hedges)
  // For one invoice with Q USD, budget B, stress rate S and existing eligible contracts (q_i, F_i):
  //   pre-cost signed shortfall = sgn x [Q x (B - S) - sum q_i x (F_i - S)]   (sgn = +1 receivable, -1 payable)
  //   extra USD = (shortfall - limit) / (sgn x (F_new - S)), rounded UP to the lot, only when shortfall > limit and the
  //   new quote reduces the stressed loss; capped by unallocated exposure and by USD deliverable by the hedge maturity.
  // A new quote is asked for only when extra cover is needed. All results assume the USD arrives on time (timing
  // is reported separately) and are illustrative: they apply the company's own limit, never advice.
  // opts: { obligationId?, stressPct | stressedRate, lossLimitVnd, newQuote?: { rate, stale }, lot (1000), bufferDays (7),
  //         deliverableUsd? (override), ignoreExisting? (the "start with no hedge" exercise) }
  function policyCheck(d, opts) {
    opts = opts || {};
    var o = (d.obligations || []).filter(function (x) { return !opts.obligationId || x.id === opts.obligationId; })[0];
    if (!o) return { ok: false, error: 'NO_OBLIGATION' };
    var lot = opts.lot || 1000, buffer = opts.bufferDays != null ? opts.bufferDays : HEDGE_BUFFER_DAYS;
    var sgn = o.direction === 'PAYABLE' ? -1 : 1, Q = o.usd, B = o.budgetRate;
    var S = opts.stressedRate != null ? opts.stressedRate : stressedRate(B, opts.stressPct, o.direction);
    var wantSide = sgn > 0 ? 'SELL' : 'BUY';
    var contracts = opts.ignoreExisting ? [] : (d.forwards || []).filter(function (f) { return f.obligationId === o.id && f.side === wantSide; });
    var existingUsd = sum(contracts, function (f) { return f.usd; });
    var lossNoCover = sgn * (vnd(Q, B) - vnd(Q, S));
    var coverGain = sum(contracts, function (f) { return sgn * (vnd(f.usd, f.rate) - vnd(f.usd, S)); });
    var shortfall = lossNoCover - coverGain;
    var limit = opts.lossLimitVnd;
    var maturityDay = Math.max.apply(null, o.schedule.map(function (s) { return s.day; })) + buffer;
    var receiptsBy = function (day) { return sum(o.schedule.filter(function (s) { return s.day <= day; }), function (s) { return s.usd; }); };
    var deliveriesBy = function (day) { return sum(contracts.filter(function (f) { return f.valueDay <= day; }), function (f) { return f.usd; }); };
    var deliverable = opts.deliverableUsd != null ? opts.deliverableUsd : receiptsBy(maturityDay) - deliveriesBy(maturityDay);
    var unallocated = Math.max(0, Q - existingUsd);
    // Timing: each existing contract against the USD scheduled to arrive by its value day.
    var timing = [];
    contracts.slice().sort(function (a, b) { return a.valueDay - b.valueDay; }).forEach(function (f) {
      var gap = deliveriesBy(f.valueDay) - receiptsBy(f.valueDay);
      if (gap > 0) timing.push({ forwardId: f.id, day: f.valueDay, dueUsd: deliveriesBy(f.valueDay), arrivingUsd: receiptsBy(f.valueDay), shortUsd: gap });
    });
    // Reference figure: total cover needed at the existing contract rate (all existing contracts at one rate).
    var refRate = contracts.length && contracts.every(function (f) { return f.rate === contracts[0].rate; }) ? contracts[0].rate : (opts.newQuote && opts.newQuote.rate) || null;
    var refBenefit = refRate != null ? roundRate(sgn * (refRate - S)) : null;
    var requiredTotal = (refBenefit > 0 && lossNoCover > limit) ? (lossNoCover - limit) / refBenefit : (lossNoCover <= limit ? 0 : null);
    var r = { ok: true, obligationId: o.id, direction: o.direction, exposureUsd: Q, budgetRate: B, budgetVnd: vnd(Q, B), stressedRate: S,
      lossLimitVnd: limit, existingUsd: existingUsd, contracts: contracts.map(function (f) { return { id: f.id, usd: f.usd, rate: f.rate, valueDay: f.valueDay, bank: f.bank }; }),
      lossNoCoverVnd: lossNoCover, coverGainVnd: coverGain, shortfallVnd: shortfall, unallocatedUsd: unallocated,
      maturityDay: maturityDay, bufferDays: buffer, deliverableUsd: deliverable, timing: timing, lot: lot,
      referenceRate: refRate, requiredTotalRatio: requiredTotal == null ? null : requiredTotal / Q,
      requiredTotalUsd: requiredTotal == null ? null : Math.ceil(requiredTotal / lot - 1e-9) * lot,
      quoteNeeded: false, additionalUsd: 0, remainingBreachVnd: 0, conditional: 'Assumes the scheduled USD arrives on time.' };
    if (!(Q > 0)) { r.status = 'NO_EXPOSURE'; return r; }
    if (shortfall <= limit) { r.status = 'WITHIN_LIMIT'; return r; }
    r.quoteNeeded = true;
    var q = opts.newQuote;
    if (!q || q.rate == null) { r.status = 'NEED_QUOTE'; r.additionalUsd = null; r.remainingBreachVnd = shortfall - limit; return r; }
    if (q.stale) { r.status = 'QUOTE_STALE'; r.additionalUsd = null; r.remainingBreachVnd = shortfall - limit; return r; }
    var benefit = roundRate(sgn * (q.rate - S));
    if (!(benefit > 0)) { r.status = 'QUOTE_INEFFECTIVE'; r.additionalUsd = null; r.remainingBreachVnd = shortfall - limit; return r; }
    var extra = Math.ceil((shortfall - limit) / benefit / lot - 1e-9) * lot;
    var cap = Math.min(unallocated, Math.max(0, deliverable));
    r.newQuoteRate = q.rate; r.benefitPerUsd = benefit;
    if (extra > cap) {
      var capLot = Math.floor(cap / lot + 1e-9) * lot;
      r.status = 'INFEASIBLE'; r.escalateTo = 'CFO'; r.additionalUsd = capLot; r.requestedUsd = extra;
      r.reason = cap === unallocated && unallocated < deliverable ? 'EXCEEDS_EXPOSURE' : 'LIQUIDITY_CAP';
      r.remainingBreachVnd = shortfall - Math.round(capLot * benefit) - limit;
    } else {
      r.status = 'FEASIBLE'; r.additionalUsd = extra;
    }
    r.shortfallAfterVnd = shortfall - Math.round(r.additionalUsd * benefit);
    return r;
  }

  // ---------------------------------------------------------------- maturity options (numbers only)
  function maturityOptions(d, bands) {
    var mism = computeMismatches(d);
    var total = sum(mism, function (x) { return x.usd; });
    if (!total) return { mismatchUsd: 0, day: null, newReceiptDay: null, horizon: '1m', paths: [],
      note: 'No maturity mismatch: there are no options to compare.' };
    var defs = [['A', 'Spot cover on the forward value date (no action)'], ['B', 'Term-change swap via bank']];
    var paths = defs.map(function (def) {
      var base = settle(d, def[0]);
      if (!base.ok) return { id: def[0], label: def[1], available: false, error: base.error, message: base.message };
      var scenarios = !bands ? [] : ['typical', 'bad', 'severe'].map(function (band) {
        var pct = bands['1m'][band];
        var down = settle(d, def[0], { shift: -pct / 100 }), up = settle(d, def[0], { shift: pct / 100 });
        return { band: band, pct: pct, downVnd: down.ok ? down.expectedVnd : null, upVnd: up.ok ? up.expectedVnd : null };
      });
      return { id: def[0], label: def[1], available: true, baseVnd: base.expectedVnd,
        legs: base.legs.filter(function (l) { return l.kind !== 'forward'; }), scenarios: scenarios };
    });
    return {
      mismatchUsd: total, day: mism[0].day, newReceiptDay: mism[0].newReceiptDay, horizon: '1m', paths: paths,
      assumptions: 'Moves are applied to rates not yet fixed (spot, conversion, benchmark); forward and swap legs stay at their quoted rates.'
    };
  }

  // ---------------------------------------------------------------- confirmation validation
  // Codes are the same as the import layer: MISSING_FIELD / MISSING_SIGNATORY / TENOR_TOO_SHORT / TENOR_TOO_LONG / DUPLICATE_ID …
  // c.product === 'TERM_CHANGE_SWAP' -> swap confirmation (near/far legs); otherwise a forward confirmation.
  var REQUIRED_FIELDS = ['id', 'entity', 'bank', 'side', 'usd', 'rate', 'tradeDay', 'valueDay', 'authorisedSignatory', 'obligationId'];
  var SWAP_FIELDS = ['id', 'entity', 'bank', 'usd', 'tradeDay', 'nearDay', 'farDay', 'nearRate', 'farRate', 'authorisedSignatory', 'obligationId'];
  var RATE_MIN = 1000, RATE_MAX = 100000, SWAP_POINTS_MAX = 0.02; // plausible USD/VND range; far vs near gap at most 2%
  function tenorCheck(err, field, tenor) {
    if (tenor < TENOR_MIN) err(field, 'TENOR_TOO_SHORT', 'Tenor ' + tenor + ' days is below the ' + TENOR_MIN + '-day minimum.');
    else if (tenor > TENOR_MAX) err(field, 'TENOR_TOO_LONG', 'Tenor ' + tenor + ' days is above the ' + TENOR_MAX + '-day maximum.');
  }
  function validateConfirmation(c, d, opts) {
    opts = opts || {};
    var errors = [], warnings = [];
    function err(field, code, message) { errors.push({ field: field, code: code, message: message }); }
    var isSwap = c.product === 'TERM_CHANGE_SWAP';
    if (isSwap) opts = { purpose: 'term_change', existingIds: opts.existingIds };
    (isSwap ? SWAP_FIELDS : REQUIRED_FIELDS).forEach(function (f) {
      var v = c[f];
      if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) {
        err(f, f === 'authorisedSignatory' ? 'MISSING_SIGNATORY' : 'MISSING_FIELD', f + ' is required.');
      }
    });
    var entity = d.entity || ENTITY;
    if (c.entity && c.entity !== entity) err('entity', 'ENTITY_MISMATCH', 'Entity ' + c.entity + ' is not ' + entity + '.');
    if (c.bank && BANKS.indexOf(c.bank) < 0) err('bank', 'UNKNOWN_BANK', 'Bank ' + c.bank + ' is not a connected bank.');
    if (!isSwap && c.side != null && c.side !== 'SELL' && c.side !== 'BUY') err('side', 'INVALID_SIDE', 'Side must be SELL or BUY.');
    if (c.usd != null && !(typeof c.usd === 'number' && c.usd % 1 === 0 && c.usd > 0)) err('usd', 'INVALID_AMOUNT', 'USD amount must be a positive whole number.');
    if (!isSwap && c.rate != null && !(typeof c.rate === 'number' && isFinite(c.rate) && c.rate > 0)) err('rate', 'INVALID_RATE', 'Rate must be a positive number.');
    if (!isSwap && typeof c.tradeDay === 'number' && typeof c.valueDay === 'number') tenorCheck(err, 'valueDay', c.valueDay - c.tradeDay);
    if (isSwap) {
      ['nearRate', 'farRate'].forEach(function (f) {
        if (c[f] != null && !(typeof c[f] === 'number' && c[f] >= RATE_MIN && c[f] <= RATE_MAX)) {
          err(f, 'RATE_IMPLAUSIBLE', f + ' ' + c[f] + ' is outside the plausible USD/VND range ' + groupNum(RATE_MIN, 0) + '–' + groupNum(RATE_MAX, 0) + '.');
        }
      });
      if (typeof c.nearRate === 'number' && typeof c.farRate === 'number' && c.nearRate > 0 && Math.abs(c.farRate - c.nearRate) / c.nearRate > SWAP_POINTS_MAX) {
        err('farRate', 'RATE_IMPLAUSIBLE', 'Far rate ' + groupNum(c.farRate, 1) + ' differs from near rate ' + groupNum(c.nearRate, 1) + ' by more than 2%.');
      }
      if (typeof c.nearDay === 'number' && typeof c.farDay === 'number' && typeof c.tradeDay === 'number') {
        if (c.farDay <= c.nearDay || c.nearDay < c.tradeDay) err('farDay', 'DATES_INVALID', 'Swap dates must satisfy trade day <= near day < far day.');
        tenorCheck(err, 'farDay', c.farDay - c.tradeDay);
      }
    }
    var existing = (d.forwards || []).map(function (f) { return f.id; })
      .concat((d.swapConfirmations || []).map(function (x) { return x.id; })).concat(opts.existingIds || []);
    if (c.id && existing.indexOf(c.id) >= 0) err('id', 'DUPLICATE_ID', 'Confirmation ' + c.id + ' is already recorded.');
    var o = (d.obligations || []).filter(function (x) { return x.id === c.obligationId; })[0];
    if (c.obligationId && !o) err('obligationId', 'UNKNOWN_OBLIGATION', 'Obligation ' + c.obligationId + ' not found.');
    var allocation = null, exceptions = [];
    if (o && typeof c.usd === 'number') {
      var purpose = opts.purpose || 'hedge', cap;
      if (purpose === 'term_change') {
        cap = sum(computeMismatches(d).filter(function (m) { return m.obligationId === o.id; }), function (m) { return m.usd; });
      } else {
        cap = o.usd - sum((d.forwards || []).filter(function (f) { return f.obligationId === o.id && f.id !== c.id; }), function (f) { return f.usd; });
      }
      cap = Math.max(0, cap);
      var alloc = Math.min(c.usd, cap);
      allocation = { purpose: purpose, requestedUsd: c.usd, capUsd: cap, allocatedUsd: alloc, unallocatedUsd: c.usd - alloc };
      if (c.usd > cap) {
        warnings.push({ field: 'usd', code: 'ALLOCATION_CAPPED', message: 'Allocation capped at USD ' + groupNum(cap, 0) +
          (purpose === 'term_change' ? ' (mismatched amount)' : ' (unhedged amount)') + '; USD ' + groupNum(c.usd - alloc, 0) + ' left unallocated.' });
        var excess = c.usd - alloc;
        var xRate = isSwap ? c.farRate : c.rate;
        exceptions.push(makeException('OVER_HEDGE', 'HIGH', {
          usd: excess, vnd: typeof xRate === 'number' ? vnd(excess, xRate) : null, day: isSwap ? c.farDay : c.valueDay,
          sourceIds: uniq([c.id, o.id]), bank: c.bank,
          message: 'Confirmation ' + c.id + ' is USD ' + groupNum(c.usd, 0) + ' but only USD ' + groupNum(cap, 0) +
            ' can be allocated to ' + o.id + (purpose === 'term_change' ? ' (mismatched amount)' : ' (unhedged amount)') +
            '; USD ' + groupNum(excess, 0) + ' is unallocated.',
          action: 'CFO to review the unallocated forward amount.'
        }));
      }
    }
    var closes = null;
    if (isSwap) {
      closes = computeMismatches(d).some(function (m) {
        return m.obligationId === c.obligationId && m.day === c.nearDay && m.newReceiptDay === c.farDay && c.usd >= m.usd;
      });
      if (!closes) warnings.push({ field: 'farDay', code: 'DOES_NOT_CLOSE_MISMATCH', message: 'The swap does not match the open mismatch ' +
        '(same invoice, near day = forward day, far day = new receipt day, USD at least the mismatch); the mismatch stays open.' });
    }
    return { valid: errors.length === 0, product: isSwap ? 'TERM_CHANGE_SWAP' : 'FORWARD', errors: errors, warnings: warnings,
      allocation: allocation, exceptions: exceptions, closesMismatch: closes };
  }

  // ---------------------------------------------------------------- audit hash chain (SHA-256, plain JS)
  var K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  function utf8Bytes(str) {
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c >= 0xd800 && c < 0xdc00 && i + 1 < str.length) {
        var c2 = str.charCodeAt(i + 1);
        if (c2 >= 0xdc00 && c2 < 0xe000) { c = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00); i++; }
      }
      if (c >= 0xd800 && c < 0xe000) c = 0xfffd; // lone surrogate
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }
  function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
  function sha256(str) {
    var b = utf8Bytes(String(str)), len = b.length;
    b.push(0x80);
    while (b.length % 64 !== 56) b.push(0);
    var hi = Math.floor(len / 0x20000000), lo = (len * 8) >>> 0;
    b.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255, (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var W = new Array(64);
    for (var off = 0; off < b.length; off += 64) {
      var t;
      for (t = 0; t < 16; t++) W[t] = (b[off + 4 * t] << 24) | (b[off + 4 * t + 1] << 16) | (b[off + 4 * t + 2] << 8) | b[off + 4 * t + 3];
      for (t = 16; t < 64; t++) {
        var s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3);
        var s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10);
        W[t] = (W[t - 16] + s0 + W[t - 7] + s1) | 0;
      }
      var a = H[0], bb = H[1], c = H[2], dd = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (t = 0; t < 64; t++) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ (~e & g);
        var t1 = (h + S1 + ch + K[t] + W[t]) | 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & bb) ^ (a & c) ^ (bb & c);
        var t2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (dd + t1) | 0; dd = c; c = bb; bb = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + bb) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + dd) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    var hex = '';
    for (var i = 0; i < 8; i++) hex += ('00000000' + (H[i] >>> 0).toString(16)).slice(-8);
    return hex;
  }
  function canonicalJson(v) {
    if (Array.isArray(v)) return '[' + v.map(canonicalJson).join(',') + ']';
    if (v && typeof v === 'object') {
      return '{' + Object.keys(v).sort().filter(function (k) { return v[k] !== undefined; })
        .map(function (k) { return JSON.stringify(k) + ':' + canonicalJson(v[k]); }).join(',') + '}';
    }
    return JSON.stringify(v === undefined ? null : v);
  }
  function hashRecord(rec) {
    var r = {};
    for (var k in rec) if (k !== 'hash') r[k] = rec[k];
    return sha256(canonicalJson(r));
  }
  // Returns a NEW array; the caller supplies the timestamp (the engine has no clock).
  function auditAppend(log, entry) {
    var rec = {
      seq: log.length, timestamp: entry.timestamp || null, actor: entry.actor || null, role: entry.role || null,
      action: entry.action, details: clone(entry.details || {}),
      prevHash: log.length ? log[log.length - 1].hash : GENESIS_HASH
    };
    rec.hash = hashRecord(rec);
    return log.concat([rec]);
  }
  function auditVerify(log) {
    for (var i = 0; i < log.length; i++) {
      var r = log[i];
      if (r.seq !== i) return { ok: false, checked: i, brokenAt: i, reason: 'SEQUENCE_GAP' };
      if (r.prevHash !== (i ? log[i - 1].hash : GENESIS_HASH)) return { ok: false, checked: i, brokenAt: i, reason: 'CHAIN_BROKEN' };
      if (hashRecord(r) !== r.hash) return { ok: false, checked: i, brokenAt: i, reason: 'HASH_MISMATCH' };
    }
    return { ok: true, checked: log.length, brokenAt: null, reason: null };
  }

  // ---------------------------------------------------------------- view model for the UI
  // The UI calls analyse() once per render and only formats/lays out what it returns.
  // Connected banks: balances from the Open API feed replace that bank's usdBalances entry.
  function openingBalancesFromDataset(d) {
    var out = { USD: 0, VND: 0 }, fed = {};
    Object.keys(d.feeds || {}).forEach(function (bank) {
      fed[bank] = true;
      (d.feeds[bank].accounts || []).forEach(function (a) { if (a.currency in out) out[a.currency] += a.balance; });
    });
    (d.usdBalances || []).forEach(function (b) { if (!fed[b.bank]) { out.USD += b.usd || 0; out.VND += b.vnd || 0; } });
    return out;
  }
  // Settled datasets use their settled path; an open mismatch needs a CFO choice ('A'/'B'); otherwise 'NONE'.
  // A validated swap confirmation that covers the mismatch is a contracted cash flow: the books follow it (Path B)
  // whatever was approved. Approval status is tracked separately (APPROVAL_UNVERIFIED), never inferred from it.
  function resolvePath(d, choice) {
    if (d.settledPath) return d.settledPath;
    if (computeMismatches(d).length) {
      if (allSwapsConfirmed(d)) return 'B';
      return (choice === 'A' || choice === 'B') ? choice : null;
    }
    return 'NONE';
  }
  // What is still open today: schedule lines not yet received (bank posting with ref = invoice at the receiving bank)
  // and forwards not yet delivered (posting ref = forward id). A fully settled invoice has no open exposure.
  function openPosition(d) {
    var rm = receiptMatches(d), recvOpen = 0, recvDone = 0;
    rm.forEach(function (r) { if (r.status === 'MATCHED') recvDone += r.usd; else recvOpen += r.usd - Math.min(r.usd, r.receivedUsd); });
    var pay = sum((d.obligations || []).filter(function (o) { return o.direction === 'PAYABLE'; }), function (o) { return o.usd; });
    var fwdOpen = 0, fwdDone = 0;
    (d.forwards || []).forEach(function (f) {
      var done = (d.postings || []).some(function (p) { return p.ref === f.id && p.bank === f.bank; });
      var signed = f.side === 'SELL' ? f.usd : -f.usd;
      if (done) fwdDone += signed; else fwdOpen += signed;
    });
    var net = recvOpen - pay;
    return { openUsd: net, receivedUsd: recvDone, openHedgedUsd: fwdOpen, deliveredUsd: fwdDone,
      openUnhedgedUsd: net - fwdOpen, coverPct: net > 0 ? fwdOpen * 100 / net : null, settled: net === 0 && fwdOpen === 0 && recvDone > 0 };
  }
  var STEP_LABELS = { budget: 'Budget', market: 'Market move', forward: 'Forward', swap: 'Swap', spread: 'Bank spread',
    fees: 'Fees', explained: 'Explained', residual: 'Residual', bankRecorded: 'Bank-recorded' };
  function bridgeSteps(b) {
    if (!b || !b.ok) return [];
    var steps = [], run = b.budgetVnd;
    function total(key, v) { steps.push({ key: key, label: STEP_LABELS[key], type: 'total', vnd: v, start: 0, end: v }); }
    function delta(key, v) { steps.push({ key: key, label: STEP_LABELS[key], type: 'delta', vnd: v, start: run, end: run + v }); run += v; }
    total('budget', b.budgetVnd);
    ['market', 'forward', 'swap', 'spread', 'fees'].forEach(function (k) { delta(k, b.components[k]); });
    total('explained', b.explainedVnd);
    run = b.explainedVnd;
    delta('residual', b.residualVnd);
    total('bankRecorded', b.bankRecordedVnd);
    return steps;
  }
  // opts: { choice: 'A'|'B'|null, openingBalances?: {USD, VND}, bands?: stress bands }
  function analyse(d, opts) {
    opts = opts || {};
    var ob = opts.openingBalances || openingBalancesFromDataset(d);
    var exposure = buildExposure(d);
    var ladder = buildLadder(d, { openingBalances: ob });
    var path = resolvePath(d, opts.choice);
    var settlement = path ? settle(d, path) : null;
    var okSettle = settlement && settlement.ok ? settlement : null;
    var bridge = okSettle ? varianceBridge(d, okSettle) : null;
    var exceptions = detectExceptions(d, { settlement: okSettle, openingBalances: ob });
    var minDay = ladder.days.filter(function (x) { return x.balanceUsd === ladder.minBalanceUsd; })[0];
    var outcomeKind = okSettle ? okSettle.outcomeKind : null;
    var outcome = okSettle ? okSettle.bankRecordedVnd : null; // null when PARTIAL: no final figure from incomplete data
    var open = exceptions.filter(function (e) { return e.status !== 'RESOLVED'; }); // AWAITING_* / PLAN_APPROVED still open
    var pending = exceptions.some(function (e) { return e.status === 'AWAITING_BANK_CONFIRMATION'; });
    // Projected position if the chosen (not yet executed) plan succeeds: plan legs added to the contracted ladder.
    var planLegs = [];
    if (okSettle) {
      var swapsInLadder = (d.swapConfirmations || []).length > 0;
      okSettle.legs.forEach(function (l) {
        var spotDone = l.kind === 'spot' && (d.postings || []).some(function (p) { return p.ref === l.id; });
        if ((l.kind === 'spot' && !spotDone) || (l.kind === 'swap' && !swapsInLadder)) {
          planLegs.push({ day: l.day, usd: l.side === 'BUY' ? l.usd : -l.usd, type: 'PLAN_' + l.kind.toUpperCase(), sourceId: l.id, bank: l.bank });
        }
      });
    }
    var projectedLadder = planLegs.length ? buildLadder(d, { openingBalances: ob, extraEvents: planLegs }) : ladder;
    var pos = openPosition(d);
    var contractualGap = ladder.shortfalls.length ? ladder.shortfalls[0] : null;
    return {
      datasetId: d.id, asOfDay: d.asOf ? d.asOf.day : null, path: path, openingBalances: ob,
      exposure: exposure, ladder: ladder, projectedLadder: projectedLadder, planLegs: planLegs,
      bankPositions: bankPositions(d, { openingBalances: ob }), position: pos,
      settlement: settlement, bridge: bridge, bridgeSteps: bridgeSteps(bridge),
      coverage: okSettle ? okSettle.coverage : null,
      exceptions: exceptions, options: maturityOptions(d, opts.bands),
      kpis: {
        netUsd: exposure.netUsd, coverPct: exposure.coverPct, residualUsd: exposure.residualUsd, budgetVnd: exposure.budgetVnd,
        openUsd: pos.openUsd, openUnhedgedUsd: pos.openUnhedgedUsd, invoiceSettled: pos.settled,
        minBalanceUsd: ladder.minBalanceUsd, minBalanceDay: minDay ? minDay.day : null,
        contractualGapUsd: contractualGap ? contractualGap.usd : 0, contractualGapDay: contractualGap ? contractualGap.day : null,
        projectedMinBalanceUsd: projectedLadder.minBalanceUsd,
        openExceptions: open.length, highExceptions: open.filter(function (e) { return e.severity === 'HIGH'; }).length,
        outcomeVnd: outcome, outcomeKind: outcomeKind, pendingBankConfirmation: pending,
        observedVnd: okSettle ? okSettle.observedVnd : null, outstandingExpectedVnd: okSettle ? okSettle.outstandingExpectedVnd : null,
        swapConfirmationMissing: exceptions.some(function (e) { return e.type === 'SWAP_POSTED_WITHOUT_CONFIRMATION'; }), varianceVnd: outcome == null ? null : outcome - exposure.budgetVnd,
        status: !path ? 'AWAITING_DECISION' : (settlement.ok ? 'OK' : settlement.error)
      }
    };
  }
  // User input parsing (commas allowed). Returns null for blank/invalid input.
  function parseNumber(s) {
    if (s == null) return null;
    var t = String(s).replace(/,/g, '').trim();
    if (t === '' || !/^-?\d+(\.\d+)?$/.test(t)) return null;
    return Number(t);
  }
  function parseVndM(s) { var n = parseNumber(s); return n == null ? null : Math.round(n * 1e6); }

  // ---------------------------------------------------------------- display formatting (rounding happens only here)
  function groupNum(n, dp) {
    var s = Math.abs(n).toFixed(dp);
    var neg = n < 0 && /[1-9]/.test(s);
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + parts.join('.');
  }
  var fmt = {
    num: groupNum,
    vndM: function (v) { return 'VND ' + groupNum(v / 1e6, 1) + 'm'; },
    usd: function (u) { return 'USD ' + groupNum(u, 0); },
    signedM: function (v) { var s = groupNum(v / 1e6, 1); return (v > 0 && /[1-9]/.test(s)) ? '+' + s : s; },
    pct: function (ratio) { return groupNum(ratio * 100, 1) + '%'; },
    rate: function (r) { return groupNum(r, r % 1 ? 1 : 0); }
  };

  var FXEngine = {
    ENTITY: ENTITY, BANKS: BANKS, RATE_TYPES: RATE_TYPES, TENOR_MIN: TENOR_MIN, TENOR_MAX: TENOR_MAX,
    HEDGE_BUFFER_DAYS: HEDGE_BUFFER_DAYS, STALE_MINUTES: STALE_MINUTES, GENESIS_HASH: GENESIS_HASH,
    vnd: vnd,
    buildExposure: buildExposure, buildLadder: buildLadder, detectExceptions: detectExceptions,
    computeMismatches: computeMismatches, swapConfirmed: swapConfirmed, receiptMatches: receiptMatches, observedThroughDay: observedThroughDay, newHedgeMaturityDay: newHedgeMaturityDay, swapFarLegDay: swapFarLegDay,
    tenorOk: tenorOk, deliverableUsd: deliverableUsd,
    stressedRate: stressedRate, policyInputs: policyInputs, policyCover: policyCover, POLICY_DEFAULTS: POLICY_DEFAULTS, policyDefaults: policyDefaults, maturityOptions: maturityOptions,
    settle: settle, varianceBridge: varianceBridge, validateConfirmation: validateConfirmation,
    dataCoverage: dataCoverage, conversionSensitivity: conversionSensitivity, bankPositions: bankPositions,
    openPosition: openPosition, policyCheck: policyCheck, allSwapsConfirmed: allSwapsConfirmed,
    openingBalancesFromDataset: openingBalancesFromDataset, resolvePath: resolvePath, bridgeSteps: bridgeSteps,
    analyse: analyse, parseNumber: parseNumber, parseVndM: parseVndM,
    sha256: sha256, canonicalJson: canonicalJson, auditAppend: auditAppend, auditVerify: auditVerify,
    fmt: fmt
  };

  root.FXEngine = FXEngine;
  if (typeof module !== 'undefined' && module.exports) module.exports = FXEngine;
})(typeof globalThis !== 'undefined' ? globalThis : this);
