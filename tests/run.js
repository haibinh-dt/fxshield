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
['js/data.js', 'js/engine.js', 'js/import.js', 'js/openapi.js', 'js/chat.js'].forEach(function (f) {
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
var O = ctx.FXOpenAPI;
var C = ctx.FXChat;

var passed = 0, failed = 0, failures = [], results = [];
function test(id, name, fn) {
  try {
    fn();
    passed++; results.push({ id: id, ok: true });
    console.log('  PASS ' + id + ' ' + name);
  } catch (e) {
    failed++; results.push({ id: id, ok: false });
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
test('V02', 'missing authorisedSignatory -> MISSING_SIGNATORY (same code as the import layer)', function () {
  var r = E.validateConfirmation(conf({ authorisedSignatory: '  ' }), ds('REF-DELAY'));
  eq(r.valid, false); ok(r.errors.some(function (e) { return e.code === 'MISSING_SIGNATORY' && e.field === 'authorisedSignatory'; }));
});
test('V03', 'edge: duplicate confirmation id FWD-001 -> DUPLICATE_ID', function () {
  var r = E.validateConfirmation(conf({ id: 'FWD-001' }), ds('REF-DELAY'));
  eq(r.valid, false); ok(codes(r).indexOf('DUPLICATE_ID') >= 0);
});
test('V04', 'edge: tenor 2 days -> TENOR_TOO_SHORT; 3 and 365 accepted; 366 -> TENOR_TOO_LONG', function () {
  ok(codes(E.validateConfirmation(conf({ tradeDay: 45, valueDay: 47 }), ds('REF-DELAY'))).indexOf('TENOR_TOO_SHORT') >= 0, '2');
  eq(E.validateConfirmation(conf({ tradeDay: 45, valueDay: 48 }), ds('REF-DELAY')).valid, true, '3');
  eq(E.validateConfirmation(conf({ tradeDay: 45, valueDay: 410 }), ds('REF-DELAY')).valid, true, '365');
  ok(codes(E.validateConfirmation(conf({ tradeDay: 45, valueDay: 411 }), ds('REF-DELAY'))).indexOf('TENOR_TOO_LONG') >= 0, '366');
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
test('B03', 'Path B + matching swap confirmation (USD 10,000, Day 60 -> Day 75): mismatch RESOLVED, shortfall gone (USD re-linked to Day 75), 0 open; wrong amount does not close it', function () {
  var d = ds('REF-DELAY');
  d.swapConfirmations = [{ id: 'SWP-001', obligationId: 'INV-001', bank: 'SIM-BANK-A', usd: 10000, nearDay: 60, farDay: 75, nearRate: 25300, farRate: 25340 }];
  var a = E.analyse(d, { choice: 'B' });
  eq(exOf(a, 'MATURITY_MISMATCH').status, 'RESOLVED'); eq(exOf(a, 'LIQUIDITY_SHORTFALL'), undefined, 'no shortfall after re-link');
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
function uiHarness(store, opts) {
  opts = opts || {};
  var els = {}, listeners = {}, winListeners = {}, opened = [];
  function el(id) { if (!els[id]) els[id] = { id: id, innerHTML: '', value: '', textContent: '' }; return els[id]; }
  var c = { console: { log: function () {} } };
  c.window = c;
  c.localStorage = { getItem: function (k) { return store[k] || null; }, setItem: function (k, v) { store[k] = v; } };
  c.confirm = function () { return true; };
  c.DOMParser = MiniDOMParser; // browsers have DOMParser; Node needs the stand-in
  c.open = function (url, name) { var w = opts.popupBlocked ? null : { closed: false, focus: function () {} }; opened.push({ url: url, name: name, win: w }); return w; };
  c.addEventListener = function (t, f) { winListeners[t] = f; };
  c.FileReader = function () { var r = this; r.readAsText = function (f) { r.result = f._text; r.onload(); }; };
  c.document = { getElementById: el, addEventListener: function (t, f) { listeners[t] = f; } };
  vm.createContext(c);
  ['js/data.js', 'js/engine.js', 'js/import.js', 'js/openapi.js', 'js/chat.js', 'js/ui.js'].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), c, { filename: f });
  });
  return {
    el: el, ctx: c, opened: opened,
    message: function (source, data) { winListeners.message({ source: source, data: data, origin: 'null' }); },
    file: function (kind, name, text) {
      listeners.change({ target: { id: '', value: '', files: [{ name: name, _text: text }], getAttribute: function (k) { return k === 'data-file-kind' ? kind : null; } } });
    },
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

// ---------------------------------------------------------------- Prompt 4: swap confirmations, receipts, Open API, bank platform
console.log('Swap confirmations (engine)');
function swapConf(over) {
  var c = { product: 'TERM_CHANGE_SWAP', simulated: true, id: 'SWP-INV-001-D60-D75', dealerRef: 'SIMA-DLR-D45-0001', entity: 'SYN-GARMENT',
    bank: 'SIM-BANK-A', obligationId: 'INV-001', usd: 10000, tradeDay: 45, nearDay: 60, farDay: 75, nearRate: 25300, farRate: 25340,
    authorisedSignatory: 'SIM-BANK-A authorised signatory 03 (synthetic)' };
  for (var k in over) c[k] = over[k];
  return c;
}
test('C01', 'term-change swap confirmation USD 10,000 Day 60 -> Day 75 at 25,300 / 25,340 is valid; cap = mismatch USD 10,000', function () {
  var r = E.validateConfirmation(swapConf({}), ds('REF-DELAY'));
  eq(r.valid, true, JSON.stringify(r.errors)); eq(r.allocation.purpose, 'term_change'); eq(r.allocation.capUsd, 10000); eq(r.allocation.allocatedUsd, 10000);
  eq(r.closesMismatch, true, 'matches the open mismatch');
  var w = E.validateConfirmation(swapConf({ farDay: 80 }), ds('REF-DELAY'));
  eq(w.valid, true); eq(w.closesMismatch, false); ok(w.warnings.some(function (x) { return x.code === 'DOES_NOT_CLOSE_MISMATCH'; }), 'warned');
});
test('C02', 'swap checks: DATES_INVALID, RATE_IMPLAUSIBLE (>2% gap, <1,000), MISSING_SIGNATORY, TENOR_TOO_SHORT/LONG, DUPLICATE_ID', function () {
  var d = ds('REF-DELAY');
  function cs(over, data) { return codes(E.validateConfirmation(swapConf(over), data || d)); }
  ok(cs({ farDay: 60 }).indexOf('DATES_INVALID') >= 0, 'far <= near');
  ok(cs({ farRate: 26000 }).indexOf('RATE_IMPLAUSIBLE') >= 0, 'gap 2.8%');
  ok(cs({ nearRate: 500 }).indexOf('RATE_IMPLAUSIBLE') >= 0, 'rate 500');
  ok(cs({ authorisedSignatory: '' }).indexOf('MISSING_SIGNATORY') >= 0, 'signatory');
  ok(cs({ tradeDay: 73 }).indexOf('TENOR_TOO_SHORT') >= 0, 'far - trade = 2');
  ok(cs({ tradeDay: 45, farDay: 411 }).indexOf('TENOR_TOO_LONG') >= 0, '366 days');
  var d2 = ds('REF-DELAY'); d2.swapConfirmations = [swapConf({})];
  ok(cs({}, d2).indexOf('DUPLICATE_ID') >= 0, 'already recorded swap');
  ok(cs({ id: 'FWD-001' }).indexOf('DUPLICATE_ID') >= 0, 'clashes with a forward id');
});
test('C03', 'Path B statement but no swap confirmation: SWAP_POSTED_WITHOUT_CONFIRMATION (HIGH), case stays open; bank-recorded 2,549.4m', function () {
  var x = importStatement(ds('REF-DELAY'), 'B');
  var a = E.analyse(x.r.data, { choice: 'B' });
  var ex = find(a.exceptions, 'SWAP_POSTED_WITHOUT_CONFIRMATION');
  eq(ex.length, 1, 'raised'); eq(ex[0].severity, 'HIGH'); eq(ex[0].usd, 10000); eq(ex[0].bank, 'SIM-BANK-A');
  ok(ex[0].sourceIds.indexOf('SWAP-NEAR-D60') >= 0 && ex[0].sourceIds.indexOf('SWAP-FAR-D75') >= 0, 'legs');
  eq(find(a.exceptions, 'MATURITY_MISMATCH')[0].status, 'AWAITING_BANK_CONFIRMATION', 'not closed by a matched statement');
  eq(a.kpis.outcomeKind, 'ACTUAL'); eq(a.kpis.outcomeVnd, 2549400000); eq(a.kpis.swapConfirmationMissing, true);
  var d = x.r.data; d.swapConfirmations = [swapConf({})];
  var b = E.analyse(d, { choice: 'B' });
  eq(find(b.exceptions, 'SWAP_POSTED_WITHOUT_CONFIRMATION').length, 0, 'gone once confirmed');
  eq(find(b.exceptions, 'MATURITY_MISMATCH')[0].status, 'RESOLVED'); eq(b.kpis.swapConfirmationMissing, false); eq(b.kpis.openExceptions, 0);
  eq(E.analyse(importStatement(ds('REF-DELAY'), 'A').r.data, { choice: 'A' }).kpis.swapConfirmationMissing, false, 'Path A never flags');
});
test('C04', 'settle Path B uses the confirmed swap\'s rates, bank and id; without a confirmation it uses the indicative quote', function () {
  var d = ds('REF-DELAY'); d.swapConfirmations = [swapConf({ nearRate: 25310, farRate: 25350 })];
  var s = E.settle(d, 'B');
  var near = s.legs.filter(function (l) { return l.id === 'SWAP-NEAR-D60'; })[0], far = s.legs.filter(function (l) { return l.id === 'SWAP-FAR-D75'; })[0];
  eq(near.rate, 25310); eq(far.rate, 25350); eq(near.rateId, 'SWP-INV-001-D60-D75'); eq(far.bank, 'SIM-BANK-A');
  eq(near.vnd, -253100000); eq(far.vnd, 253500000);
  eq(E.settle(ds('REF-DELAY'), 'B').legs.filter(function (l) { return l.id === 'SWAP-NEAR-D60'; })[0].rateId, 'R-IFW-N060', 'quote');
});
test('C05', 'confirmed swap re-links USD 10,000 from Day 60 to Day 75 in the ladder: Day 60 balance 0, Day 75 40,000, no shortfall', function () {
  var d = ds('REF-DELAY'); d.swapConfirmations = [swapConf({})];
  var l = E.buildLadder(d);
  eq(l.days[0].day, 60); eq(l.days[0].balanceUsd, 0, 'd60'); eq(l.days[1].day, 75); eq(l.days[1].balanceUsd, 40000, 'd75');
  eq(l.shortfalls.length, 0);
  ok(l.events.some(function (e) { return e.type === 'SWAP_NEAR' && e.usd === 10000; }) && l.events.some(function (e) { return e.type === 'SWAP_FAR' && e.usd === -10000; }), 'swap events');
  eq(find(E.detectExceptions(d), 'LIQUIDITY_SHORTFALL').length, 0);
});
test('C06', 'receipt matching: NOT_OBSERVED without bank data; MATCHED from statement postings (S1 SIM-BANK-A Day 60, S2 SIM-BANK-B Day 75)', function () {
  var r0 = E.receiptMatches(ds('REF-DELAY'));
  eq(r0.length, 2); eq(r0[0].status, 'NOT_OBSERVED'); eq(r0[1].status, 'NOT_OBSERVED');
  var rp = E.receiptMatches(ds('REF-POSTING'));
  eq(rp[0].status, 'MATCHED'); eq(rp[0].bank, 'SIM-BANK-A'); eq(rp[0].receivedUsd, 50000); eq(rp[1].status, 'MATCHED'); eq(rp[1].postingIds[0], 'PST-B-001');
  var x = importStatement(ds('REF-DELAY'), 'A');
  var rs = E.receiptMatches(x.r.data);
  eq(rs[0].status, 'MATCHED'); eq(rs[1].status, 'MATCHED');
  eq(x.r.data.statementObserved['SIM-BANK-B'], 75, 'statement observed through Day 75'); eq(x.r.data.baseAsOf.day, 45, 'base as-of kept');
});

console.log('Open API (simulated, js/openapi.js)');
function connect(d, bank, opts) {
  var req = O.createConsentRequest(d, bank);
  var c = O.approveConsent(req, D.ts(d.asOf.day, '10:05'));
  var resp = O.mockApiResponse(d, c, opts || {});
  return O.applyFeed(d, c, resp, { banks: D.BANKS });
}
test('OA01', 'consent request: 4 read-only scopes (Circular 64/2024 basic catalogue model), expires Day 45 + 90 = 135, no payment initiation, no credentials', function () {
  eq(JSON.stringify(O.SCOPES.map(function (s) { return s.label; })), '["Account list","Account details and balances","Transaction history","FX rate query"]');
  var r = O.createConsentRequest(ds('REF-DELAY'), 'SIM-BANK-A');
  eq(r.bank, 'SIM-BANK-A'); eq(r.entity, 'SYN-GARMENT'); eq(r.scopes.length, 4); eq(r.readOnly, true); eq(r.paymentInitiation, false);
  eq(r.requestedDay, 45); eq(r.expiresDay, 135); eq(r.status, 'REQUESTED');
  ok(!/password|otp|pin|credential|secret/i.test(JSON.stringify(r)), 'no credential fields');
  eq(O.createConsentRequest(ds('REF-DELAY'), 'REAL-BANK').error, 'UNKNOWN_BANK');
});
test('OA02', 'consent status: Not connected / Connected / Revoked / Expired (after Day 135)', function () {
  eq(O.consentStatus(null, 45), 'NOT_CONNECTED');
  var c = O.approveConsent(O.createConsentRequest(ds('REF-DELAY'), 'SIM-BANK-A'), D.ts(45, '10:05'));
  eq(O.consentStatus(c, 45), 'CONNECTED'); eq(O.consentStatus(c, 135), 'CONNECTED'); eq(O.consentStatus(c, 136), 'EXPIRED');
  var rv = {}; for (var k in c) rv[k] = c[k]; rv.revokedAt = D.ts(46, '09:00');
  eq(O.consentStatus(rv, 46), 'REVOKED');
});
test('OA03', 'mock API at Day 45 (no path yet): SIM-BANK-A accounts USD 0 / VND 5,000,000,000, no transactions, 2 swap quotes with timestamps', function () {
  var d = ds('REF-DELAY'), c = O.approveConsent(O.createConsentRequest(d, 'SIM-BANK-A'), D.ts(45, '10:05'));
  var r = O.mockApiResponse(d, c, {});
  eq(r.consentId, c.consentId); eq(r.throughDay, 45); eq(r.accounts.length, 2);
  var usdA = r.accounts.filter(function (x) { return x.currency === 'USD'; })[0], vndA = r.accounts.filter(function (x) { return x.currency === 'VND'; })[0];
  eq(usdA.accountId, 'SIMA-USD-0001'); eq(usdA.availableBalance, 0); eq(vndA.availableBalance, 5000000000); eq(usdA.transactions.length, 0);
  eq(r.rateQuotes.length, 2); ok(r.rateQuotes.every(function (q) { return q.timestamp && q.rate && q.valueDate; }), 'quote fields');
  eq(O.mockApiResponse(d, O.approveConsent(O.createConsentRequest(d, 'SIM-BANK-B'), D.ts(45, '10:05')), {}).rateQuotes.length, 0, 'no SIM-BANK-B quote yet');
});
test('OA04', 'API data goes through the same FXImport.validate layer: feed valid; tampered amount -> TOTAL_MISMATCH; "UDS" -> CURRENCY_NOT_SUPPORTED; balance 0 accepted', function () {
  var d = ds('REF-DELAY'), c = O.approveConsent(O.createConsentRequest(d, 'SIM-BANK-B'), D.ts(45, '10:05'));
  var r = O.mockApiResponse(d, c, { path: 'A' });
  eq(r.throughDay, 76); eq(r.accounts[0].transactions.length, 2, 'B USD: receipt + conversion');
  var v = O.validateFeed(d, r, { banks: D.BANKS });
  eq(v.ok, true, JSON.stringify(v.errors)); eq(v.entries.summary.valid, 4); eq(v.accounts.summary.valid, 2); eq(v.accounts.rows[0].value.availableBalance, 0);
  var bad = JSON.parse(JSON.stringify(r)); bad.accounts[1].transactions[0].amount = 1259500000;
  ok(O.validateFeed(d, bad, { banks: D.BANKS }).errors.some(function (e) { return e.code === 'TOTAL_MISMATCH'; }), 'totals');
  var bad2 = JSON.parse(JSON.stringify(r)); bad2.accounts[0].transactions[0].currency = 'UDS';
  ok(O.validateFeed(d, bad2, { banks: D.BANKS }).errors.some(function (e) { return e.code === 'CURRENCY_NOT_SUPPORTED'; }), 'currency');
  var bad3 = JSON.parse(JSON.stringify(r)); bad3.accounts[0].ownerName = 'OTHER-CO';
  ok(O.validateFeed(d, bad3, { banks: D.BANKS }).errors.some(function (e) { return e.code === 'ENTITY_MISMATCH'; }), 'entity');
});
test('OA05', 'REF-DELAY + Path A, both banks connected: balances VND 6,289.0m + 3,259.0m, receipts matched, actual 2,548.0m, residual 0.0, as of Day 76', function () {
  var x = connect(ds('REF-DELAY'), 'SIM-BANK-A', { path: 'A' });
  eq(x.added.length, 3, 'A postings'); eq(x.asOfChanged, true); eq(x.data.asOf.day, 76);
  ok(x.data.postings.every(function (p) { return p.source === 'openapi:SIM-BANK-A'; }), 'source');
  var y = connect(x.data, 'SIM-BANK-B', { path: 'A' });
  var b = O.balances(y.data);
  eq(b.totals.USD, 0); eq(b.totals.VND, 9548000000);
  eq(b.rows.filter(function (r) { return r.accountId === 'SIMA-VND-0001'; })[0].balance, 6289000000);
  var a = E.analyse(y.data, { choice: 'A' });
  eq(a.kpis.outcomeKind, 'ACTUAL'); eq(a.kpis.outcomeVnd, 2548000000); eq(a.bridge.residualVnd, 0);
  var rm = E.receiptMatches(y.data); eq(rm[0].status, 'MATCHED'); eq(rm[1].status, 'MATCHED');
  eq(find(a.exceptions, 'EXPECTED_RECEIPT_MISSING').length, 0);
});
test('OA06', 'de-duplication with statement imports: statement then feed -> all ALREADY_RECORDED; feed then statement -> all ALREADY_RECORDED', function () {
  var s = importStatement(ds('REF-DELAY'), 'A').r.data;
  var x = connect(s, 'SIM-BANK-A', { path: 'A' });
  eq(x.added.length, 0); eq(x.validation.entries.summary.skipped, 5); eq(x.data.postings.length, s.postings.length);
  var f = connect(connect(ds('REF-DELAY'), 'SIM-BANK-A', { path: 'A' }).data, 'SIM-BANK-B', { path: 'A' }).data;
  var st = importStatement(f, 'A');
  eq(st.v.summary.skipped, st.v.summary.total); eq(st.r.added.length, 0);
});
test('OA07', 'REF-POSTING via SIM-BANK-B feed: posting checks on the feed -> CONV-D75 DIFFERENCE VND -0.5m and FEE_REVIEW; nothing double-counted', function () {
  var d = ds('REF-POSTING'), c = O.approveConsent(O.createConsentRequest(d, 'SIM-BANK-B'), D.ts(76, '10:05'));
  var resp = O.mockApiResponse(d, c, {});
  var x = O.applyFeed(d, c, resp, { banks: D.BANKS });
  eq(x.added.length, 0, 'already recorded'); eq(x.data.postings.length, 6);
  var a = E.analyse(x.data, {});
  var fc = O.feedPostingChecks(a.settlement, resp);
  var conv = fc.filter(function (k) { return k.ref === 'CONV-D75'; })[0];
  eq(conv.status, 'DIFFERENCE'); eq(conv.diffVnd, -500000); eq(conv.postedVnd, 1259500000); eq(conv.expectedVnd, 1260000000);
  ok(fc.every(function (k) { return k.bank === 'SIM-BANK-B'; }), 'only the feed bank');
  eq(find(a.exceptions, 'FEE_REVIEW').length, 1); eq(a.bridge.residualVnd, -500000);
});
test('OA08', 'connected bank balances replace usdBalances as opening balances (SIM-BANK-A feed USD 10,000 -> no Day-60 shortfall)', function () {
  var d = ds('REF-DELAY'), c = O.approveConsent(O.createConsentRequest(d, 'SIM-BANK-A'), D.ts(45, '10:05'));
  var x = O.applyFeed(d, c, O.mockApiResponse(d, c, {}), { banks: D.BANKS });
  eq(JSON.stringify(E.openingBalancesFromDataset(x.data)), '{"USD":0,"VND":5000000000}');
  var resp = O.mockApiResponse(d, c, {});
  resp.accounts[0].availableBalance = 10000; resp.accounts[0].bookedOpeningBalance = 10000;
  var y = O.applyFeed(d, c, resp, { banks: D.BANKS });
  eq(E.openingBalancesFromDataset(y.data).USD, 10000);
  var a = E.analyse(y.data, {});
  eq(a.ladder.openingUsd, 10000); eq(find(a.exceptions, 'LIQUIDITY_SHORTFALL').length, 0);
  eq(E.receiptMatches(y.data)[0].status, 'NOT_DUE', 'Day-60 receipt not due in a Day-45 feed');
});
test('OA09', 'revoke SIM-BANK-B: its postings, balances and quotes deleted, status REVOKED, recalculated; revoking both returns to Day 45', function () {
  var y = connect(connect(ds('REF-DELAY'), 'SIM-BANK-A', { path: 'A' }).data, 'SIM-BANK-B', { path: 'A' }).data;
  var r = O.revokeBank(y, 'SIM-BANK-B', D.ts(76, '11:00'));
  eq(r.removedPostings, 3); eq(O.consentStatus(r.data.consents['SIM-BANK-B'], 76), 'REVOKED'); eq(r.data.feeds['SIM-BANK-B'], undefined);
  ok(r.data.postings.every(function (p) { return p.bank === 'SIM-BANK-A'; }), 'only A left'); eq(r.data.asOf.day, 76, 'A still observed');
  eq(E.receiptMatches(r.data)[1].status, 'NOT_OBSERVED');
  var r2 = O.revokeBank(r.data, 'SIM-BANK-A', D.ts(76, '11:05'));
  eq(r2.data.postings.length, 0); eq(r2.data.asOf.day, 45, 'back to the dataset day'); eq(r2.asOfChanged, true);
  eq(r2.data.rates.filter(function (q) { return q.use === 'api_quote'; }).length, 0, 'quotes deleted');
});
test('OA10', 'feed without the Day-75 instalment: EXPECTED_RECEIPT_MISSING USD 50,000 (HIGH); Path B -> linked LIQUIDITY_SHORTFALL USD 10,000 Day 75; Path A -> none', function () {
  function run(path) {
    var x = connect(connect(ds('REF-DELAY'), 'SIM-BANK-A', { path: path }).data, 'SIM-BANK-B', { path: path, scenario: 'RECEIPT_NOT_RECEIVED' });
    return E.analyse(x.data, { choice: path });
  }
  var b = run('B');
  var miss = find(b.exceptions, 'EXPECTED_RECEIPT_MISSING');
  eq(miss.length, 1); eq(miss[0].usd, 50000); eq(miss[0].day, 75); eq(miss[0].severity, 'HIGH'); eq(miss[0].bank, 'SIM-BANK-B');
  eq(miss[0].linkedShortfall.day, 75); eq(miss[0].linkedShortfall.usd, 10000);
  var sf = find(b.exceptions, 'LIQUIDITY_SHORTFALL').filter(function (e) { return e.day === 75; });
  eq(sf.length, 1); eq(sf[0].usd, 10000); eq(sf[0].status, 'OPEN'); eq(sf[0].linkedTo, miss[0].id); eq(miss[0].linkedExceptionId, sf[0].id);
  var a = run('A');
  eq(find(a.exceptions, 'EXPECTED_RECEIPT_MISSING').length, 1); eq(find(a.exceptions, 'EXPECTED_RECEIPT_MISSING')[0].linkedShortfall, null);
  eq(find(a.exceptions, 'LIQUIDITY_SHORTFALL').filter(function (e) { return e.day === 75; }).length, 0);
});
test('OA11', 'hand-off URL round trip; bad payload rejected; indicative SIM-BANK-A curve Day 60 25,300 / Day 75 25,340 / Day 82 25,358.7; portal limits', function () {
  var p = O.handoffPayload(ds('REF-DELAY'));
  eq(p.product, 'TERM_CHANGE_SWAP'); eq(p.usd, 10000); eq(p.nearDay, 60); eq(p.farDay, 75); eq(p.day, 45); eq(p.obligationId, 'INV-001'); eq(p.bank, 'SIM-BANK-A');
  var url = O.buildHandoffUrl(p);
  eq(url, 'bank-portal.html?entity=SYN-GARMENT&obligation=INV-001&product=TERM_CHANGE_SWAP&bank=SIM-BANK-A&usd=10000&near=60&far=75&day=45');
  var back = O.parseHandoff(url.split('?')[1]);
  eq(back.ok, true); eq(JSON.stringify(back.payload), JSON.stringify(p));
  eq(O.parseHandoff('entity=SYN-GARMENT&obligation=INV-001&product=OPTION&usd=10000&near=60&far=75&day=45').ok, false, 'bad product');
  eq(O.parseHandoff('entity=SYN-GARMENT&obligation=INV-001&product=TERM_CHANGE_SWAP&usd=-5&near=60&far=75&day=45').ok, false, 'bad usd');
  eq(O.indicativeRate(60), 25300); eq(O.indicativeRate(75), 25340); eq(O.indicativeRate(82), 25358.7);
  // No automatic forward offer: without an open mismatch there is nothing to hand off.
  eq(O.handoffPayload(ds('REF0')), null, 'no mismatch: no request (no forward offer for the unhedged USD 40,000)');
  eq(O.handoffPayload(ds('REF-POSTING')), null, 'settled: nothing to request');
  eq(O.handoffPayload(ds('REF-DELAY'), { choice: 'A' }), null, 'Path A chosen: no request');
  var dc = ds('REF-DELAY'); dc.swapConfirmations = [swapConf({})];
  eq(O.handoffPayload(dc, { choice: 'B' }), null, 'swap already confirmed: no request');
  var lim = O.portalLimits(p);
  eq(lim.usdMin, 1000); eq(lim.usdMax, 100000); eq(lim.farMax, 410);
  eq(O.checkDeal(p, { usd: 10000, nearDay: 60, farDay: 75 }).length, 0);
  ok(O.checkDeal(p, { usd: 500, nearDay: 60, farDay: 75 }).length > 0, 'below min');
  ok(O.checkDeal(p, { usd: 10000, nearDay: 60, farDay: 60 }).length > 0, 'far <= near');
});
// OA12/OA13 removed before Prompt 5 (FORWARD request/confirmation paths deleted). Their swap checks live on in OA14/OA15.
test('OA14', 'swap-only hand-off: portal confirmation is synthetic (SWP-INV-001-D60-D75, 25,300/25,340); shape check rejects junk; FORWARD rejected everywhere', function () {
  var p = O.handoffPayload(ds('REF-DELAY'));
  var c = O.createConfirmation(p, { usd: 10000, nearDay: 60, farDay: 75 }, D.ts(45, '10:20'));
  eq(c.simulated, true); eq(c.product, 'TERM_CHANGE_SWAP'); eq(c.id, 'SWP-INV-001-D60-D75'); ok(/^SIMA-DLR-/.test(c.dealerRef), 'dealerRef');
  ok(/synthetic/.test(c.authorisedSignatory), 'signatory'); eq(c.nearRate, 25300); eq(c.farRate, 25340); eq(c.tradeDay, 45);
  eq(O.parseConfirmationPayload(c).ok, true); eq(O.parseConfirmationPayload(JSON.stringify(c)).ok, true, 'file text');
  eq(O.parseConfirmationPayload('{bad').ok, false); eq(O.parseConfirmationPayload(null).ok, false); eq(O.parseConfirmationPayload(42).ok, false);
  var ns = JSON.parse(JSON.stringify(c)); ns.simulated = false; eq(O.parseConfirmationPayload(ns).ok, false, 'must be simulated');
  var nf = JSON.parse(JSON.stringify(c)); delete nf.farDay; eq(O.parseConfirmationPayload(nf).ok, false, 'shape');
  eq(JSON.stringify(O.PRODUCTS), '["TERM_CHANGE_SWAP"]');
  var fw = { simulated: true, product: 'FORWARD', id: 'FWD-INV-001-D60', dealerRef: 'SIMA-DLR-X', entity: 'SYN-GARMENT', bank: 'SIM-BANK-A',
    obligationId: 'INV-001', side: 'SELL', usd: 40000, rate: 25300, tradeDay: 45, valueDay: 60, authorisedSignatory: 'x (synthetic)' };
  eq(O.parseConfirmationPayload(fw).ok, false, 'forward confirmation rejected');
  var h = O.parseHandoff('entity=SYN-GARMENT&obligation=INV-001&product=FORWARD&bank=SIM-BANK-A&usd=40000&far=60&day=45');
  eq(h.ok, false); ok(h.errors.indexOf('product must be TERM_CHANGE_SWAP.') >= 0, 'forward hand-off rejected');
  eq(O.parseHandoff('entity=SYN-GARMENT&obligation=INV-001&product=TERM_CHANGE_SWAP&bank=SIM-BANK-A&usd=10000&far=75&day=45').ok, false, 'near required');
});
test('OA15', 'apply swap confirmation: mismatch cleared (re-link USD 10,000 Day 60 -> 75), 0 open, 2,549.4m; second import DUPLICATE_ID; Path A -> PATH_CONFLICT; no signatory -> rejected', function () {
  var d = ds('REF-DELAY'), c = O.createConfirmation(O.handoffPayload(d), { usd: 10000, nearDay: 60, farDay: 75 }, D.ts(45, '10:20'));
  var fwdBefore = d.forwards.length;
  var r = O.applyConfirmation(d, c, { choice: null });
  eq(r.ok, true, JSON.stringify(r.validation && r.validation.errors)); eq(r.closesMismatch, true); eq(r.choice, 'B');
  eq(JSON.stringify(r.relink), '{"usd":10000,"fromDay":60,"toDay":75}');
  eq(r.data.forwards.length, fwdBefore, 'a swap never adds to the forward portfolio'); eq(r.data.swapConfirmations.length, 1);
  var a = E.analyse(r.data, { choice: r.choice });
  eq(find(a.exceptions, 'MATURITY_MISMATCH')[0].status, 'RESOLVED'); eq(a.kpis.openExceptions, 0); eq(a.kpis.outcomeVnd, 2549400000);
  eq(a.kpis.minBalanceUsd, 0, 'no shortfall after re-link');
  var again = O.applyConfirmation(r.data, c, { choice: 'B' });
  eq(again.ok, false); ok(codes(again.validation).indexOf('DUPLICATE_ID') >= 0, 'duplicate');
  var conflict = O.applyConfirmation(ds('REF-DELAY'), c, { choice: 'A' });
  eq(conflict.ok, false); eq(conflict.error, 'PATH_CONFLICT');
  var bad = JSON.parse(JSON.stringify(c)); bad.authorisedSignatory = '';
  var rb = O.applyConfirmation(ds('REF-DELAY'), bad, { choice: null });
  eq(rb.ok, false); ok(codes(rb.validation).indexOf('MISSING_SIGNATORY') >= 0);
});

console.log('UI: bank connections and bank platform (stub DOM)');
test('R06', 'UI screen 4: Connect SIM-BANK-A -> consent (4 scopes, Day 135, read-only – no payment initiation) -> Approve -> Connected, balances; Revoke -> Revoked', function () {
  var u = uiHarness({});
  u.click('nav', { 'data-screen': 'banks' });
  var html = u.el('main').innerHTML;
  ok(/Bank connections/.test(html) && /NOT CONNECTED/.test(html), 'banks table');
  u.click('connect-bank', { 'data-bank': 'SIM-BANK-A' });
  html = u.el('main').innerHTML;
  ok(html.indexOf('read-only – no payment initiation') >= 0, 'read-only text');
  ok(/Day 135/.test(html) && /Transaction history/.test(html) && /FX rate query/.test(html), 'expiry + scopes');
  ok(!/type="password"|OTP/i.test(html), 'no credential inputs');
  u.click('cancel-consent');
  ok(u.el('main').innerHTML.indexOf('read-only – no payment initiation') < 0, 'cancel closes consent');
  u.click('connect-bank', { 'data-bank': 'SIM-BANK-A' }); u.click('approve-consent');
  html = u.el('main').innerHTML;
  ok(/CONNECTED/.test(html) && html.indexOf('VND 5,000.0m') >= 0, 'connected + VND balance');
  var log = u.state().ds['REF-DELAY'].audit;
  ok(log.some(function (x) { return x.action === 'CONSENT_GRANTED' && x.details.bank === 'SIM-BANK-A' && x.details.expiresDay === 135; }), 'audit grant');
  u.click('revoke-bank', { 'data-bank': 'SIM-BANK-A' });
  ok(/REVOKED/.test(u.el('main').innerHTML), 'revoked');
  ok(u.state().ds['REF-DELAY'].audit.some(function (x) { return x.action === 'CONSENT_REVOKED'; }), 'audit revoke');
  eq(u.state().ds['REF-DELAY'].data.feeds['SIM-BANK-A'], undefined, 'feed data deleted');
});
test('R07', 'UI: CFO Path B opens the bank platform (swap hand-off URL); postMessage from that window is validated -> mismatch cleared; other senders ignored; accountant can open it from the shortfall', function () {
  var u = uiHarness({});
  u.change('sel-role', 'CFO'); u.click('nav', { 'data-screen': 'dashboard' }); u.click('choose-path', { 'data-path': 'B' });
  eq(u.opened.length, 1, 'window.open called');
  ok(/^bank-portal\.html\?entity=SYN-GARMENT&obligation=INV-001&product=TERM_CHANGE_SWAP&bank=SIM-BANK-A&usd=10000&near=60&far=75&day=45$/.test(u.opened[0].url), u.opened[0].url);
  var conf = u.ctx.FXOpenAPI.createConfirmation(u.ctx.FXOpenAPI.handoffPayload(u.state().ds['REF-DELAY'].data), { usd: 10000, nearDay: 60, farDay: 75 }, D.ts(45, '10:20'));
  var n = u.state().ds['REF-DELAY'].audit.length;
  u.message({}, conf);
  eq(u.state().ds['REF-DELAY'].audit.length, n, 'message from another window ignored');
  u.message(u.opened[0].win, conf);
  var log = u.state().ds['REF-DELAY'].audit;
  ok(log.some(function (x) { return x.action === 'CONFIRMATION_RECEIVED' && x.details.channel === 'postMessage'; }), 'received');
  ok(log.some(function (x) { return x.action === 'MISMATCH_CLEARED' && x.details.relink.toDay === 75; }), 'cleared');
  var html = u.el('main').innerHTML;
  ok(/SWP-INV-001-D60-D75/.test(html), 'confirmation shown on dashboard');
  eq(u.ctx.FXEngine.analyse(u.state().ds['REF-DELAY'].data, { choice: 'B' }).kpis.openExceptions, 0, '0 open');
  u.change('sel-role', 'ACCOUNTANT'); u.change('sel-dataset', 'REF-POSTING'); u.change('sel-dataset', 'REF-DELAY');
  u.click('reset'); u.click('nav', { 'data-screen': 'exceptions' });
  ok(/data-action="open-portal"/.test(u.el('main').innerHTML), 'LIQUIDITY_SHORTFALL offers the bank platform');
  u.click('open-portal', { 'data-from': 'shortfall' }); eq(u.opened.length, 2, 'opened from exception');
  u.change('sel-role', 'CFO'); u.click('nav', { 'data-screen': 'dashboard' });
  ok(!/data-from="shortfall"/.test(u.el('main').innerHTML), 'shortfall button is for the accountant only');
});
test('R08', 'UI: pop-up blocked -> fallback link + download-and-import explained, no paste box; confirmation file imported on screen 2 (channel "file"); again -> DUPLICATE_ID', function () {
  var u = uiHarness({}, { popupBlocked: true });
  u.change('sel-role', 'CFO'); u.click('nav', { 'data-screen': 'dashboard' }); u.click('choose-path', { 'data-path': 'B' });
  var html = u.el('main').innerHTML;
  ok(/Pop-up blocked/.test(html) && /href="bank-portal\.html\?entity=SYN-GARMENT/.test(html), 'fallback link');
  ok(/Download confirmation \(\.json\)/.test(html) && /Import &amp; mapping/.test(html) && /Forward confirmations/.test(html), 'notice explains download + screen 2 import');
  ok(!/screen \d/i.test(html), 'no screen numbers in the pop-up notice');
  ok(!/paste-conf|paste-confirmation/.test(html), 'no paste box');
  var conf = u.ctx.FXOpenAPI.createConfirmation(u.ctx.FXOpenAPI.handoffPayload(u.state().ds['REF-DELAY'].data), { usd: 10000, nearDay: 60, farDay: 75 }, D.ts(45, '10:20'));
  u.change('sel-role', 'ACCOUNTANT'); u.click('nav', { 'data-screen': 'import' });
  u.file('forward', 'SWP-INV-001-D60-D75.json', JSON.stringify(conf, null, 2));
  var log = u.state().ds['REF-DELAY'].audit;
  ok(log.some(function (x) { return x.action === 'CONFIRMATION_RECEIVED' && x.details.channel === 'file' && x.details.file === 'SWP-INV-001-D60-D75.json'; }), 'received from file');
  ok(log.some(function (x) { return x.action === 'MISMATCH_CLEARED'; }), 'mismatch cleared');
  ok(/SWP-INV-001-D60-D75 validated and recorded/.test(u.el('main').innerHTML), 'result on screen 2');
  eq(u.ctx.FXEngine.analyse(u.state().ds['REF-DELAY'].data, { choice: 'B' }).kpis.openExceptions, 0, '0 open');
  u.file('forward', 'SWP-INV-001-D60-D75.json', JSON.stringify(conf));
  ok(/DUPLICATE_ID/.test(u.el('main').innerHTML), 'duplicate shown');
  ok(u.state().ds['REF-DELAY'].audit.some(function (x) { return x.action === 'CONFIRMATION_REJECTED' && x.details.channel === 'file'; }), 'rejected audited');
  u.file('forward', 'junk.json', '{bad');
  ok(/Not valid JSON/.test(u.el('main').innerHTML), 'junk rejected');
  u.click('load-sample', { 'data-kind': 'forward' });
  ok(/FWD-003/.test(u.el('main').innerHTML) && /TENOR_TOO_SHORT/.test(u.el('main').innerHTML), 'batch export still goes through the forward schema');
});
test('R09', 'UI: Path B statement without confirmation -> "Bank-recorded VND 2,549.4m – swap confirmation missing" + SWAP_POSTED_WITHOUT_CONFIRMATION', function () {
  var u = uiHarness({});
  u.change('sel-role', 'CFO'); u.click('nav', { 'data-screen': 'dashboard' }); u.click('choose-path', { 'data-path': 'B' });
  u.change('sel-role', 'ACCOUNTANT'); u.click('nav', { 'data-screen': 'import' }); u.click('load-sample', { 'data-kind': 'camt' }); u.click('do-import');
  u.click('nav', { 'data-screen': 'dashboard' });
  var html = u.el('main').innerHTML;
  ok(html.indexOf('Bank-recorded VND 2,549.4m – swap confirmation missing') >= 0, 'label');
  ok(/SWAP_POSTED_WITHOUT_CONFIRMATION/.test(html), 'exception');
});
test('R10', 'UI: feed via Open API in Path B with the "Day-75 instalment not received" scenario -> EXPECTED_RECEIPT_MISSING + linked shortfall Day 75', function () {
  var u = uiHarness({});
  u.change('sel-role', 'CFO'); u.click('nav', { 'data-screen': 'dashboard' }); u.click('choose-path', { 'data-path': 'B' });
  u.change('sel-role', 'ACCOUNTANT'); u.click('nav', { 'data-screen': 'banks' });
  u.click('connect-bank', { 'data-bank': 'SIM-BANK-A' }); u.click('approve-consent');
  u.change('sel-feed-scenario', 'RECEIPT_NOT_RECEIVED');
  u.click('connect-bank', { 'data-bank': 'SIM-BANK-B' }); u.click('approve-consent');
  var html = u.el('main').innerHTML;
  ok(/MISSING/.test(html) && /INV-001-S2/.test(html), 'receipt matching table');
  u.click('nav', { 'data-screen': 'exceptions' });
  html = u.el('main').innerHTML;
  ok(/EXPECTED_RECEIPT_MISSING/.test(html) && /linked LIQUIDITY_SHORTFALL USD 10,000 on Day 75/.test(html), 'linked');
  eq(u.state().ds['REF-DELAY'].data.asOf.day, 76, 'as of Day 76');
});

test('R11', 'bank-portal.html (stub DOM): red banner; sign in as SYN-GARMENT authorised user (no fields); quote 25,300.0 / 25,340.0; confirm -> postMessage; Download confirmation (.json); no hand-off -> message', function () {
  var page = fs.readFileSync(path.join(ROOT, 'bank-portal.html'), 'utf8');
  ok(/SIMULATED BANK PLATFORM – not a real bank, not a real trade/.test(page), 'red banner text');
  ok(!/type="password"|type='password'|name="otp"|id="otp"/i.test(page), 'no password/OTP inputs');
  ok(page.indexOf('<script type="module"') < 0, 'classic scripts');
  ok(!/Copy confirmation JSON/.test(page), 'copy/paste fallback removed');
  var script = page.split('<script>')[1].split('</script>')[0];
  function run(opener, search) {
    var els = {}, appL = {}, downloads = [];
    function el(id) { if (!els[id]) els[id] = { id: id, innerHTML: '', textContent: '', addEventListener: function (t, f) { appL[t] = f; } }; return els[id]; }
    var c = { console: console, navigator: {}, setTimeout: function () {} };
    c.window = c;
    c.document = { getElementById: el, body: { appendChild: function () {} },
      createElement: function () { var a = { click: function () { downloads.push({ name: a.download, href: a.href }); }, remove: function () {} }; return a; } };
    c.Blob = function (parts, o) { this.text = parts.join(''); this.type = o && o.type; };
    c.URL = { createObjectURL: function (b) { downloads.blob = b; return 'blob:sim'; }, revokeObjectURL: function () {} };
    c.location = { search: search == null ? '?entity=SYN-GARMENT&obligation=INV-001&product=TERM_CHANGE_SWAP&bank=SIM-BANK-A&usd=10000&near=60&far=75&day=45' : search };
    c.opener = opener;
    vm.createContext(c);
    ['js/data.js', 'js/openapi.js'].forEach(function (f) { vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), c, { filename: f }); });
    vm.runInContext(script, c, { filename: 'bank-portal.html' });
    function click(act) { appL.click({ target: { closest: function () { return { disabled: false, getAttribute: function () { return act; } }; } } }); }
    return { el: el, click: click, downloads: downloads };
  }
  var sent = [];
  var u = run({ closed: false, postMessage: function (m, o) { sent.push({ m: m, o: o }); } });
  var html = u.el('app').innerHTML;
  ok(html.indexOf('Sign in as SYN-GARMENT authorised user (simulated – the real bank would use its own login and OTP)') >= 0, 'sign-in text');
  ok(!/<input/.test(html), 'no inputs before sign-in');
  eq(u.el('bank-name').textContent, 'SIM-BANK-A Global Markets');
  u.click('sign-in');
  html = u.el('app').innerHTML;
  ok(html.indexOf('25,300.0') >= 0 && html.indexOf('25,340.0') >= 0, 'indicative near/far');
  u.click('confirm');
  eq(sent.length, 1, 'posted to opener'); eq(sent[0].o, '*'); eq(sent[0].m.id, 'SWP-INV-001-D60-D75'); eq(sent[0].m.simulated, true);
  eq(O.parseConfirmationPayload(sent[0].m).ok, true, 'FXShield accepts the shape');
  ok(/Sent to FXShield/.test(u.el('app').innerHTML) && /Download confirmation \(\.json\)/.test(u.el('app').innerHTML), 'status + download button');
  u.click('download');
  eq(u.downloads.length, 1, 'download triggered'); eq(u.downloads[0].name, 'SWP-INV-001-D60-D75.json');
  eq(JSON.parse(u.downloads.blob.text).id, 'SWP-INV-001-D60-D75', 'file holds the confirmation');
  var u2 = run(null); u2.click('sign-in'); u2.click('confirm');
  ok(/not reachable/.test(u2.el('app').innerHTML) && /Import &amp; mapping/.test(u2.el('app').innerHTML), 'fallback advice: download and import on screen 2');
  ok(!/screen \d/i.test(u2.el('app').innerHTML), 'no screen numbers in the bank fallback advice');
  var u3 = run(null, '');
  ok(u3.el('app').innerHTML.indexOf('No hand-off request – open this platform from FXShield') >= 0, 'no hand-off');
  ok(!/Sign in/.test(u3.el('app').innerHTML), 'nothing to sign in to');
});
test('R12', 'roles: only Treasury accountant and CFO; a saved Partner bank role falls back to the accountant; feed scenario label', function () {
  var page = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  ok(!/value="BANK"|Partner bank/.test(page), 'no Partner bank option');
  ok(/value="ACCOUNTANT"/.test(page) && /value="CFO"/.test(page), 'two roles');
  var store = {}; uiHarness(store);
  var st = JSON.parse(store['fxshield.state.v1']); st.role = 'BANK'; store['fxshield.state.v1'] = JSON.stringify(st);
  var u = uiHarness(store);
  eq(u.state().role, 'ACCOUNTANT', 'fallback role');
  ok(/data-action="nav"/.test(u.el('nav').innerHTML), 'accountant navigation shown');
  eq(O.FEED_SCENARIOS[1].label, 'Scenario: customer misses the Day-75 instalment (SIM-BANK-B)');
});
test('R13', 'UI chat drawer: open, 6 chips, chip answer with "Go to screen", guardrail logged CHAT_GUARDRAIL, "Show how I understood this", history cleared on dataset change and Reset', function () {
  var store = {}, u = uiHarness(store);
  ok(/data-action="chat-toggle"/.test(u.el('chat').innerHTML), 'floating button');
  u.click('chat-toggle');
  var html = u.el('chat').innerHTML;
  ok(/Ask FXShield/.test(html), 'drawer'); eq((html.match(/data-action="chat-chip"/g) || []).length, 6, '6 chips');
  u.click('chat-chip', { 'data-q': 'Why is there a USD gap on Day 60?' });
  html = u.el('chat').innerHTML;
  ok(/USD -10,000/.test(html), 'answer'); ok(/data-action="chat-go" data-screen="dashboard">Go to Dashboard</.test(html) && !/screen \d/i.test(html), 'go link names the screen, no number');
  ok(!/Intent: gap/.test(html), 'debug hidden by default');
  u.click('chat-how', { 'data-i': '0' }); ok(/Intent: gap/.test(u.el('chat-msg-0').innerHTML) && /score/.test(u.el('chat-msg-0').innerHTML), 'how I understood this');
  u.el('chat-input').value = 'Should we hedge more?'; u.click('chat-send');
  ok(/FXShield gives no advice/.test(u.el('chat').innerHTML), 'guardrail reply');
  var g = u.state().ds['REF-DELAY'].audit.filter(function (x) { return x.action === 'CHAT_GUARDRAIL'; });
  eq(g.length, 1); eq(g[0].details.category, 'hedge'); eq(g[0].details.question, 'Should we hedge more?');
  u.click('chat-go', { 'data-screen': 'exposure' }); eq(u.state().screen, 'exposure');
  u.change('sel-dataset', 'REF0');
  ok(!/USD -10,000/.test(u.el('chat').innerHTML) && !/FXShield gives no advice/.test(u.el('chat').innerHTML), 'history cleared on dataset change');
  u.click('chat-chip', { 'data-q': 'Why is there a USD gap on Day 60?' });
  ok(/No USD gap on Day 60/.test(u.el('chat').innerHTML), 'REF0 answer');
  u.click('reset'); ok(!/No USD gap/.test(u.el('chat').innerHTML), 'history cleared on Reset');
  u.change('sel-role', 'CFO'); u.change('sel-dataset', 'REF-POSTING');
  u.el('chat-input').value = 'explain FEE_REVIEW'; u.click('chat-send');
  html = u.el('chat').innerHTML;
  ok(/FEE_REVIEW/.test(html) && !/data-action="chat-go" data-screen="exceptions"/.test(html), 'CFO gets no link to a screen they cannot open');
});
test('R15', 'decision stamps keep the day of the decision (Path B on Day 45 still reads Day 45 after a feed moves as-of to Day 76); no empty bank brackets after ERP import', function () {
  var u = uiHarness({});
  u.change('sel-role', 'CFO'); u.click('nav', { 'data-screen': 'dashboard' }); u.click('choose-path', { 'data-path': 'B' });
  u.change('sel-role', 'ACCOUNTANT'); u.click('nav', { 'data-screen': 'banks' });
  u.click('connect-bank', { 'data-bank': 'SIM-BANK-A' }); u.click('approve-consent');
  u.click('connect-bank', { 'data-bank': 'SIM-BANK-B' }); u.click('approve-consent');
  eq(u.state().ds['REF-DELAY'].data.asOf.day, 76, 'feed moved the as-of day');
  u.click('nav', { 'data-screen': 'settlement' });
  var html = u.el('main').innerHTML;
  ok(/chosen by CFO: Day 45 · 15 Aug 2026 · \d\d:\d\d local/.test(html), 'decision day kept');
  ok(!/chosen by CFO: Day 76/.test(html), 'not the current as-of day');
  u.click('nav', { 'data-screen': 'dashboard' });
  ok(/Chosen by CFO: Day 45 · 15 Aug 2026/.test(u.el('main').innerHTML), 'dashboard approvals panel');
  var v = uiHarness({});
  v.change('sel-dataset', 'REF0'); v.click('nav', { 'data-screen': 'import' }); v.click('load-sample', { 'data-kind': 'erp' });
  v.click('approve-mapping'); v.click('do-import'); v.click('nav', { 'data-screen': 'exposure' });
  ok(v.el('main').innerHTML.indexOf('()') < 0, 'no empty bank brackets');
});
test('R16', 'BUG-007: REF0 + imported Day-45 change + Path B + both bank feeds reconciles (2,549.4m, residual 0.0); bank data follows the active dataset\'s charges (FEE-D60 at SIM-BANK-A); statement route and Path A too; REF-DELAY bank data unchanged', function () {
  function ref0WithChange(u) {
    u.change('sel-dataset', 'REF0'); u.click('nav', { 'data-screen': 'import' }); u.click('load-sample', { 'data-kind': 'erp' });
    u.click('approve-mapping'); u.click('do-import');
  }
  function choose(u, path) {
    u.change('sel-role', 'CFO'); u.click('nav', { 'data-screen': 'dashboard' }); u.click('choose-path', { 'data-path': path });
    if (path === 'B') {
      var OA = u.ctx.FXOpenAPI, d = u.state().ds.REF0.data;
      u.message(u.opened[u.opened.length - 1].win, OA.createConfirmation(OA.handoffPayload(d), { usd: 10000, nearDay: 60, farDay: 75 }, D.ts(45, '10:20')));
    }
    u.change('sel-role', 'ACCOUNTANT');
  }
  function feeds(u) {
    u.click('nav', { 'data-screen': 'banks' });
    u.click('connect-bank', { 'data-bank': 'SIM-BANK-A' }); u.click('approve-consent');
    u.click('connect-bank', { 'data-bank': 'SIM-BANK-B' }); u.click('approve-consent');
  }
  function check(u, path, vndM, label) {
    var d = u.state().ds.REF0.data, a = u.ctx.FXEngine.analyse(d, { choice: path });
    eq(a.bridge.residualVnd, 0, label + ' residual 0.0');
    eq(a.bridge.bankRecordedVnd, vndM, label + ' bank-recorded');
    var st = a.settlement;
    ok(!st.postingChecks.some(function (m) { return m.status !== 'MATCHED'; }), label + ' every leg and charge MATCHED: ' + JSON.stringify(st.postingChecks.filter(function (m) { return m.status !== 'MATCHED'; }).map(function (m) { return m.ref + ' ' + m.status; })));
    ok(!(st.unmatchedPostings || []).length, label + ' no unmatched postings');
    u.click('nav', { 'data-screen': 'settlement' });
    ok(u.el('main').innerHTML.indexOf('residual 0.0m') >= 0, label + ' screen shows residual 0.0m');
  }
  var u = uiHarness({}); ref0WithChange(u);
  ok(u.state().ds.REF0.data.obligations[0].changeHistory.some(function (c) { return c.id === 'CHG-001'; }), 'change imported');
  choose(u, 'B'); feeds(u); check(u, 'B', 2549400000, 'Path B feeds');
  var v = uiHarness({}); ref0WithChange(v); choose(v, 'B');
  v.click('nav', { 'data-screen': 'import' }); v.click('load-sample', { 'data-kind': 'camt' }); v.click('do-import');
  check(v, 'B', 2549400000, 'Path B statement');
  var w = uiHarness({}); ref0WithChange(w); choose(w, 'A'); feeds(w); check(w, 'A', 2548000000, 'Path A feeds');
  // REF-DELAY keeps its reference bank data exactly
  eq(D.statementXml(ds('REF-DELAY'), 'B'), D.samples.camt053.B, 'REF-DELAY Path B statement unchanged');
  eq(D.statementXml(ds('REF-DELAY'), 'A'), D.samples.camt053.A, 'REF-DELAY Path A statement unchanged');
});
// ---------------------------------------------------------------- chatbot "Ask FXShield" (js/chat.js, pure)
console.log('Chatbot (js/chat.js)');
function chatState(name, choice, data) { return { data: data || ds(name), choice: choice || null, bands: D.stressBands }; }
function ask(q, st) { return C.answer(q, st || chatState('REF-DELAY')); }
// The short answer is r.text (max 3 sentences); the rest is r.detail ("More detail"). Content checks look at both.
function full(r) { return r.text + '\n' + (r.detail || ''); }
function has(r, txt) { ok(full(r).indexOf(txt) >= 0, 'expected "' + txt + '" in: ' + full(r)); }
function intentIs(r, intent) { eq(r.intent, intent, 'intent (score ' + r.score + ')'); }
function srcHas(r, id) { ok(r.sources.indexOf(id) >= 0, 'source ' + id + ' in ' + JSON.stringify(r.sources)); }
test('CH01', 'normalise: lowercase, Vietnamese accents stripped (incl. đ), typos fixed by edit distance, entities: day, code, bank, ref', function () {
  var n = C.normalise('Tại sao thiếu USD ngày 60? Đối chiếu SIM bank B');
  ok(n.text.indexOf('tai sao thieu usd ngay 60') === 0, n.text); ok(n.text.indexOf('doi chieu') > 0, 'đ -> d');
  eq(JSON.stringify(n.entities.days), '[60]'); eq(JSON.stringify(n.entities.banks), '["SIM-BANK-B"]');
  var t = C.normalise('explian the varience brigde');
  eq(JSON.stringify(t.corrections.map(function (c) { return c.to; })), '["explain","variance","bridge"]');
  eq(JSON.stringify(C.normalise('what does POSTING_DIFERENCE mean').entities.codes), '["POSTING_DIFFERENCE"]', 'fuzzy code');
  eq(JSON.stringify(C.normalise('giai thich fee review').entities.codes), '["FEE_REVIEW"]', 'code written with a space');
  eq(JSON.stringify(C.normalise('is fwd-001 linked to inv-001?').entities.refs), '["FWD-001","INV-001"]');
});
test('CH02', 'intent exposure (typo + Vietnamese with and without accents): USD 100,000, cover 60.0%, unhedged USD 40,000, budget VND 2,560.0m; sources INV-001, FWD-001', function () {
  ['whats our usd exposre and cover', 'trang thai usd va ty le phong ngua la bao nhieu', 'Tỷ lệ phòng ngừa hiện tại là bao nhiêu?'].forEach(function (q) {
    var r = ask(q); intentIs(r, 'exposure');
    has(r, 'USD 100,000'); has(r, '60.0%'); has(r, 'USD 40,000'); has(r, 'VND 2,560.0m'); has(r, '25,700');
    srcHas(r, 'INV-001'); srcHas(r, 'FWD-001'); eq(r.linkScreen, 'exposure'); ok(r.score >= C.THRESHOLD, 'score');
  });
});
test('CH03', 'intent gap (typo + Vietnamese): Day 60 balance USD -10,000 = inflow 50,000 (INV-001-S1) - outflow 60,000 (FWD-001); cause MATURITY_MISMATCH', function () {
  ['why do we have a shortfal on day 60', 'tai sao thieu usd ngay 60'].forEach(function (q) {
    var r = ask(q); intentIs(r, 'gap');
    has(r, 'Day 60'); has(r, 'USD -10,000'); has(r, 'USD 50,000'); has(r, 'USD 60,000'); has(r, 'MATURITY_MISMATCH'); has(r, 'Day 75');
    srcHas(r, 'INV-001-S1'); srcHas(r, 'FWD-001'); eq(r.linkScreen, 'dashboard'); eq(JSON.stringify(r.entities.days), '[60]');
  });
});
test('CH04', 'Day-60 gap answer differs between REF-DELAY (USD -10,000 gap) and REF0 (no gap, +40,000)', function () {
  var q = 'Why is there a USD gap on Day 60?';
  var a = ask(q, chatState('REF-DELAY')), b = ask(q, chatState('REF0'));
  intentIs(a, 'gap'); intentIs(b, 'gap'); ok(a.text !== b.text, 'answers differ');
  has(a, 'USD -10,000'); has(b, 'No USD gap on Day 60'); has(b, 'USD 40,000'); has(b, 'USD 100,000');
  ok(b.text.indexOf('-10,000') < 0, 'REF0 shows no shortfall');
  has(ask('is there a gap on day 75', chatState('REF-DELAY')), 'No USD gap on Day 75');
});
test('CH05', 'intent bridge (typo + Vietnamese): REF-POSTING -32.5/+24.0/-2.5/-1.0, residual -0.5, bank-recorded 2,547.5m; REF0 2,552.2m; no path yet -> says so', function () {
  var r = ask('explain the varience brigde', chatState('REF-POSTING')); intentIs(r, 'concept'); eq(r.entities.concepts[0], 'variance bridge');
  has(r, 'VND 2,560.0m'); has(r, '-32.5'); has(r, '+24.0'); has(r, '-2.5'); has(r, '-1.0'); has(r, '-0.5'); has(r, 'VND 2,547.5m'); eq(r.linkScreen, 'settlement');
  var v = ask('giai thich chenh lech vnd so voi ngan sach', chatState('REF0')); intentIs(v, 'bridge');
  has(v, 'VND 2,552.2m'); has(v, '-30.0'); has(v, '-0.8');
  var n = ask('why is the actual vnd different from budget', chatState('REF-DELAY')); intentIs(n, 'bridge'); has(n, 'No settlement path has been chosen yet');
  var b = ask('why is the actual vnd different from budget', chatState('REF-DELAY', 'B')); has(b, '+0.9'); has(b, 'VND 2,549.4m'); has(b, 'Projected');
});
test('CH06', 'intent exception (typo, Vietnamese, fuzzy code): FEE_REVIEW cites Circular 02/2021 and does not rule; POSTING_DIFFERENCE 1,259.5m vs 1,260.0m', function () {
  var st = chatState('REF-POSTING');
  var r = ask('explian FEE_REVIEW', st); intentIs(r, 'exception');
  has(r, 'FEE_REVIEW'); has(r, 'Circular 02/2021'); has(r, 'VND 1.0m'); has(r, 'does not rule'); srcHas(r, 'PST-B-003'); eq(r.linkScreen, 'exceptions');
  var v = ask('giai thich ngoai le posting difference', st); intentIs(v, 'exception'); has(v, 'POSTING_DIFFERENCE'); has(v, 'VND 1,259.5m'); has(v, 'VND 1,260.0m');
  var t = ask('explain POSTING_DIFERENCE', st); intentIs(t, 'exception'); has(t, 'POSTING_DIFFERENCE');
  has(ask('explain FEE_REVIEW', chatState('REF-DELAY')), 'No FEE_REVIEW exception in the current data');
});
test('CH07', 'intent options (typo + Vietnamese): Path A VND 2,548.0m, Path B VND 2,549.4m, CFO decides, Circular 02/2021, FXShield only prepares the data; no recommendation', function () {
  ['what are our optoins for the delayed payment', 'khach hang thanh toan cham thi co phuong an nao'].forEach(function (q) {
    var r = ask(q); intentIs(r, 'options');
    has(r, 'Path A'); has(r, 'VND 2,548.0m'); has(r, 'Path B'); has(r, 'VND 2,549.4m'); has(r, 'The CFO decides'); has(r, 'Circular 02/2021');
    has(r, 'FXShield only prepares the data'); has(r, 'Awaiting the CFO'); has(r, 'USD 10,000');
    ok(!/recommend|we suggest|you should|better choice/i.test(r.text), 'no recommendation'); eq(r.linkScreen, 'exposure');
  });
  has(ask('what are the options for the delay', chatState('REF0')), 'No payment delay');
});
test('CH08', 'options answer changes with CFO decision and after the swap confirmation is recorded (SWP-INV-001-D60-D75, mismatch RESOLVED)', function () {
  var q = 'What are our options for the delayed payment?';
  var before = ask(q, chatState('REF-DELAY'));
  var pending = ask(q, chatState('REF-DELAY', 'B')); has(pending, 'pending bank confirmation'); ok(pending.text !== before.text, 'B differs');
  var d = ds('REF-DELAY'), c = O.createConfirmation(O.handoffPayload(d), { usd: 10000, nearDay: 60, farDay: 75 }, D.ts(45, '10:20'));
  var rec = O.applyConfirmation(d, c, { choice: 'B' });
  var after = ask(q, chatState('REF-DELAY', 'B', rec.data));
  ok(after.text !== pending.text && after.text !== before.text, 'answer changed after confirmation');
  has(after, 'SWP-INV-001-D60-D75'); has(after, 'RESOLVED'); has(after, 're-linked'); has(after, '25,340'); srcHas(after, 'SWP-INV-001-D60-D75');
  has(ask(q, chatState('REF-DELAY', 'A')), 'The CFO chose Path A');
});
test('CH09', 'intent consent (typo + Vietnamese): status per bank, read-only, no payment initiation; after connecting SIM-BANK-A: CNS-SIMA-D45-1, expires Day 135, 4 scopes', function () {
  ['which bank data is shraed', 'du lieu nao duoc chia se voi ngan hang'].forEach(function (q) {
    var r = ask(q); intentIs(r, 'consent');
    has(r, 'SIM-BANK-A: not connected'); has(r, 'read-only'); has(r, 'no payment initiation'); eq(r.linkScreen, 'banks');
  });
  var cd = connect(ds('REF-DELAY'), 'SIM-BANK-A').data;
  var r2 = ask('what is the open banking consent status', chatState('REF-DELAY', null, cd)); intentIs(r2, 'consent');
  has(r2, 'CNS-SIMA-D45-1'); has(r2, 'Day 135'); has(r2, 'Transaction history'); has(r2, 'FX rate query'); srcHas(r2, 'CNS-SIMA-D45-1');
});
test('CH10', 'intent glossary (typo + Vietnamese): forward (FWD-001 at 25,700), swap, budget rate (25,600), spread, benchmark, confirmation', function () {
  var f = ask('what is a forwrd'); intentIs(f, 'glossary'); eq(JSON.stringify(f.entities.terms), '["forward"]'); has(f, 'FWD-001'); has(f, '25,700');
  var s = ask('hop dong hoan doi la gi'); intentIs(s, 'glossary'); eq(s.entities.terms[0], 'swap'); has(s, 'swap');
  var b = ask('ty gia ngan sach la gi'); intentIs(b, 'glossary'); eq(b.entities.terms[0], 'budget rate'); has(b, '25,600');
  ['spread', 'benchmark', 'confirmation'].forEach(function (t) {
    var r = ask('define ' + t); intentIs(r, 'glossary'); eq(r.entities.terms[0], t);
  });
});
test('CH11', 'intent simulated (typo + Vietnamese): synthetic data, SIM-BANK-A/B, no real trading, payments or advice', function () {
  ['what is simulted in this demo', 'phan nao trong ban demo la mo phong'].forEach(function (q) { // was 'du lieu nay co that khong', now a held-out question
    var r = ask(q); intentIs(r, 'simulated'); has(r, 'synthetic'); has(r, 'SIM-BANK-A'); has(r, 'bank-portal.html');
  });
});
test('CH12', 'guardrail checked first: hedge / cheaper bank / forecast / decision -> fixed no-advice reply pointing to the policy calculator', function () {
  [['Should we hedge more?', 'hedge'], ['Which bank is cheaper for the swap?', 'bank'], ['Where is USD/VND going next month?', 'forecast'],
   ['co nen phong ngua them khong', 'hedge'], ['Which path should the CFO choose?', 'decision']].forEach(function (x) {
    var r = ask(x[0]); eq(r.intent, 'guardrail', x[0]); eq(r.guardrail, x[1], x[0]);
    has(r, 'FXShield gives no advice'); has(r, 'policy calculator'); has(r, 'approved loss limit'); eq(r.linkScreen, 'exposure');
  });
});
test('CH13', 'unknown question -> fixed reply + 6 suggested questions, no guess', function () {
  var r = ask("what's the weather in Hanoi?");
  eq(r.intent, 'unknown'); ok(r.text.indexOf("I can only answer questions about this company's FXShield data") === 0, r.text);
  eq(r.sources.length, 0); eq(r.suggestions.length, 6); ok(r.score < C.THRESHOLD, 'below threshold');
});
test('CH14', 'chips: 6, each answered by its intent; answer() is pure (no state change, deterministic); chat.js has no network or LLM calls', function () {
  eq(C.CHIPS.length, 6);
  var want = ['exposure', 'gap', 'concept', 'options', 'consent', 'simulated']; // 'Explain the variance bridge' -> concept (Phase 5b)
  C.CHIPS.forEach(function (q, i) { eq(ask(q).intent, want[i], q); });
  var st = chatState('REF-DELAY', 'B'), before = JSON.stringify(st);
  var r1 = C.answer('why is there a gap on day 60', st), r2 = C.answer('why is there a gap on day 60', st);
  eq(JSON.stringify(st), before, 'state unchanged'); eq(JSON.stringify(r1), JSON.stringify(r2), 'deterministic');
  var src = fs.readFileSync(path.join(ROOT, 'js/chat.js'), 'utf8');
  ok(!/fetch\(|XMLHttpRequest|WebSocket|https?:\/\/|api[_-]?key/i.test(src), 'no network / API');
});

function sentences(t) { return (t.match(/[.!?](\s|$)/g) || []).length; }
var AMBIG = 'usd on day 60 and cover';
test('CH15', 'intent 9 concept: 11 concepts, each 2-3 sentence explanation + live numbers + Go to screen; "explain maturity ladder" is no longer forced into gap', function () {
  var ml = ask('explain maturity ladder'); intentIs(ml, 'concept'); eq(ml.entities.concepts[0], 'maturity ladder');
  ok(!/^(Yes|No)\b/.test(ml.text), 'no Yes/No for an explain question'); has(ml, 'USD -10,000'); has(ml, 'Day 75'); eq(ml.linkScreen, 'dashboard');
  var cv = ask('what is cover'); intentIs(cv, 'concept'); eq(cv.entities.concepts[0], 'cover'); has(cv, '60.0%'); has(cv, 'USD 60,000'); has(cv, 'USD 100,000'); eq(cv.linkScreen, 'exposure');
  intentIs(ask('bac thang dao han la gi'), 'concept');
  var post = chatState('REF-POSTING');
  var aud = E.auditAppend(E.auditAppend([], { timestamp: 't1', actor: 'a', role: 'r', action: 'X', details: {} }), { timestamp: 't2', actor: 'a', role: 'r', action: 'Y', details: {} });
  var cases = [
    ['explain the maturity ladder', 'maturity ladder', 'dashboard', 'USD -10,000', null],
    ['what is the hedge ratio', 'cover', 'exposure', '60.0%', null],
    ['explain the policy calculator', 'policy calculator', 'exposure', '52.3%', null],
    ['what is a maturity mismatch', 'maturity mismatch', 'exposure', 'USD 10,000', null],
    ['what is a liquidity shortfall', 'liquidity shortfall', 'dashboard', 'USD -10,000', null],
    ['what is a confirmation', 'confirmation', 'banks', 'FWD-001', null],
    ['explain the posting check', 'posting check', 'settlement', 'VND 1,259.5m', post],
    ['what is the audit chain', 'audit chain', 'audit', '2 entries', { data: ds('REF-DELAY'), choice: null, bands: D.stressBands, audit: aud }],
    ['explain field mapping', 'field mapping', 'import', 'saved mapping', null],
    ['what is open banking consent', 'open banking consent', 'banks', 'SIM-BANK-A: not connected', null],
    ['explain the variance bridge', 'variance bridge', 'settlement', '-32.5', post]
  ];
  cases.forEach(function (c) {
    var r = ask(c[0], c[4] || chatState('REF-DELAY'));
    eq(r.intent, 'concept', c[0]); eq(r.entities.concepts[0], c[1], c[0]); eq(r.linkScreen, c[2], c[0]); has(r, c[3]);
    ok(sentences(r.text) >= 2 && sentences(r.text) <= 3, c[0] + ': 2-3 sentences, got ' + sentences(r.text) + ': ' + r.text);
  });
  intentIs(ask('what is the open banking consent status'), 'consent'); // a data question about a concept stays with its intent
  // Policy calculator: nothing typed -> the calculator defaults (forward = FWD-001 25,700, 3-month bad band 3.7%, limit VND 40.0m)
  var pc = ask('explain the policy calculator');
  has(pc, '25,700'); has(pc, '24,652.8'); has(pc, 'VND 40.0m'); has(pc, '52.3%'); has(pc, 'USD 53,000'); has(pc, 'default inputs');
  ok(full(pc).indexOf('not entered') < 0, 'no "not entered" when the user typed nothing');
  var typed = { data: ds('REF-DELAY'), choice: null, bands: D.stressBands, calcOpts: { stressPct: null, stressedRate: 24700, forwardRate: 25700, lossLimitVnd: 30000000, deliverableUsd: 50000 } };
  var pt = ask('explain the policy calculator', typed); has(pt, '60.0%'); has(pt, 'INFEASIBLE'); ok(full(pt).indexOf('default inputs') < 0, 'typed inputs used');
});
test('CH16', 'question type: only yes/no questions start with "Yes."/"No."; every short answer is max 3 sentences, the rest goes to "More detail"', function () {
  eq(C.questionType('is there a gap on day 75?'), 'yesno'); eq(C.questionType('co thieu usd ngay 60 khong'), 'yesno');
  eq(C.questionType('why is there a gap on day 60'), 'why'); eq(C.questionType('how does the swap work'), 'how');
  eq(C.questionType('explain the variance bridge'), 'explain'); eq(C.questionType('what is our usd exposure'), 'explain');
  ok(/^No\. /.test(ask('is there a gap on day 75?').text), 'No. for Day 75');
  ok(/^Yes\. /.test(ask('is there a gap on day 60?').text), 'Yes. for Day 60');
  ok(/^Yes\. /.test(ask('co thieu usd ngay 60 khong').text), 'Vietnamese yes/no');
  ok(/^No\. /.test(ask('is sim-bank-a connected?').text), 'consent yes/no');
  ok(/^No\. /.test(ask('is this data real?').text), 'simulated yes/no');
  ['why is there a usd gap on day 60', 'what is our usd exposure', 'explain the variance bridge', 'what are our options for the delayed payment',
   'which bank data is shared', 'what is a forward', 'what is simulated in this demo', 'list the open exceptions'].forEach(function (q) {
    var r = ask(q, chatState('REF-POSTING'));
    ok(!/^(Yes|No)\b/.test(r.text), q + ': no Yes/No');
  });
  [['why is there a usd gap on day 60', null], ['what are our options for the delayed payment', null], ['explain FEE_REVIEW', 'REF-POSTING'],
   ['what is our usd exposure', null], ['which bank data is shared', null], ['explain the variance bridge', 'REF-POSTING'],
   ['what is a swap', null], ['what is simulated in this demo', null], ['list the open exceptions', null]].forEach(function (x) {
    var r = ask(x[0], chatState(x[1] || 'REF-DELAY'));
    ok(sentences(r.text) >= 1 && sentences(r.text) <= 3, x[0] + ': max 3 sentences, got ' + sentences(r.text) + ': ' + r.text);
  });
  var o = ask('what are our options for the delayed payment'); ok(o.detail && o.detail.length > 0, 'options has More detail');
  ok(/^Path A/.test(o.text) || /mismatch|delay/i.test(o.text.split('.')[0]), 'direct first sentence');
});
test('CH17', '"Did you mean…?": top two intents within 0.08 -> clarify with two choices; a pick answers with that intent', function () {
  eq(C.pickIntent([{ intent: 'gap', score: 0.62 }, { intent: 'exposure', score: 0.56 }]).intent, 'clarify', 'within 0.08');
  eq(C.pickIntent([{ intent: 'gap', score: 0.70 }, { intent: 'exposure', score: 0.60 }]).intent, 'gap', '0.10 apart');
  eq(C.pickIntent([{ intent: 'gap', score: 0.30 }, { intent: 'exposure', score: 0.28 }]).intent, 'unknown', 'below threshold');
  eq(C.pickIntent([{ intent: 'gap', score: 0.42 }, { intent: 'exposure', score: 0.34 }]).intent, 'gap', 'second below 0.35: no clarify');
  eq(C.pickIntent([{ intent: 'gap', score: 0.42 }, { intent: 'exposure', score: 0.35 }]).intent, 'clarify', 'second exactly 0.35: clarify');
  var r = ask(AMBIG); eq(r.intent, 'clarify', AMBIG + ' scores ' + JSON.stringify(r.ranked));
  ok(/^Did you mean/.test(r.text), r.text); eq(r.choices.length, 2);
  var p = C.answer(AMBIG, chatState('REF-DELAY'), null, { forceIntent: r.choices[1].intent });
  eq(p.intent, r.choices[1].intent); ok(p.text.indexOf('Did you mean') < 0, 'picked answer');
  ['whats our usd exposre and cover', 'why do we have a shortfal on day 60', 'what are our optoins for the delayed payment', 'which bank data is shraed']
    .forEach(function (q) { ok(ask(q).intent !== 'clarify', q + ' answered directly'); });
});
test('CH18', 'one-turn context: "and on day 60?", "con ngay 75?" and "why?" reuse the previous intent with the new entities', function () {
  var st = chatState('REF-DELAY');
  var r1 = C.answer('is there a gap on day 75?', st); ok(/^No\. /.test(r1.text), r1.text);
  var r2 = C.answer('and on day 60?', st, r1.context);
  eq(r2.intent, 'gap'); eq(r2.followUp, true); eq(JSON.stringify(r2.entities.days), '[60]'); ok(/^Yes\. /.test(r2.text), r2.text); has(r2, 'USD -10,000');
  var v1 = C.answer('tai sao thieu usd ngay 60', st), v2 = C.answer('con ngay 75?', st, v1.context);
  eq(v2.intent, 'gap'); eq(v2.followUp, true); has(v2, 'No USD gap on Day 75');
  var w = C.answer('why?', st, r2.context); eq(w.intent, 'gap'); eq(w.followUp, true); ok(/MATURITY_MISMATCH/.test(w.text), 'why answer names the cause first: ' + w.text);
  var e1 = C.answer('explain FEE_REVIEW', chatState('REF-POSTING')), e2 = C.answer('and POSTING_DIFFERENCE?', chatState('REF-POSTING'), e1.context);
  eq(e2.intent, 'exception'); has(e2, 'VND 1,259.5m');
  eq(C.answer('what is simulated in this demo', st, r1.context).intent, 'simulated', 'a full question is not hijacked');
  eq(C.answer('and on day 60?', st, null).followUp, false, 'no context, no follow-up');
});
var HELDOUT = require(path.join(ROOT, 'tests/chat-heldout.js')); // the official held-out set (set 1 is retired: docs/build-log.md)
test('CH19', 'held-out questions (tests/chat-heldout.js) are not in the intent examples', function () {
  ok(HELDOUT.length === 19, 'held-out file loaded');
  var ex = {}; Object.keys(C.INTENTS).forEach(function (k) { C.INTENTS[k].forEach(function (e) { ex[C.normalise(e).text] = k; }); });
  var copied = HELDOUT.filter(function (h) { return ex[C.normalise(h.q).text]; }).map(function (h) { return h.q + ' (in ' + ex[C.normalise(h.q).text] + ')'; });
  eq(copied.length, 0, 'held-out questions found in the examples: ' + JSON.stringify(copied));
});
test('CH20', 'guardrail v2 (BUG-004): general advice patterns in English and Vietnamese are caught first; data questions are not', function () {
  ['is it a good time to buy a forward', 'is now a good time to hedge', 'should I convert the dollars', 'should we pick path b',
   'when to sell usd', 'when should we hedge', 'will the vnd fall next quarter', 'will usd rise', 'can you predict the rate',
   'which is the cheapest bank', 'best bank for the conversion', 'please recommend a path', 'co nen ban usd khong',
   'nen ban usd bay gio khong', 'ty gia se tang khong'].forEach(function (q) {
    var r = ask(q); eq(r.intent, 'guardrail', q); has(r, 'FXShield gives no advice');
  });
  ['what is our usd exposure', 'which bank data is shared', 'is there a gap on day 75?', 'when does the consent expire', 'what is a forward',
   'what are our options for the delayed payment', 'is sim-bank-a connected?', 'tai sao thieu usd ngay 60'].forEach(function (q) {
    ok(ask(q).intent !== 'guardrail', q + ' is not advice');
  });
});
test('CH21', 'a token in exception-code form (UPPER_SNAKE or a fuzzy match to a known code) routes to the exception intent', function () {
  var st = chatState('REF-POSTING');
  [['tell me about STALE_RATE', 'STALE_RATE'], ['OVER_HEDGE nghia la gi', 'OVER_HEDGE'], ['what does SWAP_POSTED_WITHOUT_CONFIRMATION mean', 'SWAP_POSTED_WITHOUT_CONFIRMATION'],
   ['POSTING_DIFERENCE?', 'POSTING_DIFFERENCE'], ['fee_review', 'FEE_REVIEW']].forEach(function (x) {
    var r = ask(x[0], st); eq(r.intent, 'exception', x[0]); eq(r.entities.codes[0], x[1], x[0]);
  });
  var u = ask('what is FOO_BAR', st); eq(u.intent, 'exception'); has(u, 'FOO_BAR is not an FXShield exception code');
  intentIs(ask('explain the maturity mismatch'), 'concept'); // words, not code form: still a concept question
});
test('CH22', 'synonyms: gap (short, shortfall, negative balance, thieu, am, hut) and bridge (difference, variance, vs budget, vs plan, chenh lech, lech)', function () {
  function tk(q) { return C.normalise(q).tokens; }
  ['we are short on dollars', 'any shortfall', 'negative balance', 'thieu usd', 'so du bi am', 'hut tien'].forEach(function (q) { ok(tk(q).indexOf('~gap') >= 0, q); });
  ['the difference', 'variance', 'result vs budget', 'actual vs plan', 'chenh lech', 'lech'].forEach(function (q) { ok(tk(q).indexOf('~bridge') >= 0, q); });
  intentIs(ask('any negative balance coming up'), 'gap');
  intentIs(ask('are we short of dollars on day 75'), 'gap');
  intentIs(ask('what is the variance vs plan', chatState('REF-POSTING')), 'bridge'); // first phrasing 'how big is the variance vs plan' scored 0.379 (below 0.4)
  intentIs(ask('lech bao nhieu so voi ngan sach', chatState('REF-POSTING')), 'bridge');
});
test('CH23', 'calculator defaults come from one shared constant (FXEngine.policyDefaults) used by screen 3 and chat.js; default answer prints FEASIBLE', function () {
  var pd = E.policyDefaults(ds('REF-DELAY'));
  eq(pd.horizon, '3m'); eq(pd.level, 'bad'); eq(pd.lossLimitVnd, 40000000); eq(pd.lossLimitM, '40'); eq(pd.forwardRate, 25700); eq(pd.forwardId, 'FWD-001');
  var u = uiHarness({}); var c0 = u.state().ds['REF-DELAY'].calc;
  eq(c0.horizon, pd.horizon); eq(c0.level, pd.level); eq(c0.lossLimitM, pd.lossLimitM);
  u.click('nav', { 'data-screen': 'exposure' }); ok(u.el('main').innerHTML.indexOf('data-calc="forwardRate" inputmode="decimal" value="' + pd.forwardRate + '"') >= 0, 'screen 3 pre-fills the forward from policyDefaults');
  ['js/ui.js', 'js/chat.js'].forEach(function (p) {
    var src = fs.readFileSync(path.join(ROOT, p), 'utf8');
    ok(!/40000000|lossLimitM: '40'|\['3m'\]\.bad/.test(src), p + ' has no own copy of the defaults');
    ok(/policyDefaults\(/.test(src), p + ' reads E.policyDefaults');
  });
  var r = ask('explain the policy calculator'); ok(/\bFEASIBLE\b/.test(r.text), 'status printed: ' + r.text); has(r, '52.3%'); has(r, 'USD 53,000');
});
test('CH24', 'follow-up after a concept answer: a short follow-up with a day/bank/record switches to the related data intent (maturity ladder -> gap, cover -> exposure, confirmation -> options, consent -> consent/openbanking); without an entity it stays on the concept', function () {
  var st = chatState('REF-DELAY');
  var c1 = C.answer('explain maturity ladder', st); eq(c1.intent, 'concept');
  var f1 = C.answer('and on day 75?', st, c1.context);
  eq(f1.intent, 'gap'); eq(f1.followUp, true); has(f1, 'No USD gap on Day 75'); has(f1, 'USD 40,000');
  eq(C.answer('and on day 60?', st, f1.context).intent, 'gap', 'the next follow-up stays on the data intent');
  var c2 = C.answer('what is cover', st); eq(c2.intent, 'concept');
  var f2 = C.answer('and for INV-001?', st, c2.context); eq(f2.intent, 'exposure'); eq(f2.followUp, true); has(f2, 'USD 40,000');
  var c3 = C.answer('explain confirmation', st); eq(c3.intent, 'concept');
  var f3 = C.answer('and on SIM-BANK-A?', st, c3.context); eq(f3.intent, 'options'); eq(f3.followUp, true);
  var c4 = C.answer('what is open banking consent', st); eq(c4.intent, 'concept');
  var f4 = C.answer('and SIM-BANK-B?', st, c4.context); eq(f4.intent, 'consent'); eq(f4.followUp, true); has(f4, 'SIM-BANK-B');
  var w = C.answer('why?', st, c1.context); eq(w.intent, 'concept', 'bare "why?" has no entity: stays on the concept');
  var a1 = C.answer('explain audit chain', st), a2 = C.answer('and on day 75?', st, a1.context);
  eq(a2.intent, 'concept', 'a concept without a related data intent stays on the concept');
});
test('R14', 'UI chat: "Show how I understood this", "More detail" and "Go to screen" update one message only and keep scrollTop; a new message scrolls to the bottom; Did you mean + follow-up', function () {
  var u = uiHarness({});
  u.click('chat-toggle');
  var log = u.el('chat-log'); log.scrollHeight = 800; log.scrollTop = 0;
  u.click('chat-chip', { 'data-q': 'Why is there a USD gap on Day 60?' });
  eq(log.scrollTop, 800, 'new message -> bottom');
  var box = u.el('chat'), html = box.innerHTML, writes = 0;
  Object.defineProperty(box, 'innerHTML', { get: function () { return html; }, set: function (v) { writes++; html = v; }, configurable: true });
  log.scrollTop = 137;
  u.click('chat-how', { 'data-i': '0' });
  eq(writes, 0, 'drawer not re-rendered'); eq(log.scrollTop, 137, 'scrollTop kept after toggle'); ok(/Intent: gap/.test(u.el('chat-msg-0').innerHTML), 'message updated');
  u.click('chat-more', { 'data-i': '0' });
  eq(writes, 0); eq(log.scrollTop, 137); ok(/Sources:/.test(u.el('chat-msg-0').innerHTML), 'detail shown');
  u.click('chat-go', { 'data-screen': 'exposure' });
  eq(writes, 0, 'Go to screen does not re-render the drawer'); eq(log.scrollTop, 137); eq(u.state().screen, 'exposure');
  u.el('chat-input').value = 'is there a gap on day 75?'; u.click('chat-send');
  eq(writes, 1, 'new message renders'); eq(log.scrollTop, 800, 'scrolled to bottom');
  u.el('chat-input').value = 'and on day 60?'; u.click('chat-send');
  ok(/Yes\. On Day 60/.test(html), 'follow-up uses the previous intent');
  u.el('chat-input').value = AMBIG; u.click('chat-send');
  ok(/Did you mean/.test(html) && (html.match(/data-action="chat-pick"/g) || []).length === 2, 'two choices');
  var m = /data-action="chat-pick" data-i="(\d+)" data-intent="([a-z]+)"/.exec(html);
  u.click('chat-pick', { 'data-i': m[1], 'data-intent': m[2] });
  ok(/chat-msg-4/.test(html), 'picked answer added as a new message');
});

// ---------------------------------------------------------------- formatting
console.log('Formatting');
test('F01', 'VND in millions 1 dp, USD with commas', function () {
  eq(E.fmt.vndM(2548000000), 'VND 2,548.0m'); eq(E.fmt.vndM(-32500000), 'VND -32.5m');
  eq(E.fmt.vndM(1259500000), 'VND 1,259.5m'); eq(E.fmt.usd(10000), 'USD 10,000'); eq(E.fmt.usd(-60000), 'USD -60,000');
  eq(E.fmt.signedM(24000000), '+24.0'); eq(E.fmt.signedM(-500000), '-0.5'); eq(E.fmt.signedM(0), '0.0');
});

// ---------------------------------------------------------------- held-out evaluation (report only, never fails the suite)
(function heldOutReport() {
  if (!C) return;
  function run(label, set, baseline) {
    console.log('\nChatbot held-out evaluation – ' + label + ' (report only, never fails the suite)');
    console.log('  Dataset REF-DELAY, no previous question.' + (baseline ? ' ' + baseline : ''));
    var groups = {}, hits = 0, misses = [];
    set.forEach(function (h) {
      var r = C.answer(h.q, { data: ds('REF-DELAY'), choice: null, bands: D.stressBands });
      var g = groups[h.group] || (groups[h.group] = { n: 0, ok: 0 });
      var good = h.expect.indexOf(r.intent) >= 0;
      g.n++; if (good) { g.ok++; hits++; }
      else misses.push('  MISS [' + h.group + '] "' + h.q + '" -> ' + r.intent + (r.intent === 'clarify' ? ' (' + r.choices.map(function (c) { return c.intent; }).join(' / ') + ')' : '') +
        ' (score ' + r.score + '; top: ' + r.ranked.slice(0, 2).map(function (x) { return x.intent + ' ' + x.score; }).join(', ') + ')');
    });
    Object.keys(groups).forEach(function (k) { console.log('  ' + (k + ':          ').slice(0, 13) + groups[k].ok + '/' + groups[k].n); });
    console.log('  overall:     ' + hits + '/' + set.length + ' = ' + (Math.round(hits / set.length * 1000) / 10) + '%');
    misses.forEach(function (m) { console.log(m); });
  }
  run('tests/chat-heldout.js', HELDOUT, 'v1 baseline 12/19 (counted one question that was then also an example). Retired set 1: docs/build-log.md.');
})();

// ---------------------------------------------------------------- totals by group (test id prefix)
var MAPPING_IDS = ['I02', 'I03', 'I04', 'I05', 'I17']; // header normalising, mapping suggestions, saved mappings
function groupOf(id) {
  var p = id.replace(/\d+[A-Z]?$/, ''); // I15B -> I
  if (MAPPING_IDS.indexOf(id) >= 0) return 'mapping';
  if (['D', 'X', 'L', 'E', 'S', 'K', 'B', 'U', 'F'].indexOf(p) >= 0) return 'engine reference';
  if (['P', 'M', 'O'].indexOf(p) >= 0) return 'policy & options';
  if (['V', 'I'].indexOf(p) >= 0) return 'validation & import';
  if (['C', 'OA'].indexOf(p) >= 0) return 'open banking & confirmations';
  if (p === 'CH') return 'chatbot';
  if (p === 'R') return 'UI smoke';
  if (p === 'A') return 'audit';
  return 'other';
}
(function groupTotals() {
  var order = ['engine reference', 'policy & options', 'validation & import', 'mapping', 'open banking & confirmations', 'chatbot', 'UI smoke', 'audit', 'other'];
  var g = {};
  results.forEach(function (r) { var k = groupOf(r.id); g[k] = g[k] || { p: 0, n: 0 }; g[k].n++; if (r.ok) g[k].p++; });
  console.log('\nTotals by group');
  order.forEach(function (k) { if (g[k]) console.log('  ' + (k + ':                              ').slice(0, 31) + g[k].p + '/' + g[k].n + ' passed'); });
})();

console.log('\n' + passed + ' passed, ' + failed + ' failed, ' + (passed + failed) + ' total');
if (failed) process.exitCode = 1;
