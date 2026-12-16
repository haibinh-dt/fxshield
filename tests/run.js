// FXShield test runner. Plain Node, no dependencies: `node tests/run.js`
// Loads the pure browser files (classic scripts) into a vm context, exactly as the browser would.
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');
var crypto = require('crypto'); // Node built-in, used only to cross-check our plain-JS SHA-256

var ROOT = path.join(__dirname, '..');
var ctx = vm.createContext({});
var loadErrors = [];
['js/data.js', 'js/engine.js', 'js/import.js'].forEach(function (f) {
  var p = path.join(ROOT, f);
  try {
    vm.runInContext(fs.readFileSync(p, 'utf8'), ctx, { filename: p });
  } catch (e) {
    loadErrors.push(f + ': ' + e.message);
  }
});
var E = ctx.FXEngine;
var D = ctx.FXData;
var I = ctx.FXImport;

var passed = 0, failed = 0, failures = [];
function test(id, name, fn) {
  try {
    fn();
    passed++;
    console.log('  PASS ' + id + ' ' + name);
  } catch (e) {
    failed++;
    failures.push(id + ' ' + name + ': ' + e.message);
    console.log('  FAIL ' + id + ' ' + name + '\n       ' + e.message);
  }
}
function eq(actual, expected, label) {
  if (actual !== expected) {
    throw new Error((label || 'value') + ': expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
  }
}
function ok(cond, label) { if (!cond) throw new Error(label || 'condition false'); }
function ds(name) { return D.datasets[name](); } // fresh copy each time
function m(vndValue) { return Math.round(vndValue / 100000) / 10; } // VND -> millions, 1 dp (test display only)
function find(list, type) { return list.filter(function (x) { return x.type === type; }); }
function component(bridge, key) { return m(bridge.components[key]); }

if (loadErrors.length) console.log('LOAD ERRORS:\n  ' + loadErrors.join('\n  '));

console.log('FXShield tests');

// ---------------------------------------------------------------- data
console.log('Data');
test('D01', 'datasets REF-DELAY, REF0, REF-POSTING exist; entity SYN-GARMENT; only SIM banks', function () {
  ['REF-DELAY', 'REF0', 'REF-POSTING'].forEach(function (n) {
    var d = ds(n);
    eq(d.entity, 'SYN-GARMENT', n + ' entity');
    var banks = JSON.stringify(d).match(/"(bank|receivingBank)":"[^"]*"/g) || [];
    banks.forEach(function (b) { ok(/SIM-BANK-[AB]"/.test(b), n + ' unexpected bank ' + b); });
    ok(banks.length > 0, n + ' has bank fields');
  });
});
test('D02', 'rate records: all six types in REF-DELAY, every record typed and timestamped', function () {
  var d = ds('REF-DELAY');
  var types = {};
  d.rates.forEach(function (r) {
    ok(E.RATE_TYPES.indexOf(r.type) >= 0, 'bad type ' + r.type);
    ok(!isNaN(Date.parse(r.timestamp)), 'bad timestamp ' + r.id);
    types[r.type] = true;
  });
  eq(Object.keys(types).length, 6, 'distinct types');
});
test('D03', 'INV-001 change history: Day 60 USD 100,000 -> Day 60 50,000 + Day 75 50,000 (Day 45)', function () {
  var o = ds('REF-DELAY').obligations[0];
  eq(o.id, 'INV-001');
  eq(o.changeHistory.length, 1, 'changes');
  var c = o.changeHistory[0];
  eq(c.day, 45, 'change day');
  eq(JSON.stringify(c.before.map(function (s) { return [s.day, s.usd]; })), '[[60,100000]]', 'before');
  eq(JSON.stringify(c.after.map(function (s) { return [s.day, s.usd]; })), '[[60,50000],[75,50000]]', 'after');
  eq(JSON.stringify(o.schedule.map(function (s) { return [s.day, s.usd]; })), '[[60,50000],[75,50000]]', 'schedule');
});
test('D04', 'stress bands 1m/3m/6m typical/bad/severe', function () {
  var b = D.stressBands;
  eq(JSON.stringify([b['1m'].typical, b['1m'].bad, b['1m'].severe]), '[0.5,1.9,4.1]', '1m');
  eq(JSON.stringify([b['3m'].typical, b['3m'].bad, b['3m'].severe]), '[0.9,3.7,6.5]', '3m');
  eq(JSON.stringify([b['6m'].typical, b['6m'].bad, b['6m'].severe]), '[1.3,4.9,8.2]', '6m');
});

// ---------------------------------------------------------------- exposure
console.log('Exposure');
test('X01', 'REF-DELAY: USD 100,000, hedged 60,000, cover 60.0%, residual 40,000, budget VND 2,560.0m', function () {
  var x = E.buildExposure(ds('REF-DELAY'));
  eq(x.netUsd, 100000, 'net');
  eq(x.hedgedUsd, 60000, 'hedged');
  eq(x.coverPct, 60, 'cover %');
  eq(x.residualUsd, 40000, 'residual');
  eq(x.budgetVnd, 2560000000, 'budget VND');
  eq(E.fmt.vndM(x.budgetVnd), 'VND 2,560.0m', 'formatted');
});
test('X02', 'edge: zero exposure -> net 0, cover 0, residual 0, no NaN', function () {
  var d = ds('REF0'); d.obligations = []; d.forwards = [];
  var x = E.buildExposure(d);
  eq(x.netUsd, 0, 'net'); eq(x.hedgedUsd, 0, 'hedged'); eq(x.coverPct, 0, 'cover'); eq(x.residualUsd, 0, 'residual');
  eq(x.budgetVnd, 0, 'budget');
});

// ---------------------------------------------------------------- ladder
console.log('Ladder');
test('L01', 'REF-DELAY: Day 60 balance -10,000 (shortfall), Day 75 +40,000', function () {
  var l = E.buildLadder(ds('REF-DELAY'));
  eq(l.openingUsd, 0, 'opening');
  eq(l.days.length, 2, 'days');
  eq(l.days[0].day, 60); eq(l.days[0].inflowUsd, 50000, 'd60 in'); eq(l.days[0].outflowUsd, 60000, 'd60 out');
  eq(l.days[0].balanceUsd, -10000, 'd60 bal'); eq(l.days[0].shortfall, true, 'd60 shortfall');
  eq(l.days[1].day, 75); eq(l.days[1].balanceUsd, 40000, 'd75 bal'); eq(l.days[1].shortfall, false);
  eq(l.minBalanceUsd, -10000, 'min');
  eq(l.events.length, 3, 'events');
  eq(l.events[l.events.length - 1].balanceUsd, 40000, 'last event balance');
});
test('L02', 'REF0: Day 60 balance +40,000, no shortfall', function () {
  var l = E.buildLadder(ds('REF0'));
  eq(l.days.length, 1); eq(l.days[0].balanceUsd, 40000); eq(l.shortfalls.length, 0);
});
test('L03', 'opening balances {USD 10,000, VND 500m} -> REF-DELAY Day 60 balance 0, no shortfall; Day 75 50,000', function () {
  var opening = { USD: 10000, VND: 500000000 };
  var l = E.buildLadder(ds('REF-DELAY'), { openingBalances: opening });
  eq(l.openingUsd, 10000, 'opening USD'); eq(l.openingVnd, 500000000, 'opening VND');
  eq(l.days[0].balanceUsd, 0, 'd60'); eq(l.days[0].shortfall, false, 'd60 shortfall');
  eq(l.days[1].balanceUsd, 50000, 'd75'); eq(l.shortfalls.length, 0);
  eq(find(E.detectExceptions(ds('REF-DELAY'), { openingBalances: opening }), 'LIQUIDITY_SHORTFALL').length, 0, 'no exception');
  var l0 = E.buildLadder(ds('REF-DELAY'));
  eq(l0.openingUsd, 0, 'default USD 0'); eq(l0.openingVnd, 0, 'default VND 0');
});

// ---------------------------------------------------------------- exceptions
console.log('Exceptions');
test('E01', 'REF-DELAY: MATURITY_MISMATCH USD 10,000 Day 60, sources INV-001 + FWD-001, owner, severity, VND', function () {
  var ex = find(E.detectExceptions(ds('REF-DELAY')), 'MATURITY_MISMATCH');
  eq(ex.length, 1, 'count');
  var e = ex[0];
  eq(e.usd, 10000, 'usd'); eq(e.day, 60, 'day'); eq(e.vnd, 253000000, 'vnd at Day-60 benchmark');
  ok(e.sourceIds.indexOf('INV-001') >= 0 && e.sourceIds.indexOf('FWD-001') >= 0 && e.sourceIds.indexOf('CHG-001') >= 0, 'sources');
  eq(e.severity, 'HIGH', 'severity'); ok(!!e.owner, 'owner'); eq(e.status, 'OPEN', 'status');
});
test('E02', 'REF-DELAY: LIQUIDITY_SHORTFALL USD 10,000 on Day 60', function () {
  var ex = find(E.detectExceptions(ds('REF-DELAY')), 'LIQUIDITY_SHORTFALL');
  eq(ex.length, 1, 'count'); eq(ex[0].usd, 10000); eq(ex[0].day, 60); eq(ex[0].severity, 'HIGH'); eq(ex[0].owner, 'CFO');
});
test('E03', 'REF-DELAY: exactly those two exceptions (no over-hedge, posting, fee or stale-rate)', function () {
  var types = E.detectExceptions(ds('REF-DELAY')).map(function (e) { return e.type; }).sort();
  eq(JSON.stringify(types), '["LIQUIDITY_SHORTFALL","MATURITY_MISMATCH"]');
});
test('E04', 'REF0: no exceptions', function () {
  eq(E.detectExceptions(ds('REF0')).length, 0);
});
test('E05', 'edge: forward USD 120,000 on USD 100,000 invoice -> OVER_HEDGE USD 20,000', function () {
  var d = ds('REF0'); d.forwards[0].usd = 120000;
  var ex = find(E.detectExceptions(d), 'OVER_HEDGE');
  eq(ex.length, 1); eq(ex[0].usd, 20000); eq(ex[0].owner, 'CFO');
});
test('E06', 'edge: executable quote 30 minutes old -> STALE_RATE; 10 minutes old -> none', function () {
  var d = ds('REF-DELAY');
  d.rates.push({ id: 'R-TEST-Q', type: 'EXECUTABLE_QUOTE', use: 'spot_buy', pair: 'USD/VND', rate: 25400, day: 45,
    bank: 'SIM-BANK-A', timestamp: D.ts(45, '09:30'), source: 'test' });
  var ex = find(E.detectExceptions(d), 'STALE_RATE');
  eq(ex.length, 1, 'stale count'); eq(ex[0].sourceIds[0], 'R-TEST-Q');
  d.rates[d.rates.length - 1].timestamp = D.ts(45, '09:50');
  eq(find(E.detectExceptions(d), 'STALE_RATE').length, 0, 'fresh');
});
test('E07', 'REF-POSTING: POSTING_DIFFERENCE VND -0.5m on Day 75 conversion (posted 1,259.5m vs 1,260.0m)', function () {
  var ex = find(E.detectExceptions(ds('REF-POSTING')), 'POSTING_DIFFERENCE');
  eq(ex.length, 1, 'count');
  eq(ex[0].vnd, -500000, 'diff'); eq(ex[0].day, 75); eq(ex[0].usd, 50000);
  ok(ex[0].sourceIds.indexOf('CONV-D75') >= 0, 'source leg');
  eq(ex[0].expectedVnd, 1260000000, 'rate x amount'); eq(ex[0].postedVnd, 1259500000, 'posted');
});
test('E08', 'REF-POSTING: "FX conversion fee" VND 1.0m -> FEE_REVIEW citing Circular 02/2021 Art. 8, no ruling', function () {
  var ex = find(E.detectExceptions(ds('REF-POSTING')), 'FEE_REVIEW');
  eq(ex.length, 1); eq(ex[0].vnd, 1000000); eq(ex[0].day, 75);
  ok(/Circular 02\/2021/.test(ex[0].message) && /Art\. 8/.test(ex[0].message), 'cites circular');
  ok(/review/i.test(ex[0].message), 'asks for review');
  ok(!/illegal|unlawful|prohibited|violat/i.test(ex[0].message), 'does not rule');
});
test('E09', 'REF-POSTING: mismatch and shortfall shown as RESOLVED by Path A', function () {
  var all = E.detectExceptions(ds('REF-POSTING'));
  eq(find(all, 'MATURITY_MISMATCH')[0].status, 'RESOLVED');
  eq(find(all, 'LIQUIDITY_SHORTFALL')[0].status, 'RESOLVED');
});
test('E10', 'REF-DELAY account-service charge does not trigger FEE_REVIEW', function () {
  var s = E.settle(ds('REF-DELAY'), 'A');
  eq(find(E.detectExceptions(ds('REF-DELAY'), { settlement: s }), 'FEE_REVIEW').length, 0);
});

// ---------------------------------------------------------------- policy calculator
console.log('Policy cover');
function pol(over) {
  var p = { exposureUsd: 100000, direction: 'RECEIVABLE', budgetRate: 25600, forwardRate: 25700,
    stressedRate: 24700, lossLimitVnd: 40000000, deliverableUsd: 50000 };
  for (var k in over) p[k] = over[k];
  return E.policyCover(p);
}
test('P01', 'stress 24,700, limit 40m -> 50.0%, USD 50,000, FEASIBLE', function () {
  var r = pol({});
  eq(r.unhedgedLossVnd, 90000000, 'unhedged loss');
  eq(E.fmt.pct(r.hedgeRatio), '50.0%', 'ratio'); eq(r.requiredUsd, 50000, 'usd'); eq(r.status, 'FEASIBLE');
});
test('P02', 'limit 30m -> 60.0%, USD 60,000 > deliverable 50,000 -> INFEASIBLE, to CFO, loss at cap VND 40.0m', function () {
  var r = pol({ lossLimitVnd: 30000000 });
  eq(E.fmt.pct(r.hedgeRatio), '60.0%'); eq(r.requiredUsd, 60000); eq(r.status, 'INFEASIBLE');
  eq(r.reason, 'LIQUIDITY_CAP'); eq(r.escalateTo, 'CFO'); eq(r.capUsd, 50000); eq(r.lossAtCapVnd, 40000000);
});
test('P03', 'pre-delay view: 3.7% from budget 25,600 -> 24,652.8; maturity Day 67, deliverable 100,000 -> 52.3%, USD 53,000, FEASIBLE', function () {
  eq(E.stressedRate(25600, D.stressBands['3m'].bad, 'RECEIVABLE'), 24652.8, 'stressed');
  var inp = E.policyInputs(ds('REF0'), { stressPct: D.stressBands['3m'].bad, forwardRate: 25700, lossLimitVnd: 40000000 });
  eq(inp.budgetRate, 25600, 'stress measured from budget rate'); eq(inp.stressedRate, 24652.8, 'stressed');
  eq(inp.maturityDay, 67, 'maturity'); eq(inp.deliverableUsd, 100000, 'deliverable');
  var r = E.policyCover(inp);
  eq(r.unhedgedLossVnd, 94720000, 'loss');
  eq(E.fmt.pct(r.hedgeRatio), '52.3%'); eq(r.requiredUsd, 53000); eq(r.status, 'FEASIBLE');
});
test('P04', 'deliverable USD = receipts on/before maturity: REF-DELAY Day 60 50,000, Day 82 100,000; REF0 Day 67 100,000; override wins', function () {
  eq(E.deliverableUsd(ds('REF-DELAY'), 60), 50000);
  eq(E.deliverableUsd(ds('REF-DELAY'), 82), 100000);
  eq(E.deliverableUsd(ds('REF0'), 67), 100000);
  eq(E.deliverableUsd(ds('REF-DELAY'), 82, 30000), 30000, 'override');
  var inp = E.policyInputs(ds('REF-DELAY'), { stressPct: 3.7, forwardRate: 25700, lossLimitVnd: 40000000, deliverableUsd: 50000 });
  eq(inp.deliverableUsd, 50000, 'override via policyInputs');
});
test('P08', 'REF-DELAY at Day 45: existing cover 60,000, required 53,000, additional 0 (timing problem, not cover)', function () {
  var inp = E.policyInputs(ds('REF-DELAY'), { stressPct: D.stressBands['3m'].bad, forwardRate: 25700, lossLimitVnd: 40000000 });
  eq(inp.maturityDay, 82, 'maturity after delay'); eq(inp.deliverableUsd, 100000, 'deliverable by Day 82');
  var r = E.policyCover(inp);
  eq(r.existingCoverUsd, 60000, 'existing'); eq(r.requiredCoverUsd, 53000, 'required');
  eq(r.additionalCoverUsd, 0, 'additional'); eq(r.status, 'FEASIBLE');
});
test('P09', 'additional cover = required - existing when positive (limit 30m, explicit deliverable 50,000, existing 20,000)', function () {
  var r = pol({ lossLimitVnd: 30000000, existingHedgeUsd: 20000 });
  eq(r.requiredCoverUsd, 60000); eq(r.existingCoverUsd, 20000); eq(r.additionalCoverUsd, 40000); eq(r.status, 'INFEASIBLE');
  eq(pol({}).existingCoverUsd, 0, 'existing defaults to 0');
});
test('P05', 'edge: limit above unhedged loss -> cover 0%, USD 0', function () {
  var r = pol({ lossLimitVnd: 95000000 });
  eq(r.status, 'WITHIN_LIMIT'); eq(r.hedgeRatio, 0); eq(r.requiredUsd, 0);
});
test('P06', 'edge: forward <= stressed spot -> NO_BENEFIT, explained, no divide by zero', function () {
  [24700, 24600].forEach(function (f) {
    var r = pol({ forwardRate: f });
    eq(r.status, 'NO_BENEFIT', 'status @' + f); eq(r.hedgeRatio, null, 'ratio'); eq(r.requiredUsd, null, 'usd');
    ok(typeof r.explanation === 'string' && r.explanation.length > 20, 'explanation');
    ok(JSON.stringify(r).indexOf('Infinity') < 0 && JSON.stringify(r).indexOf('NaN') < 0, 'no Infinity/NaN');
  });
});
test('P07', 'edge: zero exposure -> NO_EXPOSURE, 0', function () {
  var r = pol({ exposureUsd: 0 });
  eq(r.status, 'NO_EXPOSURE'); eq(r.hedgeRatio, 0); eq(r.requiredUsd, 0);
});

// ---------------------------------------------------------------- maturity rules
console.log('Maturity rules');
test('M01', 'new-hedge maturity: Day 67 before delay, Day 82 after', function () {
  var o = ds('REF-DELAY').obligations[0];
  eq(E.newHedgeMaturityDay(o.changeHistory[0].before), 67, 'before');
  eq(E.newHedgeMaturityDay(o.schedule), 82, 'after');
});
test('M02', 'term-change swap far leg = new receipt day 75; tenor rule 3-365', function () {
  var d = ds('REF-DELAY');
  eq(E.swapFarLegDay(d.obligations[0], d.forwards[0]), 75);
  eq(E.tenorOk(2), false); eq(E.tenorOk(3), true); eq(E.tenorOk(365), true); eq(E.tenorOk(366), false);
});

// ---------------------------------------------------------------- settlement + bridge
console.log('Settlement and variance bridge');
test('S01', 'Path A: spot buy USD 10,000 Day 60 at 25,300 = VND 253.0m; actual VND 2,548.0m', function () {
  var s = E.settle(ds('REF-DELAY'), 'A');
  eq(s.ok, true);
  var spot = s.legs.filter(function (l) { return l.kind === 'spot'; });
  eq(spot.length, 1); eq(spot[0].usd, 10000); eq(spot[0].day, 60); eq(spot[0].rate, 25300); eq(spot[0].vnd, -253000000);
  var conv = s.legs.filter(function (l) { return l.kind === 'conversion'; });
  eq(conv.length, 1); eq(conv[0].usd, 50000); eq(conv[0].day, 75); eq(conv[0].rate, 25200);
  eq(s.expectedVnd, 2548000000, 'actual');
  eq(s.bankRecordedVnd, 2548000000, 'bank recorded (simulated postings)');
});
test('S02', 'Path A bridge: market -32.5, forward +24.0, swap 0, spread -2.5, fees -1.0, residual 0.0', function () {
  var b = E.varianceBridge(ds('REF-DELAY'), E.settle(ds('REF-DELAY'), 'A'));
  eq(m(b.budgetVnd), 2560.0, 'budget');
  eq(component(b, 'market'), -32.5, 'market'); eq(component(b, 'forward'), 24.0, 'forward');
  eq(component(b, 'swap'), 0, 'swap'); eq(component(b, 'spread'), -2.5, 'spread'); eq(component(b, 'fees'), -1.0, 'fees');
  eq(b.residualVnd, 0, 'residual'); eq(b.explainedVnd, 2548000000, 'explained');
});
test('S03', 'Path B: near buy 10,000 @25,300, far sell 10,000 Day 75 @25,340, convert 40,000 @25,200 -> VND 2,549.4m', function () {
  var s = E.settle(ds('REF-DELAY'), 'B');
  var near = s.legs.filter(function (l) { return l.id === 'SWAP-NEAR-D60'; })[0];
  var far = s.legs.filter(function (l) { return l.id === 'SWAP-FAR-D75'; })[0];
  eq(near.side, 'BUY'); eq(near.usd, 10000); eq(near.rate, 25300);
  eq(far.side, 'SELL'); eq(far.usd, 10000); eq(far.rate, 25340); eq(far.day, 75);
  var conv = s.legs.filter(function (l) { return l.kind === 'conversion'; });
  eq(conv.length, 1); eq(conv[0].usd, 40000); eq(conv[0].rate, 25200);
  eq(s.expectedVnd, 2549400000);
});
test('S04', 'Path B bridge: market -32.5, forward +24.0, swap +0.9, spread -2.0, fees -1.0, residual 0.0', function () {
  var b = E.varianceBridge(ds('REF-DELAY'), E.settle(ds('REF-DELAY'), 'B'));
  eq(component(b, 'market'), -32.5); eq(component(b, 'forward'), 24.0); eq(component(b, 'swap'), 0.9);
  eq(component(b, 'spread'), -2.0); eq(component(b, 'fees'), -1.0); eq(b.residualVnd, 0);
  eq(b.explainedVnd, 2549400000);
});
test('S05', 'REF0: 40,000 converted at 25,280 -> VND 2,552.2m; market -30.0, forward +24.0, spread -0.8, fees -1.0', function () {
  var d = ds('REF0'); var s = E.settle(d, 'NONE'); var b = E.varianceBridge(d, s);
  eq(s.expectedVnd, 2552200000, 'actual');
  eq(component(b, 'market'), -30.0); eq(component(b, 'forward'), 24.0); eq(component(b, 'swap'), 0);
  eq(component(b, 'spread'), -0.8); eq(component(b, 'fees'), -1.0); eq(b.residualVnd, 0);
});
test('S06', 'REF-POSTING: bank-recorded VND 2,547.5m, explained 2,548.0m, residual -0.5m', function () {
  var d = ds('REF-POSTING'); var s = E.settle(d, d.settledPath); var b = E.varianceBridge(d, s);
  eq(s.postingsSource, 'bank', 'uses bank postings');
  eq(b.bankRecordedVnd, 2547500000, 'bank recorded'); eq(b.explainedVnd, 2548000000, 'explained');
  eq(b.residualVnd, -500000, 'residual'); eq(component(b, 'market'), -32.5); eq(component(b, 'spread'), -2.5);
});
test('S07', 'bridge identity: budget + components = computed actual, for A, B, REF0', function () {
  [['REF-DELAY', 'A'], ['REF-DELAY', 'B'], ['REF0', 'NONE']].forEach(function (c) {
    var s = E.settle(ds(c[0]), c[1]); var b = E.varianceBridge(ds(c[0]), s);
    eq(b.modelGapVnd, 0, c.join('/') + ' model gap');
    eq(b.explainedVnd, s.expectedVnd, c.join('/'));
  });
});
test('S08', 'settle with no path while a mismatch is open -> SHORTFALL_UNRESOLVED, no numbers invented', function () {
  var s = E.settle(ds('REF-DELAY'), 'NONE');
  eq(s.ok, false); eq(s.error, 'SHORTFALL_UNRESOLVED'); eq(s.expectedVnd, undefined);
});
test('S09', 'engine does not mutate its inputs', function () {
  var d = ds('REF-DELAY'); var before = JSON.stringify(d);
  E.buildExposure(d); E.buildLadder(d); E.detectExceptions(d); E.settle(d, 'A'); E.settle(d, 'B');
  E.maturityOptions(d, D.stressBands);
  eq(JSON.stringify(d), before);
});

// ---------------------------------------------------------------- maturity options
console.log('Maturity options');
test('O01', 'REF-DELAY: mismatch USD 10,000; Path A base 2,548.0m, Path B base 2,549.4m; no "recommended" field', function () {
  var o = E.maturityOptions(ds('REF-DELAY'), D.stressBands);
  eq(o.mismatchUsd, 10000); eq(o.day, 60); eq(o.newReceiptDay, 75);
  eq(o.paths.length, 2); eq(o.paths[0].id, 'A'); eq(o.paths[1].id, 'B');
  eq(o.paths[0].baseVnd, 2548000000); eq(o.paths[1].baseVnd, 2549400000);
  ok(!/recommend/i.test(JSON.stringify(o)), 'no recommendation');
});
test('O02', '1m moves 0.5/1.9/4.1% both ways; bad down: A VND 2,528,819,500, B VND 2,530,210,000', function () {
  // Hand calc, move -1.9% on unfixed rates; conversion keeps its fixed 50 points below the stressed benchmark:
  // spot D60 = 25,300 x 0.981 = 24,819.3; benchmark D75 = 25,250 x 0.981 = 24,770.25; conversion = 24,720.25
  // A = 1,542,000,000 - 10,000 x 24,819.3 + 50,000 x 24,720.25 - 1,000,000 = 2,528,819,500
  // B = 1,542,000,000 - 253,000,000 + 253,400,000 + 40,000 x 24,720.25 - 1,000,000 = 2,530,210,000
  var o = E.maturityOptions(ds('REF-DELAY'), D.stressBands);
  var a = o.paths[0].scenarios, b = o.paths[1].scenarios;
  eq(JSON.stringify(a.map(function (s) { return [s.band, s.pct]; })), '[["typical",0.5],["bad",1.9],["severe",4.1]]');
  eq(a[1].downVnd, 2528819500, 'A bad down'); eq(b[1].downVnd, 2530210000, 'B bad down');
  ok(a[1].upVnd > o.paths[0].baseVnd && b[1].upVnd > o.paths[1].baseVnd, 'up moves raise VND for a USD-long exporter');
});
test('O04', 'stressed conversion keeps a fixed 50-point spread below the stressed benchmark (not scaled)', function () {
  // -1.9%: benchmark D75 24,770.25 -> conversion 24,720.25; +1.9%: 25,729.75 -> 25,679.75
  var down = E.settle(ds('REF-DELAY'), 'A', { shift: -0.019 }), up = E.settle(ds('REF-DELAY'), 'A', { shift: 0.019 });
  function conv(s) { return s.legs.filter(function (l) { return l.kind === 'conversion'; })[0]; }
  eq(conv(down).rate, 24720.25, 'down conversion'); eq(conv(down).benchmarkRate, 24770.25, 'down benchmark');
  eq(conv(up).rate, 25679.75, 'up conversion'); eq(conv(up).benchmarkRate - conv(up).rate, 50, 'spread 50 points');
  eq(down.legs.filter(function (l) { return l.id === 'FWD-001'; })[0].rate, 25700, 'forward fixed');
  var b = E.settle(ds('REF-DELAY'), 'B', { shift: -0.019 });
  eq(b.legs.filter(function (l) { return l.id === 'SWAP-FAR-D75'; })[0].rate, 25340, 'swap fixed');
});
test('O03', 'REF0: no mismatch -> no options, numbers only', function () {
  var o = E.maturityOptions(ds('REF0'), D.stressBands);
  eq(o.mismatchUsd, 0); eq(o.paths.length, 0);
});

// ---------------------------------------------------------------- confirmation validation
console.log('Confirmation validation');
function conf(over) {
  var c = { id: 'FWD-002', entity: 'SYN-GARMENT', bank: 'SIM-BANK-A', side: 'SELL', usd: 30000, rate: 25500,
    tradeDay: 45, valueDay: 82, obligationId: 'INV-001', authorisedSignatory: 'SIM-BANK-A signatory 02 (synthetic)' };
  for (var k in over) c[k] = over[k];
  return c;
}
function codes(r) { return r.errors.map(function (e) { return e.code; }); }
test('V01', 'valid confirmation passes; FWD-001 validates against a portfolio without it', function () {
  var r = E.validateConfirmation(conf({}), ds('REF-DELAY'));
  eq(r.valid, true, JSON.stringify(r.errors)); eq(r.allocation.allocatedUsd, 30000);
  var d = ds('REF-DELAY'); var f1 = d.forwards[0]; d.forwards = [];
  eq(E.validateConfirmation(f1, d).valid, true);
});
test('V02', 'missing authorisedSignatory -> MISSING_FIELD', function () {
  var r = E.validateConfirmation(conf({ authorisedSignatory: '  ' }), ds('REF-DELAY'));
  eq(r.valid, false); ok(r.errors.some(function (e) { return e.code === 'MISSING_FIELD' && e.field === 'authorisedSignatory'; }));
});
test('V03', 'edge: duplicate confirmation id FWD-001 -> DUPLICATE_ID', function () {
  var r = E.validateConfirmation(conf({ id: 'FWD-001' }), ds('REF-DELAY'));
  eq(r.valid, false); ok(codes(r).indexOf('DUPLICATE_ID') >= 0);
});
test('V04', 'edge: tenor 2 days -> TENOR_OUT_OF_RANGE; 3 and 365 accepted; 366 rejected', function () {
  ok(codes(E.validateConfirmation(conf({ tradeDay: 45, valueDay: 47 }), ds('REF-DELAY'))).indexOf('TENOR_OUT_OF_RANGE') >= 0, '2');
  eq(E.validateConfirmation(conf({ tradeDay: 45, valueDay: 48 }), ds('REF-DELAY')).valid, true, '3');
  eq(E.validateConfirmation(conf({ tradeDay: 45, valueDay: 410 }), ds('REF-DELAY')).valid, true, '365');
  ok(codes(E.validateConfirmation(conf({ tradeDay: 45, valueDay: 411 }), ds('REF-DELAY'))).indexOf('TENOR_OUT_OF_RANGE') >= 0, '366');
});
test('V05', 'wrong entity -> ENTITY_MISMATCH; unknown bank -> UNKNOWN_BANK', function () {
  var r = E.validateConfirmation(conf({ entity: 'OTHER-CO', bank: 'SOME-BANK' }), ds('REF-DELAY'));
  ok(codes(r).indexOf('ENTITY_MISMATCH') >= 0); ok(codes(r).indexOf('UNKNOWN_BANK') >= 0);
});
test('V06', 'allocation capped: hedge cap = unhedged USD 40,000; term-change cap = mismatched USD 10,000', function () {
  var r = E.validateConfirmation(conf({ usd: 50000 }), ds('REF-DELAY'));
  eq(r.valid, true); eq(r.allocation.capUsd, 40000); eq(r.allocation.allocatedUsd, 40000); eq(r.allocation.unallocatedUsd, 10000);
  ok(r.warnings.some(function (w) { return w.code === 'ALLOCATION_CAPPED'; }));
  var t = E.validateConfirmation(conf({ usd: 25000, side: 'BUY', valueDay: 60 }), ds('REF-DELAY'), { purpose: 'term_change' });
  eq(t.allocation.capUsd, 10000); eq(t.allocation.allocatedUsd, 10000);
});
test('V07', 'capped allocation also raises OVER_HEDGE for the unallocated USD 10,000 (VND 255.0m at 25,500)', function () {
  var c = conf({ usd: 50000 });
  var r = E.validateConfirmation(c, ds('REF-DELAY'));
  eq(r.exceptions.length, 1, 'one exception');
  var x = r.exceptions[0];
  eq(x.type, 'OVER_HEDGE'); eq(x.usd, 10000); eq(x.vnd, 255000000); eq(x.day, 82); eq(x.owner, 'CFO'); eq(x.severity, 'HIGH');
  ok(x.sourceIds.indexOf('FWD-002') >= 0 && x.sourceIds.indexOf('INV-001') >= 0, 'sources');
  eq(E.validateConfirmation(conf({}), ds('REF-DELAY')).exceptions.length, 0, 'none when within cap');
  var d = ds('REF-DELAY'); d.forwards.push(c);
  var ex = find(E.detectExceptions(d), 'OVER_HEDGE');
  eq(ex.length, 1, 'portfolio view agrees'); eq(ex[0].usd, 10000);
});

// ---------------------------------------------------------------- audit hash chain
console.log('Audit log');
function nodeSha(s) { return crypto.createHash('sha256').update(s, 'utf8').digest('hex'); }
test('A01', 'plain-JS SHA-256 matches known vectors and Node crypto (ASCII, empty, Vietnamese, emoji, long)', function () {
  eq(E.sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'abc');
  eq(E.sha256(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'empty');
  ['Tỷ giá USD/VND – Đồng', 'fee 💵', new Array(1001).join('x'), new Array(56).join('a'), new Array(65).join('b')]
    .forEach(function (s) { eq(E.sha256(s), nodeSha(s), 'len ' + s.length); });
});
function sampleLog() {
  var log = [];
  log = E.auditAppend(log, { timestamp: D.ts(45, '09:10'), actor: 'acc-01', role: 'Treasury accountant', action: 'SCHEDULE_CHANGE', details: { id: 'CHG-001' } });
  log = E.auditAppend(log, { timestamp: D.ts(45, '09:20'), actor: 'acc-01', role: 'Treasury accountant', action: 'EXCEPTION_RAISED', details: { type: 'MATURITY_MISMATCH', usd: 10000 } });
  log = E.auditAppend(log, { timestamp: D.ts(45, '10:00'), actor: 'cfo-01', role: 'CFO', action: 'PATH_CHOSEN', details: { path: 'B' } });
  return log;
}
test('A02', 'append 3 entries -> chain verifies, prevHash links, input not mutated', function () {
  var log = sampleLog();
  eq(log.length, 3); eq(log[0].prevHash, E.GENESIS_HASH); eq(log[1].prevHash, log[0].hash); eq(log[2].prevHash, log[1].hash);
  eq(E.auditVerify(log).ok, true);
  var copy = log.slice(); E.auditAppend(log, { action: 'X' }); eq(log.length, 3); eq(log[2], copy[2]);
});
test('A03', 'edge: tampered entry (amount edited) detected at index 1', function () {
  var log = sampleLog(); log[1].details.usd = 1000;
  var v = E.auditVerify(log); eq(v.ok, false); eq(v.brokenAt, 1); eq(v.reason, 'HASH_MISMATCH');
});
test('A04', 'edge: tamper + recomputed own hash still detected via next prevHash; deleted entry detected', function () {
  var log = sampleLog(); log[1].details.usd = 1000;
  var rec = {}; for (var k in log[1]) if (k !== 'hash') rec[k] = log[1][k];
  log[1].hash = E.sha256(E.canonicalJson(rec));
  var v = E.auditVerify(log); eq(v.ok, false); eq(v.brokenAt, 2); eq(v.reason, 'CHAIN_BROKEN');
  var log2 = sampleLog(); log2.splice(1, 1);
  eq(E.auditVerify(log2).ok, false);
});

// ---------------------------------------------------------------- UI view model (analyse) – every displayed number
console.log('View model for the UI');
test('K01', 'REF-DELAY, no decision: KPIs 100,000 / 60.0% / 40,000 / 2,560.0m / min -10,000 Day 60 / 2 open (2 HIGH) / awaiting decision', function () {
  var a = E.analyse(ds('REF-DELAY'), {});
  var k = a.kpis;
  eq(k.netUsd, 100000); eq(k.coverPct, 60); eq(k.residualUsd, 40000); eq(k.budgetVnd, 2560000000);
  eq(k.minBalanceUsd, -10000, 'min'); eq(k.minBalanceDay, 60, 'min day');
  eq(k.openExceptions, 2, 'open'); eq(k.highExceptions, 2, 'high');
  eq(k.outcomeVnd, null, 'no outcome yet'); eq(k.status, 'AWAITING_DECISION'); eq(a.path, null);
  eq(a.settlement, null); eq(a.options.mismatchUsd, 10000);
});
test('K02', 'REF-DELAY + CFO choice: A -> 2,548.0m (variance -12.0m, 0 open); B -> 2,549.4m (variance -10.6m)', function () {
  var a = E.analyse(ds('REF-DELAY'), { choice: 'A' });
  eq(a.path, 'A'); eq(a.kpis.outcomeVnd, 2548000000); eq(a.kpis.varianceVnd, -12000000); eq(a.kpis.outcomeKind, 'PROJECTED');
  eq(a.kpis.openExceptions, 0, 'mismatch + shortfall resolved');
  var b = E.analyse(ds('REF-DELAY'), { choice: 'B' });
  eq(b.kpis.outcomeVnd, 2549400000); eq(b.kpis.varianceVnd, -10600000); eq(b.bridge.components.swap, 900000);
});
test('K03', 'REF0 -> 2,552.2m (variance -7.8m); REF-POSTING -> actual 2,547.5m (variance -12.5m), 2 open MEDIUM, choice ignored', function () {
  var r0 = E.analyse(ds('REF0'), {});
  eq(r0.path, 'NONE'); eq(r0.kpis.outcomeVnd, 2552200000); eq(r0.kpis.varianceVnd, -7800000); eq(r0.kpis.openExceptions, 0);
  var rp = E.analyse(ds('REF-POSTING'), { choice: 'B' });
  eq(rp.path, 'A', 'settled path wins'); eq(rp.kpis.outcomeKind, 'ACTUAL'); eq(rp.kpis.outcomeVnd, 2547500000);
  eq(rp.kpis.varianceVnd, -12500000); eq(rp.kpis.openExceptions, 2); eq(rp.kpis.highExceptions, 0);
});
test('K04', 'bridge steps (waterfall): Path A running totals 2,560.0 > 2,527.5 > 2,551.5 > 2,551.5 > 2,549.0 > 2,548.0 = 2,548.0', function () {
  var a = E.analyse(ds('REF-DELAY'), { choice: 'A' });
  var st = a.bridgeSteps;
  eq(JSON.stringify(st.map(function (s) { return s.key; })),
    '["budget","market","forward","swap","spread","fees","explained","residual","bankRecorded"]');
  eq(JSON.stringify(st.map(function (s) { return s.end; })),
    '[2560000000,2527500000,2551500000,2551500000,2549000000,2548000000,2548000000,2548000000,2548000000]');
  eq(st[1].start, 2560000000); eq(st[1].vnd, -32500000); eq(st[0].type, 'total'); eq(st[1].type, 'delta');
  var p = E.analyse(ds('REF-POSTING'), {}).bridgeSteps;
  eq(p[7].vnd, -500000, 'residual step'); eq(p[8].end, 2547500000, 'bank recorded');
});
test('K05', 'opening balances from dataset usdBalances (sum across banks); feeds the ladder', function () {
  eq(JSON.stringify(E.openingBalancesFromDataset(ds('REF-DELAY'))), '{"USD":0,"VND":0}');
  var d = ds('REF-DELAY'); d.usdBalances = [{ bank: 'SIM-BANK-A', usd: 3000 }, { bank: 'SIM-BANK-B', usd: 7000 }];
  eq(E.openingBalancesFromDataset(d).USD, 10000);
  var a = E.analyse(d, {});
  eq(a.ladder.openingUsd, 10000); eq(a.kpis.minBalanceUsd, 0); eq(a.kpis.highExceptions, 1, 'mismatch only, no shortfall');
});
test('K06', 'parse user input: VND millions -> integer VND; USD and rates; blanks -> null', function () {
  eq(E.parseVndM('40'), 40000000); eq(E.parseVndM('1,259.5'), 1259500000); eq(E.parseVndM(' 30.0 '), 30000000);
  eq(E.parseVndM(''), null); eq(E.parseVndM('abc'), null);
  eq(E.parseNumber('50,000'), 50000); eq(E.parseNumber('24,652.8'), 24652.8); eq(E.parseNumber(''), null); eq(E.parseNumber('x'), null);
});

// ---------------------------------------------------------------- Path B = swap requested, not yet confirmed
console.log('Path decision states');
function exOf(a, type) { return a.exceptions.filter(function (e) { return e.type === type; })[0]; }
test('B01', 'Path B chosen, no swap confirmation: both AWAITING_BANK_CONFIRMATION (still open); mismatch MEDIUM, shortfall stays HIGH; projected 2,549.4m pending', function () {
  var a = E.analyse(ds('REF-DELAY'), { choice: 'B' });
  ['MATURITY_MISMATCH', 'LIQUIDITY_SHORTFALL'].forEach(function (t) {
    eq(exOf(a, t).status, 'AWAITING_BANK_CONFIRMATION', t + ' status');
  });
  eq(exOf(a, 'MATURITY_MISMATCH').severity, 'MEDIUM', 'mismatch severity');
  eq(exOf(a, 'LIQUIDITY_SHORTFALL').severity, 'HIGH', 'shortfall severity: cash gap is real until the bank confirms');
  eq(a.kpis.openExceptions, 2, 'still open'); eq(a.kpis.highExceptions, 1, 'shortfall HIGH');
  eq(a.kpis.outcomeVnd, 2549400000, 'projected'); eq(a.kpis.outcomeKind, 'PROJECTED'); eq(a.kpis.pendingBankConfirmation, true);
});
test('B02', 'Path A chosen: mismatch + shortfall RESOLVED (HIGH kept), 0 open, not pending', function () {
  var a = E.analyse(ds('REF-DELAY'), { choice: 'A' });
  eq(exOf(a, 'MATURITY_MISMATCH').status, 'RESOLVED'); eq(exOf(a, 'LIQUIDITY_SHORTFALL').status, 'RESOLVED');
  eq(a.kpis.openExceptions, 0); eq(a.kpis.pendingBankConfirmation, false); eq(a.kpis.outcomeVnd, 2548000000);
});
test('B03', 'Path B + matching swap confirmation (USD 10,000, Day 60 -> Day 75): RESOLVED, 0 open; a confirmation for the wrong amount does not close it', function () {
  var d = ds('REF-DELAY');
  d.swapConfirmations = [{ id: 'SWP-001', obligationId: 'INV-001', bank: 'SIM-BANK-A', usd: 10000, nearDay: 60, farDay: 75, nearRate: 25300, farRate: 25340 }];
  var a = E.analyse(d, { choice: 'B' });
  eq(exOf(a, 'MATURITY_MISMATCH').status, 'RESOLVED'); eq(exOf(a, 'LIQUIDITY_SHORTFALL').status, 'RESOLVED');
  eq(a.kpis.openExceptions, 0); eq(a.kpis.pendingBankConfirmation, false); eq(a.kpis.outcomeVnd, 2549400000);
  d.swapConfirmations[0].usd = 5000;
  eq(exOf(E.analyse(d, { choice: 'B' }), 'MATURITY_MISMATCH').status, 'AWAITING_BANK_CONFIRMATION', 'partial swap');
});
test('U01', 'synthetic calendar labels: Day 45 = 15 Aug 2026; decision stamp "Day 45 · 15 Aug 2026 · 08:31 local"', function () {
  eq(D.dayDate(45), '15 Aug 2026'); eq(D.dayDate(0), '1 Jul 2026'); eq(D.dayDate(75), '14 Sep 2026');
  eq(D.decisionStamp(45, '2026-12-16T08:31:22+07:00'), 'Day 45 · 15 Aug 2026 · 08:31 local');
  eq(D.sentLabel(45, '2026-12-16T08:31:22+07:00'), 'Sent to CFO – Day 45 (15 Aug 2026), 08:31 local');
});

// ---------------------------------------------------------------- UI regression (ui.js against a stub DOM; plain Node, no browser)
console.log('UI regression (stub DOM)');
function uiHarness(store) {
  var els = {}, listeners = {};
  function el(id) { if (!els[id]) els[id] = { id: id, innerHTML: '', value: '', textContent: '' }; return els[id]; }
  var c = { console: { log: function () {} } };
  c.window = c;
  c.localStorage = { getItem: function (k) { return store[k] || null; }, setItem: function (k, v) { store[k] = v; } };
  c.confirm = function () { return true; };
  c.DOMParser = MiniDOMParser; // browsers have DOMParser; Node needs the stand-in
  c.document = { getElementById: el, addEventListener: function (t, f) { listeners[t] = f; } };
  vm.createContext(c);
  ['js/data.js', 'js/engine.js', 'js/import.js', 'js/ui.js'].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), c, { filename: f });
  });
  return {
    el: el,
    click: function (action, attrs) {
      attrs = attrs || {}; attrs['data-action'] = action;
      var node = { disabled: false, getAttribute: function (k) { return attrs[k] === undefined ? null : attrs[k]; } };
      listeners.click({ target: { closest: function () { return node; } } });
    },
    input: function (key, val) {
      listeners.input({ target: { tagName: 'INPUT', value: val, getAttribute: function (k) { return k === 'data-calc' ? key : null; } } });
    },
    change: function (id, val) { listeners.change({ target: { id: id, value: val, getAttribute: function () { return null; } } }); },
    state: function () { return JSON.parse(store['fxshield.state.v1']); }
  };
}
test('R01', 'policy "Send to CFO" gives feedback: button disabled + "Sent to CFO – Day 45 (15 Aug 2026), hh:mm local"; persists; Reset clears', function () {
  var store = {}, u = uiHarness(store);
  u.click('nav', { 'data-screen': 'exposure' });
  u.input('stressedOverride', '24,700'); u.input('lossLimitM', '30'); u.input('deliverableOverride', '50,000');
  var html = u.el('calc-result').innerHTML;
  ok(/INFEASIBLE/.test(html) && /data-action="send-policy"(?![^>]*disabled)/.test(html), 'button enabled before send');
  u.click('send-policy');
  html = u.el('calc-result').innerHTML;
  ok(/Sent to CFO – Day 45 \(15 Aug 2026\), \d\d:\d\d local/.test(html), 'sent label shown');
  ok(/data-action="send-policy"[^>]*disabled/.test(html), 'button disabled');
  u.click('send-policy');
  eq(u.state().ds['REF-DELAY'].policyCases.length, 1, 'second click ignored');
  var u2 = uiHarness(store); u2.click('nav', { 'data-screen': 'exposure' });
  ok(/Sent to CFO – Day 45/.test(u2.el('calc-result').innerHTML), 'persists after reload');
  u2.click('reset'); u2.click('nav', { 'data-screen': 'exposure' });
  ok(!/Sent to CFO/.test(u2.el('calc-result').innerHTML), 'reset clears');
});
test('R02', 'UI: Path B shows "Projected VND 2,549.4m – Path B, pending bank confirmation"; Settlement labelled "Projected (pending confirmation)"', function () {
  var u = uiHarness({});
  u.change('sel-role', 'CFO'); u.click('nav', { 'data-screen': 'dashboard' }); u.click('choose-path', { 'data-path': 'B' });
  ok(u.el('main').innerHTML.indexOf('Projected VND 2,549.4m – Path B, pending bank confirmation') >= 0, 'dashboard label');
  ok(/AWAITING/.test(u.el('main').innerHTML), 'status visible');
  u.click('nav', { 'data-screen': 'settlement' });
  ok(u.el('main').innerHTML.indexOf('Projected (pending confirmation)') >= 0, 'settlement label');
  ok(u.el('main').innerHTML.indexOf('Explained VND 2,549.4m · residual 0.0m') >= 0, 'waterfall total label');
  u.click('nav', { 'data-screen': 'audit' });
  ok(/Day 45 · 15 Aug 2026 · \d\d:\d\d local/.test(u.el('main').innerHTML), 'audit decision stamp');
});

// ---------------------------------------------------------------- Import & mapping (js/import.js)
console.log('Import & mapping');
// Minimal DOMParser stand-in for Node (the browser uses the real DOMParser). Produces DOM-like nodes with
// localName, children, textContent, getAttribute and a document with documentElement/getElementsByTagName.
function MiniDOMParser() {}
MiniDOMParser.prototype.parseFromString = function (xml) {
  function unesc(t) {
    return t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  }
  function mk(name, attrStr) {
    var n = { nodeName: name, localName: name.split(':').pop(), children: [], _text: '', _attrs: {} };
    (attrStr || '').replace(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g, function (_, k, __, a, b) { n._attrs[k] = unesc(a != null ? a : b); });
    n.getAttribute = function (k) { return k in n._attrs ? n._attrs[k] : null; };
    Object.defineProperty(n, 'textContent', { get: function () { return n._text + n.children.map(function (c) { return c.textContent; }).join(''); } });
    return n;
  }
  var re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)|(<)/g;
  var stack = [], root = null, m, bad = false;
  while ((m = re.exec(xml))) {
    if (m[7]) { bad = true; break; }
    if (m[1] != null) { if (stack.length) stack[stack.length - 1]._text += m[1]; }
    else if (m[2]) { var top = stack.pop(); if (!top || top.nodeName !== m[2]) { bad = true; break; } }
    else if (m[3]) {
      var n = mk(m[3], m[4]);
      if (stack.length) stack[stack.length - 1].children.push(n); else if (!root) root = n; else { bad = true; break; }
      if (!m[5]) stack.push(n);
    } else if (m[6] != null) { if (stack.length) stack[stack.length - 1]._text += unesc(m[6]); else if (m[6].trim()) { bad = true; break; } }
  }
  if (stack.length || !root) bad = true;
  return {
    documentElement: bad ? null : root,
    getElementsByTagName: function (t) { return t === 'parsererror' && bad ? [{}] : []; }
  };
};
function camtSample(key) { return D.samples.camt053[key || 'REF-POSTING']; }
function camt(xml) { return I.parseCamt053(xml || camtSample(), MiniDOMParser); }
function importStatement(d, key) {
  var p = camt(camtSample(key));
  var v = I.validate('bankEntry', p.records, I.withStatements(I.contextFor(d, 'bankEntry', { banks: D.BANKS }), p.statements));
  return { p: p, v: v, r: I.importBankStatement(d, p, v) };
}
function erpParsed(csv) { return I.parseCsv(csv || D.samples.erpCsv); }
function colOf(sugg, header) { return sugg.columns.filter(function (c) { return c.header === header; })[0]; }
function erpValidate(d, csv) {
  var p = erpParsed(csv), sg = I.suggestMapping(p, 'erp');
  var recs = I.applyMapping(p, sg.columns.map(function (c) { return c.field; }));
  return I.validate('erp', recs, I.contextFor(d, 'erp', { banks: D.BANKS }));
}

