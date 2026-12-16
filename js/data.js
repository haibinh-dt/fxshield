// FXShield synthetic datasets. ALL DATA IS SYNTHETIC. Banks are fictitious (SIM-BANK-A, SIM-BANK-B).
// Classic script (no modules): defines window.FXData. Pure data, no DOM, no network.
// Synthetic calendar: Day 0 = 1 Jul 2026, times are Vietnam time (+07:00).
// Amounts: USD whole dollars, VND whole dong. Rates are VND per USD.
(function (root) {
  'use strict';

  var BASE_UTC = Date.UTC(2026, 6, 1);
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ts(day, hhmm) {
    var d = new Date(BASE_UTC + day * 86400000);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) + 'T' + hhmm + ':00+07:00';
  }

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // Synthetic day -> calendar date label, e.g. dayDate(45) = "15 Aug 2026".
  function dayDate(day) {
    var d = new Date(BASE_UTC + day * 86400000);
    return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
  }
  // localIso = real local time "YYYY-MM-DDThh:mm:ss±hh:mm" (as written by the UI).
  function localHm(localIso) { return String(localIso).slice(11, 16); }
  function decisionStamp(day, localIso) { return 'Day ' + day + ' · ' + dayDate(day) + ' · ' + localHm(localIso) + ' local'; }
  function sentLabel(day, localIso) { return 'Sent to CFO – Day ' + day + ' (' + dayDate(day) + '), ' + localHm(localIso) + ' local'; }

  var ENTITY = 'SYN-GARMENT';

  // Month-end USD/VND move bands, either direction, in percent (typical / bad / severe).
  var stressBands = {
    '1m': { typical: 0.5, bad: 1.9, severe: 4.1 },
    '3m': { typical: 0.9, bad: 3.7, severe: 6.5 },
    '6m': { typical: 1.3, bad: 4.9, severe: 8.2 }
  };

  // Rate types: REFERENCE, LISTED, INDICATIVE_FORWARD, EXECUTABLE_QUOTE, CONTRACT, BUDGET.
  // `use` tells the engine what the rate is for; `day` is the value/effective day;
  // `scenario: true` = a future rate taken from the reference-case path (not yet observed at asOf).
  function rate(id, type, use, value, day, bank, timestamp, source, extra) {
    var r = { id: id, type: type, use: use, pair: 'USD/VND', rate: value, day: day, bank: bank,
      timestamp: timestamp, source: source };
    if (extra) for (var k in extra) r[k] = extra[k];
    return r;
  }

  function inv001(schedule, changeHistory) {
    return {
      id: 'INV-001', entity: ENTITY, type: 'AR_INVOICE', direction: 'RECEIVABLE',
      counterparty: 'SYN-BUYER-01', erpRef: 'ERP-SO-1001', currency: 'USD', usd: 100000,
      issueDay: 0, budgetRate: 25600, budgetRateId: 'R-BUD-001',
      schedule: schedule, changeHistory: changeHistory
    };
  }

  function fwd001() {
    return {
      id: 'FWD-001', entity: ENTITY, bank: 'SIM-BANK-A', side: 'SELL', usd: 60000, rate: 25700,
      tradeDay: 0, valueDay: 60, obligationId: 'INV-001', confirmationRef: 'SIMA-CONF-0001',
      authorisedSignatory: 'SIM-BANK-A authorised signatory 01 (synthetic)', rateId: 'R-CON-001'
    };
  }

  function commonRates() {
    return [
      rate('R-BUD-001', 'BUDGET', 'budget', 25600, 0, null, ts(0, '08:00'), 'FY budget rate (ERP)', { ref: 'INV-001' }),
      rate('R-CON-001', 'CONTRACT', 'contract', 25700, 60, 'SIM-BANK-A', ts(0, '10:30'), 'Forward confirmation SIMA-CONF-0001', { ref: 'FWD-001' })
    ];
  }

  // ---------------------------------------------------------------- REF-DELAY (state as of Day 45)
  function refDelay() {
    return {
      id: 'REF-DELAY', name: 'Reference case – customer delay (as of Day 45)', entity: ENTITY,
      asOf: { day: 45, timestamp: ts(45, '10:00') },
      obligations: [inv001(
        [
          { id: 'INV-001-S1', day: 60, usd: 50000, receivingBank: 'SIM-BANK-A' },
          { id: 'INV-001-S2', day: 75, usd: 50000, receivingBank: 'SIM-BANK-B' }
        ],
        [{
          id: 'CHG-001', day: 45, timestamp: ts(45, '09:10'), source: 'Customer delay notice (synthetic email)',
          recordedBy: 'Treasury accountant',
          before: [{ day: 60, usd: 100000 }],
          after: [{ day: 60, usd: 50000 }, { day: 75, usd: 50000 }]
        }]
      )],
      forwards: [fwd001()],
      usdBalances: [
        { bank: 'SIM-BANK-A', usd: 0, day: 45 },
        { bank: 'SIM-BANK-B', usd: 0, day: 45 }
      ],
      rates: commonRates().concat([
        rate('R-REF-060', 'REFERENCE', 'benchmark', 25300, 60, null, ts(60, '08:30'), 'Synthetic market benchmark', { scenario: true }),
        rate('R-REF-075', 'REFERENCE', 'benchmark', 25250, 75, null, ts(75, '08:30'), 'Synthetic market benchmark', { scenario: true }),
        rate('R-EXQ-060', 'EXECUTABLE_QUOTE', 'spot_buy', 25300, 60, 'SIM-BANK-A', ts(60, '09:00'), 'Spot USD purchase quote', { scenario: true }),
        rate('R-IFW-N060', 'INDICATIVE_FORWARD', 'swap_near', 25300, 60, 'SIM-BANK-A', ts(45, '09:45'), 'Term-change swap quote, near leg (buy USD)'),
        rate('R-IFW-F075', 'INDICATIVE_FORWARD', 'swap_far', 25340, 75, 'SIM-BANK-A', ts(45, '09:45'), 'Term-change swap quote, far leg (sell USD)'),
        rate('R-LST-075', 'LISTED', 'conversion', 25200, 75, 'SIM-BANK-B', ts(75, '08:15'), 'Listed USD buying rate', { scenario: true })
      ]),
      charges: [
        { id: 'FEE-D75', bank: 'SIM-BANK-B', day: 75, vnd: 1000000, description: 'Account service charge' }
      ],
      postings: [],
      settledPath: null
    };
  }

  // ---------------------------------------------------------------- REF0 (no delay, as of Day 45)
  function ref0() {
    return {
      id: 'REF0', name: 'Reference case – no delay (as of Day 45)', entity: ENTITY,
      asOf: { day: 45, timestamp: ts(45, '10:00') },
      obligations: [inv001([{ id: 'INV-001-S1', day: 60, usd: 100000, receivingBank: 'SIM-BANK-A' }], [])],
      forwards: [fwd001()],
      usdBalances: [
        { bank: 'SIM-BANK-A', usd: 0, day: 45 },
        { bank: 'SIM-BANK-B', usd: 0, day: 45 }
      ],
      rates: commonRates().concat([
        rate('R-REF-060', 'REFERENCE', 'benchmark', 25300, 60, null, ts(60, '08:30'), 'Synthetic market benchmark', { scenario: true }),
        rate('R-LST-060', 'LISTED', 'conversion', 25280, 60, 'SIM-BANK-A', ts(60, '08:15'), 'Listed USD buying rate', { scenario: true })
      ]),
      charges: [
        { id: 'FEE-D60', bank: 'SIM-BANK-A', day: 60, vnd: 1000000, description: 'Account service charge' }
      ],
      postings: [],
      settledPath: null
    };
  }

  // ---------------------------------------------------------------- REF-POSTING (after Day 75, Path A settled)
  function refPosting() {
    var d = refDelay();
    d.id = 'REF-POSTING';
    d.name = 'Reference case – Path A settled, bank posting difference (as of Day 76)';
    d.asOf = { day: 76, timestamp: ts(76, '09:00') };
    d.rates.forEach(function (r) { delete r.scenario; }); // all rates now observed
    d.charges = [{ id: 'FEE-D75', bank: 'SIM-BANK-B', day: 75, vnd: 1000000, description: 'FX conversion fee' }];
    d.settledPath = 'A';
    // Bank postings (VND + = credit to SYN-GARMENT). `ref` links a posting to a settlement leg or charge id.
    d.postings = [
      { id: 'PST-A-001', bank: 'SIM-BANK-A', day: 60, kind: 'RECEIPT', ref: 'INV-001-S1', usd: 50000, vnd: 0, description: 'Incoming USD remittance INV-001' },
      { id: 'PST-A-002', bank: 'SIM-BANK-A', day: 60, kind: 'FX', ref: 'FWD-001', usd: -60000, rate: 25700, vnd: 1542000000, description: 'Forward settlement SIMA-CONF-0001' },
      { id: 'PST-A-003', bank: 'SIM-BANK-A', day: 60, kind: 'FX', ref: 'SPOT-D60', usd: 10000, rate: 25300, vnd: -253000000, description: 'Spot USD purchase' },
      { id: 'PST-B-001', bank: 'SIM-BANK-B', day: 75, kind: 'RECEIPT', ref: 'INV-001-S2', usd: 50000, vnd: 0, description: 'Incoming USD remittance INV-001' },
      { id: 'PST-B-002', bank: 'SIM-BANK-B', day: 75, kind: 'FX', ref: 'CONV-D75', usd: -50000, rate: 25200, vnd: 1259500000, description: 'USD conversion' },
      { id: 'PST-B-003', bank: 'SIM-BANK-B', day: 75, kind: 'CHARGE', ref: 'FEE-D75', usd: 0, vnd: -1000000, description: 'FX conversion fee' }
    ];
    return d;
  }

  var FXData = {
    ENTITY: ENTITY,
    BANKS: ['SIM-BANK-A', 'SIM-BANK-B'],
    BANNER: 'Synthetic data – decision support only – no trading, payments or advice',
    ts: ts, dayDate: dayDate, decisionStamp: decisionStamp, sentLabel: sentLabel,
    stressBands: stressBands,
    // Factories return a fresh copy each call, so callers can never corrupt the reference data.
    datasets: { 'REF-DELAY': refDelay, 'REF0': ref0, 'REF-POSTING': refPosting }
  };

  root.FXData = FXData;
  if (typeof module !== 'undefined' && module.exports) module.exports = FXData;
})(typeof globalThis !== 'undefined' ? globalThis : this);