test('I01', 'parseCsv: sample ERP CSV -> 10 headers, 3 rows, quoted "50,000" kept as one field, line numbers 2-4', function () {
  var p = erpParsed();
  eq(p.ok, true); eq(p.headers.length, 10, 'headers'); eq(p.rows.length, 3, 'rows');
  eq(p.rows[0][4], '50,000', 'quoted value'); eq(JSON.stringify(p.lineNos), '[2,3,4]');
  var q = I.parseCsv('﻿a;b\r\n1;"x;y"\r\n\r\n2;z\r\n');
  eq(q.delimiter, ';'); eq(q.rows.length, 2, 'blank line skipped'); eq(q.rows[0][1], 'x;y', 'quoted delimiter'); eq(q.headers[0], 'a', 'BOM stripped');
});
test('I02', 'normaliseName strips accents (incl. đ), case and punctuation', function () {
  eq(I.normaliseName('Ngày đến hạn'), 'ngay den han'); eq(I.normaliseName('Tổng giá trị HĐ'), 'tong gia tri hd');
  eq(I.normaliseName('Đơn vị'), 'don vi'); eq(I.normaliseName('  Inv. number '), 'inv number');
});
test('I03', 'mapping: every sample header -> expected field with confidence > 0.7', function () {
  var sg = I.suggestMapping(erpParsed(), 'erp');
  var expect = { 'So HD': 'id', 'Loai CN': 'direction', 'KH': 'counterparty', 'Ngay den han': 'dueDate', 'Gia tri USD': 'amount',
    'Tiền tệ': 'currency', 'Tỷ giá KH': 'budgetRate', 'Đơn vị': 'entity', 'Tổng giá trị HĐ': 'invoiceTotal' };
  Object.keys(expect).forEach(function (h) {
    var c = colOf(sg, h);
    ok(c, 'column ' + h); eq(c.field, expect[h], h + ' field');
    ok(c.confidence > 0.7, h + ' confidence ' + c.confidence);
  });
  eq(sg.missingRequired.length, 0, 'all required fields mapped');
});
test('I04', 'mapping: unrelated header gets no confident match ("Ghi chú" notes, "Mau sac" colour)', function () {
  var c = colOf(I.suggestMapping(erpParsed(), 'erp'), 'Ghi chú');
  eq(c.field, null, 'Ghi chú not mapped'); ok(c.confidence < I.CONFIDENT, 'low confidence ' + c.confidence);
  var p = I.parseCsv('So HD,Mau sac\nINV-009,Do\nINV-010,Xanh\n');
  var m = colOf(I.suggestMapping(p, 'erp'), 'Mau sac');
  eq(m.field, null); ok(m.confidence < I.CONFIDENT, 'Mau sac ' + m.confidence);
});
test('I05', 'mapping: English / abbreviated headers map by similarity + type sniffing', function () {
  var p = I.parseCsv('Inv. number,Customer,Due Date,Amount USD,Ccy\nINV-100,SYN-BUYER-05,2026-09-01,"12,000",USD\n');
  var sg = I.suggestMapping(p, 'erp');
  eq(colOf(sg, 'Inv. number').field, 'id'); ok(colOf(sg, 'Inv. number').confidence >= I.CONFIDENT, 'fuzzy id confident');
  eq(colOf(sg, 'Customer').field, 'counterparty'); eq(colOf(sg, 'Due Date').field, 'dueDate');
  eq(colOf(sg, 'Amount USD').field, 'amount'); eq(colOf(sg, 'Ccy').field, 'currency');
  ok(sg.missingRequired.indexOf('budgetRate') >= 0 && sg.missingRequired.indexOf('entity') >= 0, 'missing required listed');
});
test('I06', 'type parsing: amounts (US and VN formats), dates (dd/mm/yyyy, ISO) -> synthetic day', function () {
  eq(I.parseAmount('50,000'), 50000); eq(I.parseAmount('1.259.500.000'), 1259500000); eq(I.parseAmount('50000.00'), 50000);
  eq(I.parseAmount('24,652.8'), 24652.8); eq(I.parseAmount('abc'), null); eq(I.parseAmount(''), null); eq(I.parseAmount(60000), 60000);
  eq(I.parseDate('30/08/2026').day, 60); eq(I.parseDate('2026-09-14').day, 75); eq(I.parseDate('2026-09-15T09:00:00+07:00').day, 76);
  eq(I.parseDate('31/02/2026'), null, 'impossible date'); eq(I.parseDate('soon'), null);
});
test('I07', 'sample ERP: 2 valid rows, 1 deliberate error caught (row 4, currency "UDS"); valid total USD 100,000', function () {
  var v = erpValidate(ds('REF-DELAY'));
  eq(v.summary.total, 3); eq(v.summary.valid, 2); eq(v.summary.invalid, 1);
  var bad = v.rows.filter(function (r) { return r.status === 'INVALID'; })[0];
  eq(bad.rowNo, 4, 'row'); eq(bad.errors[0].code, 'CURRENCY_NOT_SUPPORTED'); ok(/UDS/.test(bad.errors[0].message), 'message names UDS');
  eq(v.summary.totals.usd, 100000, 'valid USD total');
});
test('I08', 'validation layer: missing field, type error, entity, duplicate in file, invoice total mismatch', function () {
  var h = 'So HD,Loai CN,KH,Ngay den han,Gia tri USD,Tiền tệ,Tỷ giá KH,Đơn vị,Tổng giá trị HĐ\n';
  var csv = h +
    'INV-201,AR,SYN-BUYER-03,01/10/2026,"40,000",USD,"25,600",SYN-GARMENT,"120,000"\n' +   // line 2: total mismatch (40+40 != 120)
    'INV-201,AR,SYN-BUYER-03,15/10/2026,"40,000",USD,"25,600",SYN-GARMENT,"120,000"\n' +   // line 3: total mismatch
    'INV-202,AR,,01/10/2026,abc,USD,"25,600",OTHER-CO,\n' +                                // line 4: missing KH, type error, entity
    'INV-203,AR,SYN-BUYER-04,01/10/2026,"5,000",USD,"25,600",SYN-GARMENT,\n' +            // line 5: ok
    'INV-203,AR,SYN-BUYER-04,01/10/2026,"5,000",USD,"25,600",SYN-GARMENT,\n';             // line 6: duplicate of line 5
  var v = erpValidate(ds('REF-DELAY'), csv);
  function codesAt(line) { return v.rows.filter(function (r) { return r.rowNo === line; })[0].errors.map(function (e) { return e.code; }); }
  ok(codesAt(2).indexOf('TOTAL_MISMATCH') >= 0 && codesAt(3).indexOf('TOTAL_MISMATCH') >= 0, 'totals');
  ok(codesAt(4).indexOf('MISSING_FIELD') >= 0, 'missing'); ok(codesAt(4).indexOf('TYPE_ERROR') >= 0, 'type');
  ok(codesAt(4).indexOf('ENTITY_MISMATCH') >= 0, 'entity');
  eq(codesAt(5).length, 0, 'first copy valid'); ok(codesAt(6).indexOf('DUPLICATE_IN_FILE') >= 0, 'duplicate');
  eq(v.summary.valid, 1);
});
test('I09', 'ERP import into REF0 records schedule change CHG-001 (Day 60 100,000 -> 50,000 + Day 75 50,000) and recalculates; REF-DELAY unchanged', function () {
  var r = I.importErp(ds('REF0'), erpValidate(ds('REF0')), { timestamp: D.ts(45, '11:00'), source: 'sample.csv', recordedBy: 'Treasury accountant' });
  eq(r.changes.length, 1, 'one change'); eq(r.changes[0].id, 'CHG-001');
  eq(JSON.stringify(r.changes[0].before.map(function (s) { return [s.day, s.usd]; })), '[[60,100000]]');
  eq(JSON.stringify(r.changes[0].after.map(function (s) { return [s.day, s.usd]; })), '[[60,50000],[75,50000]]');
  eq(r.rejected, 1, 'rejected row counted');
  var a = E.analyse(r.data, {});
  eq(find(a.exceptions, 'MATURITY_MISMATCH')[0].usd, 10000, 'mismatch'); eq(a.kpis.minBalanceUsd, -10000, 'shortfall');
  eq(E.analyse(r.data, { choice: 'A' }).kpis.outcomeVnd, 2548000000, 'Path A outcome');
  eq(E.analyse(ds('REF0'), {}).kpis.outcomeVnd, 2552200000, 'source dataset untouched');
  var r2 = I.importErp(ds('REF-DELAY'), erpValidate(ds('REF-DELAY')), { timestamp: D.ts(45, '11:00'), source: 'sample.csv' });
  eq(r2.changes.length, 0); eq(JSON.stringify(r2.unchanged), '["INV-001"]');
});
test('I10', 'forward JSON sample is validation-only: FWD-001 ALREADY_RECORDED, FWD-003 TENOR_TOO_SHORT (2 days), FWD-004 MISSING_SIGNATORY; nothing valid', function () {
  var p = I.parseForwardsJson(D.samples.forwardsJson);
  eq(p.ok, true); eq(p.records.length, 3);
  var v = I.validate('forward', p.records, I.contextFor(ds('REF-DELAY'), 'forward', { banks: D.BANKS }));
  function cs(i) { return JSON.stringify(v.rows[i].errors.map(function (e) { return e.code; })); }
  eq(v.rows[0].status, 'SKIP'); eq(v.rows[0].warnings[0].code, 'ALREADY_RECORDED');
  eq(v.rows[1].raw.id, 'FWD-003'); eq(v.rows[1].status, 'INVALID'); eq(cs(1), '["TENOR_TOO_SHORT"]');
  eq(v.rows[2].raw.id, 'FWD-004'); eq(v.rows[2].status, 'INVALID'); eq(cs(2), '["MISSING_SIGNATORY"]');
  eq(v.summary.valid, 0); eq(v.summary.skipped, 1); eq(v.summary.invalid, 2);
});
test('I11', 'forward validation codes: TENOR_TOO_SHORT, TENOR_TOO_LONG, MISSING_SIGNATORY, UNKNOWN_BANK, DUPLICATE_ID (different terms)', function () {
  var base = { id: 'FWD-009', entity: 'SYN-GARMENT', bank: 'SIM-BANK-A', side: 'SELL', usd: 10000, rate: 25500,
    tradeDate: '2026-08-15', valueDate: '2026-08-17', obligationId: 'INV-001', authorisedSignatory: '' };
  var recs = [base, { id: 'FWD-001', entity: 'SYN-GARMENT', bank: 'SIM-BANK-A', side: 'SELL', usd: 60000, rate: 25750,
    tradeDate: '2026-07-01', valueDate: '2026-08-30', obligationId: 'INV-001', authorisedSignatory: 'x' },
    { id: 'FWD-010', entity: 'SYN-GARMENT', bank: 'REAL-BANK', side: 'SELL', usd: 10000, rate: 25500,
    tradeDate: '2026-08-15', valueDate: '2027-08-16', obligationId: 'INV-001', authorisedSignatory: 'x' }];
  var v = I.validate('forward', recs, I.contextFor(ds('REF-DELAY'), 'forward', { banks: D.BANKS }));
  var c0 = v.rows[0].errors.map(function (e) { return e.code; });
  ok(c0.indexOf('TENOR_TOO_SHORT') >= 0, 'tenor'); ok(c0.indexOf('MISSING_SIGNATORY') >= 0, 'signatory');
  ok(v.rows[1].errors.some(function (e) { return e.code === 'DUPLICATE_ID'; }), 'different terms');
  ok(v.rows[2].errors.some(function (e) { return e.code === 'UNKNOWN_BANK'; }), 'bank');
  ok(v.rows[2].errors.some(function (e) { return e.code === 'TENOR_TOO_LONG'; }), '366 days');
});
test('I12', 'importing the forward sample adds nothing: cover stays 60.0%, unhedged USD 40,000', function () {
  var d = ds('REF-DELAY'), p = I.parseForwardsJson(D.samples.forwardsJson);
  var r = I.importForwards(d, I.validate('forward', p.records, I.contextFor(d, 'forward', { banks: D.BANKS })));
  eq(r.added.length, 0); eq(r.data.forwards.length, 1); eq(r.skipped, 1); eq(r.rejected, 2);
  var x = E.buildExposure(r.data); eq(x.coverPct, 60); eq(x.residualUsd, 40000);
});
test('I13', 'camt.053 parser: 4 statements, 9 entries; SIM-BANK-B VND statement read correctly', function () {
  var p = camt();
  eq(p.ok, true, p.error); eq(p.messageId, 'SIM-CAMT053-20260915-001'); eq(p.statements.length, 4); eq(p.records.length, 9);
  var s = p.statements[3];
  eq(s.account, 'SIMB-VND-0001'); eq(s.currency, 'VND'); eq(s.bank, 'SIM-BANK-B'); eq(s.owner, 'SYN-GARMENT');
  eq(s.openingBalance, 2000000000); eq(s.closingBalance, 3258500000); eq(s.entries.length, 2);
  var e = s.entries[0];
  eq(e.amount, '1259500000.00'); eq(e.currency, 'VND'); eq(e.creditDebit, 'CRDT'); eq(e.bookingDate, '2026-09-14'); eq(e.valueDate, '2026-09-14');
  eq(e.reference, 'CONV-D75'); eq(e.entryRef, 'SIMB-20260914-0003'); eq(e.description, 'USD conversion 50,000 at 25,200');
  eq(s.entries[1].creditDebit, 'DBIT'); eq(s.entries[1].description, 'FX conversion fee');
});
test('I14', 'camt.053 validation: sample all valid; tampered closing balance -> TOTAL_MISMATCH; wrong entry currency; wrong owner', function () {
  var ctx = I.contextFor(ds('REF-DELAY'), 'bankEntry', { banks: D.BANKS });
  var p = camt(); var v = I.validate('bankEntry', p.records, I.withStatements(ctx, p.statements));
  eq(v.summary.valid, 9, JSON.stringify(v.errors));
  var p2 = camt(camtSample().replace('<Amt Ccy="VND">3258500000.00</Amt>', '<Amt Ccy="VND">3258000000.00</Amt>'));
  var v2 = I.validate('bankEntry', p2.records, I.withStatements(ctx, p2.statements));
  eq(v2.summary.invalid, 2, 'both entries of the statement'); ok(v2.rows.some(function (r) { return r.errors.some(function (e) { return e.code === 'TOTAL_MISMATCH'; }); }));
  var p3 = camt(camtSample().replace('<Amt Ccy="VND">1000000.00</Amt>', '<Amt Ccy="USD">1000000.00</Amt>'));
  var v3 = I.validate('bankEntry', p3.records, I.withStatements(ctx, p3.statements));
  ok(v3.errors.some(function (e) { return e.code === 'CURRENCY_MISMATCH'; }), 'currency');
  var p4 = camt(camtSample().replace('<Nm>SYN-GARMENT</Nm>', '<Nm>OTHER-CO</Nm>'));
  var v4 = I.validate('bankEntry', p4.records, I.withStatements(ctx, p4.statements));
  ok(v4.errors.some(function (e) { return e.code === 'ENTITY_MISMATCH'; }), 'entity');
});
test('I15', 'statement sample for Path A into REF-DELAY + Path A: reconciles cleanly – actual 2,548.0m, residual 0.0, no posting/fee exceptions; as of Day 76', function () {
  var x = importStatement(ds('REF-DELAY'), 'A');
  eq(x.v.summary.valid, x.v.summary.total, JSON.stringify(x.v.errors));
  eq(x.r.added.length, 6, 'postings'); eq(x.r.data.asOf.day, 76, 'as of');
  var conv = x.r.data.postings.filter(function (p) { return p.ref === 'CONV-D75'; })[0];
  eq(conv.bank, 'SIM-BANK-B'); eq(conv.usd, -50000); eq(conv.vnd, 1260000000); eq(conv.kind, 'FX'); eq(conv.day, 75);
  var fee = x.r.data.postings.filter(function (p) { return p.ref === 'FEE-D75'; })[0];
  eq(fee.kind, 'CHARGE'); eq(fee.vnd, -1000000); ok(!/fx|conversion/i.test(fee.description), 'not an FX fee label');
  var a = E.analyse(x.r.data, { choice: 'A' });
  eq(a.kpis.outcomeKind, 'ACTUAL'); eq(a.kpis.outcomeVnd, 2548000000); eq(a.bridge.residualVnd, 0);
  ok(a.settlement.postingChecks.every(function (c) { return c.status === 'MATCHED'; }), 'all matched');
  eq(find(a.exceptions, 'POSTING_DIFFERENCE').length, 0); eq(find(a.exceptions, 'FEE_REVIEW').length, 0);
});
test('I15B', 'statement sample for Path B into REF-DELAY + Path B: swap legs, transfer B->A, 40,000 converted at 25,200 – actual 2,549.4m, residual 0.0', function () {
  var x = importStatement(ds('REF-DELAY'), 'B');
  eq(x.v.summary.valid, x.v.summary.total, JSON.stringify(x.v.errors));
  function post(ref, bank) { return x.r.data.postings.filter(function (p) { return p.ref === ref && (!bank || p.bank === bank); })[0]; }
  eq(post('SWAP-NEAR-D60').usd, 10000); eq(post('SWAP-NEAR-D60').vnd, -253000000);
  eq(post('SWAP-FAR-D75').usd, -10000); eq(post('SWAP-FAR-D75').vnd, 253400000); eq(post('SWAP-FAR-D75').bank, 'SIM-BANK-A');
  eq(post('CONV-D75').usd, -40000); eq(post('CONV-D75').vnd, 1008000000);
  eq(post('TRF-D75', 'SIM-BANK-B').kind, 'TRANSFER'); eq(post('TRF-D75', 'SIM-BANK-A').kind, 'TRANSFER');
  var a = E.analyse(x.r.data, { choice: 'B' });
  eq(a.kpis.outcomeVnd, 2549400000); eq(a.bridge.residualVnd, 0); eq(a.bridge.components.swap, 900000);
  ok(a.settlement.postingChecks.every(function (c) { return c.status === 'MATCHED'; }), 'all matched');
  eq(a.settlement.unmatchedPostings.length, 0);
  eq(find(a.exceptions, 'POSTING_DIFFERENCE').length, 0); eq(find(a.exceptions, 'FEE_REVIEW').length, 0);
});
test('I15C', 'statement sample for REF0 (no delay) reconciles: 40,000 converted at 25,280 – actual 2,552.2m, residual 0.0', function () {
  var x = importStatement(ds('REF0'), 'NONE');
  eq(x.v.summary.valid, x.v.summary.total, JSON.stringify(x.v.errors));
  var a = E.analyse(x.r.data, {});
  eq(a.kpis.outcomeVnd, 2552200000); eq(a.bridge.residualVnd, 0);
});
test('I15D', 'which statement sample: REF-DELAY needs a chosen path; REF0 -> NONE; REF-POSTING keeps its own (posting-error) statement', function () {
  eq(D.statementSampleKey(ds('REF-DELAY'), E.resolvePath(ds('REF-DELAY'), null)), null);
  eq(D.statementSampleKey(ds('REF-DELAY'), E.resolvePath(ds('REF-DELAY'), 'A')), 'A');
  eq(D.statementSampleKey(ds('REF-DELAY'), E.resolvePath(ds('REF-DELAY'), 'B')), 'B');
  eq(D.statementSampleKey(ds('REF0'), E.resolvePath(ds('REF0'), null)), 'NONE');
  eq(D.statementSampleKey(ds('REF-POSTING'), E.resolvePath(ds('REF-POSTING'), null)), 'REF-POSTING');
  ok(D.samples.camt053['REF-POSTING'].indexOf('1259500000.00') >= 0 && D.samples.camt053.A.indexOf('1259500000.00') < 0, 'posting error only in REF-POSTING');
  ok(D.samples.camt053.A.indexOf('FX conversion fee') < 0 && D.samples.camt053.B.indexOf('FX conversion fee') < 0, 'FX fee label only in REF-POSTING');
});
test('I16', 'bank statement into REF-POSTING: every entry ALREADY_RECORDED, nothing added', function () {
  var d = ds('REF-POSTING'), p = camt();
  var v = I.validate('bankEntry', p.records, I.withStatements(I.contextFor(d, 'bankEntry', { banks: D.BANKS }), p.statements));
  eq(v.summary.skipped, 9); eq(v.summary.valid, 0);
  eq(I.importBankStatement(d, p, v).added.length, 0);
});
test('I17', 'approved mapping is reused: headerSignature + saved mapping -> source "saved"', function () {
  var p = erpParsed(), sg = I.suggestMapping(p, 'erp');
  var saved = I.mappingToSaved(p.headers, sg.columns.map(function (c) { return c.field; }));
  var sg2 = I.suggestMapping(p, 'erp', saved);
  eq(colOf(sg2, 'KH').source, 'saved'); eq(colOf(sg2, 'KH').field, 'counterparty'); eq(colOf(sg2, 'Ghi chú').field, null);
  eq(I.headerSignature(p.headers), I.headerSignature(p.headers.slice()), 'stable signature');
});
test('I18', 'bad input returns an error, never throws: malformed XML, malformed JSON, empty CSV', function () {
  var x = camt('<Document><BkToCstmrStmt></Document>'); eq(x.ok, false); ok(x.error.length > 0);
  var j = I.parseForwardsJson('{bad'); eq(j.ok, false);
  var c = I.parseCsv('   '); eq(c.ok, false);
});
test('R03', 'UI: Import screen – load sample ERP into REF0, error row shown, approve, import -> audit entry + Day-60 shortfall on dashboard', function () {
  var store = {}, u = uiHarness(store);
  u.change('sel-dataset', 'REF0'); u.click('nav', { 'data-screen': 'import' });
  u.click('load-sample', { 'data-kind': 'erp' });
  var html = u.el('main').innerHTML;
  ok(/AI-assisted mapping \(heuristic, human-approved\)/.test(html), 'label');
  ok(!/data-action="do-import"/.test(html), 'no import before approval');
  u.click('approve-mapping');
  html = u.el('main').innerHTML;
  ok(/CURRENCY_NOT_SUPPORTED/.test(html) && /UDS/.test(html), 'deliberate error shown');
  u.click('do-import');
  var st = u.state(); var log = st.ds.REF0.audit;
  ok(log.some(function (x) { return x.action === 'IMPORT_ERP_CSV'; }), 'audit import');
  ok(log.some(function (x) { return x.action === 'MAPPING_APPROVED'; }), 'audit mapping');
  eq(st.ds.REF0.data.obligations[0].schedule.length, 2, 'schedule replaced');
  u.click('nav', { 'data-screen': 'dashboard' });
  ok(u.el('main').innerHTML.indexOf('Shortfall USD -10,000') >= 0, 'recalculated');
  u.click('nav', { 'data-screen': 'import' }); u.click('load-sample', { 'data-kind': 'erp' });
  ok(/saved/i.test(u.el('main').innerHTML) && /data-action="do-import"/.test(u.el('main').innerHTML), 'remembered mapping, import available');
});

test('R04', 'UI: bank statement needs a chosen path; after CFO chooses Path B the Path B statement reconciles (2,549.4m, residual 0.0m)', function () {
  var u = uiHarness({});
  u.click('nav', { 'data-screen': 'import' }); u.click('load-sample', { 'data-kind': 'camt' });
  var html = u.el('main').innerHTML;
  ok(html.indexOf('Choose a path before loading Day 60–75 statements') >= 0, 'message'); ok(!/data-action="do-import"/.test(html), 'no import');
  u.change('sel-role', 'CFO'); u.click('nav', { 'data-screen': 'dashboard' }); u.click('choose-path', { 'data-path': 'B' });
  u.change('sel-role', 'ACCOUNTANT'); u.click('nav', { 'data-screen': 'import' }); u.click('load-sample', { 'data-kind': 'camt' });
  ok(/data-action="do-import"/.test(u.el('main').innerHTML), 'import available'); u.click('do-import');
  u.click('nav', { 'data-screen': 'settlement' });
  ok(u.el('main').innerHTML.indexOf('Explained VND 2,549.4m · residual 0.0m') >= 0, 'reconciles');
  ok(u.el('main').innerHTML.indexOf('Bank postings') >= 0, 'bank postings used');
});
test('R05', 'UI: Reset demo also clears saved mappings', function () {
  var u = uiHarness({});
  u.click('nav', { 'data-screen': 'import' }); u.click('load-sample', { 'data-kind': 'erp' }); u.click('approve-mapping');
  ok(Object.keys(u.state().mappings || {}).length === 1, 'saved');
  u.click('reset');
  eq(Object.keys(u.state().mappings || {}).length, 0, 'cleared');
  u.click('nav', { 'data-screen': 'import' }); u.click('load-sample', { 'data-kind': 'erp' });
  ok(/NEEDS APPROVAL/.test(u.el('main').innerHTML), 'needs approval again');
});

// ---------------------------------------------------------------- formatting
console.log('Formatting');
test('F01', 'VND in millions 1 dp, USD with commas', function () {
  eq(E.fmt.vndM(2548000000), 'VND 2,548.0m'); eq(E.fmt.vndM(-32500000), 'VND -32.5m');
  eq(E.fmt.vndM(1259500000), 'VND 1,259.5m'); eq(E.fmt.usd(10000), 'USD 10,000'); eq(E.fmt.usd(-60000), 'USD -60,000');
  eq(E.fmt.signedM(24000000), '+24.0'); eq(E.fmt.signedM(-500000), '-0.5'); eq(E.fmt.signedM(0), '0.0');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed, ' + (passed + failed) + ' total');
if (failed) process.exitCode = 1;
